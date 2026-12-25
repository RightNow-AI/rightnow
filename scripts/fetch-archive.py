"""Fetch one build archive of the private repository in many parts side by side.

GitHub's store gives a single line little on some days: 44 KB a second for 190 MB on 25 December, and a release stood still behind
it. Many short lines at once bring the same bytes in seconds. This only fetches. What the bytes are is still settled where it
always was: by the digest that GitHub names for the archive, before anything of it is used.

    python -I -B scripts/fetch-archive.py RUN NAME FOLDER    the archive NAME of the run RUN, unpacked into FOLDER, which must not exist

The sign-in of gh goes to api.github.com alone, in a header. GitHub answers with an address that is valid for some minutes and
needs no sign-in. It is as good as a password while it lives, so it is never printed, and neither is an error that could hold it.
"""
from concurrent.futures import ThreadPoolExecutor
import hashlib
from http.client import HTTPSConnection
import json
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
from tempfile import TemporaryFile
from threading import Lock
import time
from urllib.parse import urlsplit
from zipfile import ZipFile

REPO = "RightNow-AI/rightnow-cli"
PART, LINES, TRIES = 2 << 20, 24, 6
RENEW, WHOLE = 240, 540          # seconds: the age at which an address is asked for anew, and the most that all parts take together
MOST = 1 << 31                   # bytes: far above any build, so that a wrong answer fills no disk
STORE = re.compile(r"(?:[a-z0-9-]+\.)+(?:blob\.core\.windows\.net|actions\.githubusercontent\.com)")
now, sleep = time.monotonic, time.sleep


class NotInParts(Exception):
    """The archive did not come this way. It says nothing of the archive, and never holds an address."""


def sign_in():
    out = subprocess.run(["gh", "auth", "token", "--hostname", "github.com"], stdin=subprocess.DEVNULL, capture_output=True, timeout=40, check=True)
    token = out.stdout.decode("ascii").strip()
    if not re.fullmatch(r"[A-Za-z0-9_]{20,512}", token):
        raise NotInParts
    return token


def ask(host, path, headers, most):
    """One question to one host: status, headers and at most `most` bytes. No redirect is followed."""
    conn = HTTPSConnection(host, timeout=30)
    try:
        conn.request("GET", path, headers={"User-Agent": "rightnow-release", "Accept-Encoding": "identity", **headers})
        response = conn.getresponse()
        body = response.read(most + 1) if most else b""
        return response.status, response.headers, body
    finally:
        conn.close()


class Address:
    """The store's address of the archive, asked for anew before it ends. One thread asks, the others wait for it."""

    def __init__(self, repo, item, token):
        self.path, self.token, self.lock, self.born, self.value = f"/repos/{repo}/actions/artifacts/{item}/zip", token, Lock(), None, None

    def get(self, refused=None):
        with self.lock:
            if self.value is None or now() - self.born > RENEW or self.value is refused:
                status, headers, _ = ask("api.github.com", self.path, {"Authorization": "Bearer " + self.token, "Accept": "application/vnd.github+json"}, 0)
                to = urlsplit(headers.get("Location") or "")
                if status != 302 or to.scheme != "https" or to.username or to.port or not STORE.fullmatch(to.hostname or ""):
                    raise NotInParts
                self.value, self.born = (to.hostname, f"{to.path}?{to.query}"), now()
            return self.value


def part(where, first, last):
    """These bytes and the size of the whole, or an error: never fewer bytes than were asked for, except at the end."""
    status, headers, body = ask(*where, {"Range": f"bytes={first}-{last}"}, last - first + 1)
    named = re.fullmatch(r"bytes (\d+)-(\d+)/(\d+)", headers.get("Content-Range") or "")
    if status != 206 or not named:
        raise NotInParts
    start, end, whole = map(int, named.groups())
    if not (start == first and end == min(last, whole - 1) and len(body) == end - start + 1 and 0 < whole <= MOST):
        raise NotInParts
    return body, whole


def fetch(item, out, repo=REPO, say=lambda _: None):
    """The archive `item` into the open file `out`, from its start. NotInParts or an error of the line: nothing of `out` may be used."""
    address, began, lock, stop = Address(repo, item, sign_in()), now(), Lock(), []

    def one(first, last):
        for wait in (*(min(8, 2 ** i) for i in range(TRIES - 1)), None):
            where = None
            try:
                if stop or now() - began > WHOLE:
                    raise NotInParts
                where = address.get()
                return part(where, first, last)
            except Exception:
                if wait is None or stop or now() - began > WHOLE:
                    stop.append(True)
                    raise NotInParts from None
                sleep(wait)
                if where is not None and wait >= 2:
                    # The address itself can be what is refused.
                    try:
                        address.get(refused=where)
                    except Exception:
                        pass

    head, whole = one(0, PART - 1)
    out.seek(0)
    out.truncate()
    out.write(head)
    done = [len(head)]

    def rest(first):
        body, size = one(first, first + PART - 1)
        if size != whole:
            stop.append(True)
            raise NotInParts
        with lock:
            out.seek(first)
            out.write(body)
            done[0] += len(body)
            say(f"{done[0] >> 20} of {whole >> 20} MB")

    with ThreadPoolExecutor(LINES) as lines:
        list(lines.map(rest, range(PART, whole, PART)))
    out.flush()
    if done[0] != whole or out.seek(0, 2) != whole:
        raise NotInParts
    return whole


def the_one(run, name):
    """The run's only archive of this name: its number and the digest that GitHub names."""
    for wait in (2, 8, None):
        try:
            said = subprocess.run(["gh", "api", "--hostname", "github.com", f"repos/{REPO}/actions/runs/{run}/artifacts?name={name}&per_page=100"],
                                  stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=60, check=True).stdout
            break
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
            if wait is None:
                raise NotInParts from None
            sleep(wait)
    found = [a for a in json.loads(said)["artifacts"] if a["name"] == name and a["expired"] is False]
    if len(found) != 1 or type(found[0]["id"]) is not int or not re.fullmatch("sha256:[0-9a-f]{64}", found[0]["digest"] or ""):
        raise NotInParts
    return found[0]["id"], found[0]["digest"]


def unpack(archive, folder):
    """Plain files with plain names, straight into a folder of our own. Nothing in an archive decides where it is written."""
    with ZipFile(archive) as z:
        infos = z.infolist()
        if not infos or len(infos) > 64 or len({i.filename.lower() for i in infos}) != len(infos):
            raise NotInParts
        for info in infos:
            if not re.fullmatch(r"[A-Za-z0-9_][A-Za-z0-9._-]{0,127}", info.filename) or info.filename != info.orig_filename or info.is_dir() \
                    or stat.S_IFMT(info.external_attr >> 16) not in (0, stat.S_IFREG) or info.file_size > MOST:
                raise NotInParts
        folder.mkdir(parents=True)
        try:
            for info in infos:
                with z.open(info) as source, (folder / info.filename).open("xb") as to:
                    shutil.copyfileobj(source, to, 1 << 20)
        except BaseException:
            shutil.rmtree(folder)
            raise


def main(run, name, folder):
    if not re.fullmatch("[1-9][0-9]*", run) or not re.fullmatch(r"rightnow-v[0-9]+\.[0-9]+\.[0-9]+", name) or folder.exists():
        raise NotInParts
    item, digest = the_one(run, name)
    last = [now()]

    def say(line):
        if sys.stderr.isatty() and now() - last[0] > 5:
            last[0] = now()
            print(f"  the build: {line}", file=sys.stderr, flush=True)

    with TemporaryFile() as archive:
        fetch(item, archive, say=say)
        archive.seek(0)
        h = hashlib.sha256()
        for block in iter(lambda: archive.read(1 << 20), b""):
            h.update(block)
        if "sha256:" + h.hexdigest() != digest:
            raise NotInParts
        unpack(archive, folder)


if __name__ == "__main__":
    try:
        main(sys.argv[1], sys.argv[2], Path(sys.argv[3]))
    except Exception:
        # Never the error itself: it can hold the address.
        sys.exit("The build did not come in parts.")
