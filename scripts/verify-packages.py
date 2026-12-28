"""Checks every npm and PyPI package of a release before any upload, and writes the list that binds them.

    python -I -B scripts/verify-packages.py manifest --dist dist --version 2.0.0
    python -I -B scripts/verify-packages.py check --dist dist --version 2.0.0 --digest <sha256 of dist/manifest.json> \
        --sums <SHA256SUMS> --sig <SHA256SUMS.sig> --installer scripts/install.sh --launcher scripts/npm/launcher.cjs

`manifest` writes dist/manifest.json, the sha256 and size of every .tgz in dist/npm and .whl in dist/pypi, and prints
its own sha256. The job that packs passes that digest on; each job that publishes runs `check` again on what it is about
to upload, with a SHA256SUMS whose signature it has already verified against the pinned release key. `check` refuses
anything that is not exactly what the pack scripts write:

- the manifest's sha256 is the digest given, it names this version, and the two folders hold exactly its files;
- one npm package and one wheel per platform the signed SHA256SUMS names, each under the name its packer gives it;
- each package holds exactly its own files: plain regular files only, the binary at mode 0755, everything else 0644;
- every binary and the notices equal their signed SHA256SUMS lines; the npm packages carry that SHA256SUMS and its
  signature byte for byte; the launcher is this commit's own and the release key is the one install.sh pins;
- package.json has only the expected members: no scripts, no dependencies, and optionalDependencies pinned to this
  exact version, one per platform;
- a wheel has no Python code, no .pth file and no entry point; its WHEEL text, RECORD and METADATA are exact, its tag
  fits its platform, and its ZIP structure is the one zip.ts writes (local and central headers agree, nothing between
  or after the entries), so every installer reads the same files.

Standard library only, Python 3.8 or later. It prints one line per package, then "checked" or the reasons it refused,
and exits 1 on any refusal.
"""
import base64
import gzip
import hashlib
import json
import os
import re
import struct
import sys
import zlib

NPM_SCOPE = "@rightnowai"
# The npm name the install lines print, and its whole bin: it starts the command package's launcher (scripts/npm-pack.ts).
PLAIN_NAME = "rightnow-cli"
PLAIN_BIN = b'#!/usr/bin/env node\n"use strict";\nrequire("@rightnowai/cli/bin/rightnow.js").run();\n'
PYPI_NAME = "rightnow-cli"
WHEEL_DIST = "rightnow_cli"
# An unpinned pip, pipx or uv line takes the highest version, and PyPI's rightnow-cli holds an older project's 1.0.0.
FIRST_REGISTRY_VERSION = (2, 0, 0)
SOURCE = "https://github.com/RightNow-AI/rightnow"
# The CLI's docs page on RightNow's site: every package's home page, and the wheel's Homepage and Documentation links.
DOCS = "https://www.rightnowai.co/docs/optimizations/cli"
# A listing keyword: one plain lower-case word or hyphenated phrase (src/core/packages.ts KEYWORDS), at most 20 of them.
KEYWORD = re.compile(r"[a-z0-9][a-z0-9-]{0,49}")
MAX_KEYWORDS = 20

# Every platform a release ships: the npm package's os, cpu and libc, and the wheel tags that fit it.
PLATFORMS = {
    "linux-x64": {"os": ["linux"], "cpu": ["x64"], "libc": ["glibc"], "tag": r"manylinux_2_17_x86_64\.manylinux2014_x86_64|manylinux_2_(?!17_)\d+_x86_64"},
    "linux-arm64": {"os": ["linux"], "cpu": ["arm64"], "libc": ["glibc"], "tag": r"manylinux_2_17_aarch64\.manylinux2014_aarch64|manylinux_2_(?!17_)\d+_aarch64"},
    "linux-x64-musl": {"os": ["linux"], "cpu": ["x64"], "libc": ["musl"], "tag": r"musllinux_1_2_x86_64"},
    "linux-arm64-musl": {"os": ["linux"], "cpu": ["arm64"], "libc": ["musl"], "tag": r"musllinux_1_2_aarch64"},
    "darwin-arm64": {"os": ["darwin"], "cpu": ["arm64"], "tag": r"macosx_\d+_\d+_arm64"},
    "darwin-x64": {"os": ["darwin"], "cpu": ["x64"], "tag": r"macosx_\d+_\d+_x86_64"},
    "windows-x64": {"os": ["win32"], "cpu": ["x64", "arm64"], "tag": r"win_amd64\.win_arm64"},
}
FILES = ["bin/", "THIRD-PARTY-NOTICES.txt"]
METADATA_FIELDS = {
    "Metadata-Version", "Name", "Version", "Summary", "Project-URL", "License-File", "Classifier", "Requires-Python",
    "Description-Content-Type", "Keywords",
}
URL_PREFIXES = (DOCS, SOURCE, "https://www.npmjs.com/package/" + NPM_SCOPE + "/cli", "https://releases.rightnowai.co/rightnow-cli/")


class Refused(Exception):
    pass


def sha256(b):
    return hashlib.sha256(b).hexdigest()


def binary_name(platform):
    return "rightnow-" + platform + (".exe" if platform.startswith("windows") else "")


def exe(platform):
    return "rightnow.exe" if platform.startswith("windows") else "rightnow"


def tarball_name(name, version):
    return name.lstrip("@").replace("/", "-") + "-" + version + ".tgz"


# ---- the signed release --------------------------------------------------------------------------------------------

# Files a signed SHA256SUMS may also list beside the binaries and the notices: the agent guide (from 2.1.1) and the bill
# of materials (from 2.6.17), and the two installers (from 2.6.26, both or neither). The packages carry none of them:
# each one is only held to the list as signed.
INSTALLERS = {"install.sh", "install.ps1"}
# This checker and the launcher of npm's package (from 2.6.27, both or neither).
TOOLS = {"verify-packages.py", "launcher.cjs"}
ROAD = {"own-program.json"}
# The first packed releases listed Linux and Windows together. Either Mac pack requires the full set.
PACKED = {binary_name(p) + ".gz" for p in PLATFORMS}
MAC_PACKS = {binary_name(p) + ".gz" for p in PLATFORMS if p.startswith("darwin-")}
LISTED_WHEN_SENT = {"agent-guide.md", "rightnow-cli.cdx.json"} | INSTALLERS | TOOLS | ROAD | PACKED


def read_sums(sums_bytes):
    """The signed SHA256SUMS as a name -> sha256 map: exactly one binary per known platform and the notices, and the
    agent guide (from 2.1.1), the bill of materials (from 2.6.17) and both installers (from 2.6.26) when it lists them,
    as release-check.ts reads it."""
    sums = {}
    for line in sums_bytes.decode("utf-8").splitlines():
        m = re.fullmatch(r"([0-9a-f]{64}) [ *](\S+)", line)
        if not m or m.group(2) in sums:
            raise Refused("SHA256SUMS: a line that is not one sha256 and one new name: " + json.dumps(line))
        sums[m.group(2)] = m.group(1)
    want = {binary_name(p) for p in PLATFORMS} | {"THIRD-PARTY-NOTICES.txt"}
    packs = PACKED if MAC_PACKS & sums.keys() else PACKED - MAC_PACKS
    for both in (INSTALLERS, TOOLS, packs):
        want |= both if both & set(sums) else set()
    odd = (want - set(sums)) | (set(sums) - want - LISTED_WHEN_SENT)
    if odd:
        raise Refused("SHA256SUMS names " + ", ".join(sorted(odd)) + " unlike the platforms this checker knows")
    return sums


def raw_signature(sig):
    if len(sig) == 64:
        return sig
    try:
        raw = base64.b64decode(sig.decode("ascii").strip(), validate=True)
    except Exception:
        raw = b""
    if len(raw) != 64:
        raise Refused("SHA256SUMS.sig is neither 64 raw bytes nor their base64")
    return raw


def pinned_key_der(installer_text):
    """The DER of the release key install.sh pins, held to the fingerprint beside it."""
    fp = re.search(r'^RELEASE_KEY_FINGERPRINT="([0-9a-f]{64})"$', installer_text, re.M)
    pem = re.search(r"<<'RIGHTNOW_RELEASE_KEY'\r?\n([\s\S]*?)\r?\nRIGHTNOW_RELEASE_KEY", installer_text)
    if not fp or not pem:
        raise Refused("the installer pins no release key")
    der = pem_der(pem.group(1))
    if sha256(der[-32:]) != fp.group(1):
        raise Refused("the installer's key does not match its fingerprint")
    return der


def pem_der(text):
    m = re.fullmatch(r"\s*-----BEGIN PUBLIC KEY-----\s*([A-Za-z0-9+/=\s]+?)\s*-----END PUBLIC KEY-----\s*", text)
    if not m:
        raise Refused("not one PEM public key")
    der = base64.b64decode(re.sub(r"\s+", "", m.group(1)), validate=True)
    # An Ed25519 SubjectPublicKeyInfo: 12 fixed bytes, then the 32-byte key.
    if len(der) != 44 or der[:12] != bytes.fromhex("302a300506032b6570032100"):
        raise Refused("the key is not an Ed25519 public key")
    return der


# ---- npm tarballs --------------------------------------------------------------------------------------------------

def read_tgz(data):
    """The entries of a plain ustar tarball of regular files, as tgz.ts writes it: (path, mode, bytes) in order."""
    try:
        tar = gzip.decompress(data)
    except Exception as e:
        raise Refused("not a gzip file (" + type(e).__name__ + ")")
    out, seen, at = [], set(), 0
    while True:
        if at + 512 > len(tar):
            raise Refused("the tar ends with no end blocks")
        h = tar[at:at + 512]
        if h == bytes(512):
            if tar[at:] != bytes(len(tar) - at) or len(tar) - at < 1024:
                raise Refused("bytes after the tar's end")
            return out
        stored = int(h[148:156].split(b"\0")[0].strip() or b"0", 8)
        if stored != sum(h[:148]) + 8 * 32 + sum(h[156:]):
            raise Refused("a tar header fails its checksum")
        if h[257:263] != b"ustar\0" or h[263:265] != b"00":
            raise Refused("a tar header is not plain ustar")
        if h[156:157] not in (b"0", b"\0") or h[345:500].strip(b"\0"):
            raise Refused("a tar entry that is not a plain regular file (type " + repr(h[156:157]) + " or a name prefix)")
        name = h[0:100].split(b"\0")[0].decode("utf-8")
        if not name.startswith("package/") or ".." in name.split("/") or name in seen:
            raise Refused("a tar entry named " + json.dumps(name))
        seen.add(name)
        mode = int(h[100:108].split(b"\0")[0].strip(), 8)
        size = int(h[124:136].split(b"\0")[0].strip(), 8)
        body = tar[at + 512:at + 512 + size]
        if len(body) != size:
            raise Refused(name + " is cut short")
        out.append((name[len("package/"):], mode, body))
        at += 512 + (size + 511) // 512 * 512


def check_entries(label, entries, want_modes):
    names = [e[0] for e in entries]
    if sorted(names) != sorted(want_modes):
        extra = sorted(set(names) - set(want_modes))
        missing = sorted(set(want_modes) - set(names))
        raise Refused(label + ": its files are not exactly its own (extra: " + ", ".join(extra or ["none"]) + "; missing: " + ", ".join(missing or ["none"]) + ")")
    for name, mode, _ in entries:
        if mode & 0o7777 != want_modes[name]:
            raise Refused(label + ": " + name + " has mode " + oct(mode & 0o7777) + ", not " + oct(want_modes[name]))
    return {name: body for name, _, body in entries}


def check_common_manifest(label, pj, name, version):
    if pj.get("name") != name or pj.get("version") != version:
        raise Refused(label + ": package.json names " + str(pj.get("name")) + "@" + str(pj.get("version")))
    if pj.get("license") != "UNLICENSED" or pj.get("files") != FILES or not isinstance(pj.get("description"), str):
        raise Refused(label + ": package.json's license, files or description is not the packer's")
    if pj.get("homepage") != DOCS or pj.get("repository") != {"type": "git", "url": "git+" + SOURCE + ".git"}:
        raise Refused(label + ": package.json's homepage is not " + DOCS + " or its repository is not " + SOURCE)


def check_keywords(label, words):
    """The listing's keywords: plain words only, so a package can carry no link, markup or text of another kind there."""
    if not isinstance(words, list) or not 1 <= len(words) <= MAX_KEYWORDS or len(set(words)) != len(words) \
            or not all(isinstance(w, str) and KEYWORD.fullmatch(w) for w in words):
        raise Refused(label + ": its keywords are not the packer's plain words")


def parse_package_json(label, body):
    try:
        pj = json.loads(body.decode("utf-8"))
    except Exception:
        raise Refused(label + ": package.json is not JSON")
    if not isinstance(pj, dict):
        raise Refused(label + ": package.json is not an object")
    return pj


def check_platform_tgz(platform, data, version, sums, sums_bytes, sig, notices):
    name = NPM_SCOPE + "/cli-" + platform
    files = check_entries(name, read_tgz(data), {
        "package.json": 0o644, "README.md": 0o644, "THIRD-PARTY-NOTICES.txt": 0o644,
        "bin/" + exe(platform): 0o755, "bin/SHA256SUMS": 0o644, "bin/SHA256SUMS.sig": 0o644,
    })
    pj = parse_package_json(name, files["package.json"])
    spec = PLATFORMS[platform]
    allowed = {"name", "version", "description", "license", "homepage", "repository", "os", "cpu", "files", "preferUnplugged"} | ({"libc"} if "libc" in spec else set())
    if set(pj) != allowed:
        raise Refused(name + ": package.json has members " + ", ".join(sorted(set(pj) ^ allowed)) + " beyond or short of the packer's (no scripts, no dependencies)")
    check_common_manifest(name, pj, name, version)
    if pj["os"] != spec["os"] or pj["cpu"] != spec["cpu"] or pj.get("libc") != spec.get("libc") or pj["preferUnplugged"] is not True:
        raise Refused(name + ": package.json's os, cpu or libc is not " + platform + "'s")
    if files["README.md"] != ("The `rightnow` binary for " + platform + ". Install the command with `npm i -g " + NPM_SCOPE + "/cli`.\n").encode():
        raise Refused(name + ": README.md is not the packer's")
    if sha256(files["bin/" + exe(platform)]) != sums[binary_name(platform)]:
        raise Refused(name + ": its binary is not the one SHA256SUMS signs for " + platform)
    if files["bin/SHA256SUMS"] != sums_bytes or files["bin/SHA256SUMS.sig"] != sig:
        raise Refused(name + ": its SHA256SUMS or signature is not the release's own")
    if sha256(files["THIRD-PARTY-NOTICES.txt"]) != notices:
        raise Refused(name + ": its notices are not the signed ones")


def check_main_tgz(data, version, notices, launcher, key_der):
    name = NPM_SCOPE + "/cli"
    files = check_entries(name, read_tgz(data), {
        "package.json": 0o644, "README.md": 0o644, "THIRD-PARTY-NOTICES.txt": 0o644,
        "bin/rightnow.js": 0o755, "bin/release-key.pem": 0o644,
    })
    pj = parse_package_json(name, files["package.json"])
    allowed = {"name", "version", "description", "keywords", "license", "homepage", "repository", "bin", "files", "engines", "optionalDependencies"}
    if set(pj) != allowed:
        raise Refused(name + ": package.json has members " + ", ".join(sorted(set(pj) ^ allowed)) + " beyond or short of the packer's (no scripts, no dependencies)")
    check_common_manifest(name, pj, name, version)
    check_keywords(name, pj["keywords"])
    if pj["bin"] != {"rightnow": "bin/rightnow.js"} or pj["engines"] != {"node": ">=18"}:
        raise Refused(name + ": package.json's bin or engines is not the packer's")
    want = {NPM_SCOPE + "/cli-" + p: version for p in PLATFORMS}
    if pj["optionalDependencies"] != want:
        raise Refused(name + ": optionalDependencies are not exactly the " + str(len(want)) + " platform packages at " + version)
    if files["bin/rightnow.js"] != launcher:
        raise Refused(name + ": bin/rightnow.js is not this commit's launcher")
    if pem_der(files["bin/release-key.pem"].decode("ascii")) != key_der:
        raise Refused(name + ": bin/release-key.pem is not the key the installer pins")
    if sha256(files["THIRD-PARTY-NOTICES.txt"]) != notices:
        raise Refused(name + ": its notices are not the signed ones")
    try:
        readme = files["README.md"].decode("utf-8")
    except UnicodeDecodeError:
        raise Refused(name + ": README.md is not UTF-8")
    if len(readme) > 65536:
        raise Refused(name + ": README.md is over 64 KiB")


def check_plain_tgz(data, version, notices, readme_of_main):
    """rightnow-cli: no binary, no key, no code of its own; its one dependency is the command package at exactly V."""
    name = PLAIN_NAME
    files = check_entries(name, read_tgz(data), {
        "package.json": 0o644, "README.md": 0o644, "THIRD-PARTY-NOTICES.txt": 0o644, "bin/rightnow.js": 0o755,
    })
    pj = parse_package_json(name, files["package.json"])
    allowed = {"name", "version", "description", "keywords", "license", "homepage", "repository", "bin", "files", "engines", "dependencies"}
    if set(pj) != allowed:
        raise Refused(name + ": package.json has members " + ", ".join(sorted(set(pj) ^ allowed)) + " beyond or short of the packer's (no scripts, no other dependencies)")
    check_common_manifest(name, pj, name, version)
    check_keywords(name, pj["keywords"])
    if pj["bin"] != {"rightnow": "bin/rightnow.js"} or pj["engines"] != {"node": ">=18"}:
        raise Refused(name + ": package.json's bin or engines is not the packer's")
    if pj["dependencies"] != {NPM_SCOPE + "/cli": version}:
        raise Refused(name + ": its one dependency is not " + NPM_SCOPE + "/cli at exactly " + version)
    if files["bin/rightnow.js"] != PLAIN_BIN:
        raise Refused(name + ": bin/rightnow.js is not the fixed three lines that start " + NPM_SCOPE + "/cli's launcher")
    if sha256(files["THIRD-PARTY-NOTICES.txt"]) != notices:
        raise Refused(name + ": its notices are not the signed ones")
    if files["README.md"] != readme_of_main:
        raise Refused(name + ": its README is not the command package's")


# ---- wheels --------------------------------------------------------------------------------------------------------

def read_zip(data):
    """The entries of a ZIP laid out as zip.ts writes it: (path, mode, bytes) in order, every header cross-checked."""
    end = len(data) - 22
    if end < 0 or data[end:end + 4] != b"PK\x05\x06":
        raise Refused("no ZIP end record at the end (a comment, or bytes after it)")
    disk, cd_disk, n_disk, n, cd_size, cd_off, comment = struct.unpack("<HHHHIIH", data[end + 4:end + 22])
    if disk or cd_disk or n_disk != n or comment or cd_off + cd_size != end:
        raise Refused("the ZIP end record does not close one central directory right before it")
    out, names, at, cat = [], set(), 0, cd_off
    for _ in range(n):
        if data[cat:cat + 4] != b"PK\x01\x02":
            raise Refused("a bad ZIP central header")
        (made, need, flags, method, mtime, mdate, crc, csize, usize, nlen, xlen, clen, dsk, iattr, eattr, off) = struct.unpack("<HHHHHHIIIHHHHHII", data[cat + 4:cat + 46])
        name_b = data[cat + 46:cat + 46 + nlen]
        if made >> 8 != 3 or flags != 0x0800 or method != 8 or xlen or clen or dsk or iattr:
            raise Refused("a ZIP central header that zip.ts does not write")
        if off != at or data[at:at + 4] != b"PK\x03\x04":
            raise Refused("a ZIP entry that is not where the one before it ends")
        (lneed, lflags, lmethod, lmtime, lmdate, lcrc, lcsize, lusize, lnlen, lxlen) = struct.unpack("<HHHHHIIIHH", data[at + 4:at + 30])
        if (lneed, lflags, lmethod, lmtime, lmdate, lcrc, lcsize, lusize, lxlen) != (need, flags, method, mtime, mdate, crc, csize, usize, 0) or data[at + 30:at + 30 + lnlen] != name_b:
            raise Refused("a ZIP local header that disagrees with its central header")
        name = name_b.decode("utf-8")
        if not name or name.startswith("/") or "\\" in name or ".." in name.split("/") or name in names:
            raise Refused("a ZIP entry named " + json.dumps(name))
        names.add(name)
        body_at = at + 30 + lnlen
        d = zlib.decompressobj(-15)
        body = d.decompress(data[body_at:body_at + csize])
        if not d.eof or d.unused_data or len(body) != usize or zlib.crc32(body) != crc:
            raise Refused(name + ": its data is not one whole deflate stream of its size and CRC")
        kind = eattr >> 16
        if kind & 0o170000 != 0o100000:
            raise Refused(name + ": not a regular file")
        out.append((name, kind & 0o7777, body))
        at = body_at + csize
        cat += 46 + nlen
    if at != cd_off or cat != end:
        raise Refused("bytes between the ZIP entries and its central directory")
    return out


def b64(digest):
    return base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")


def check_wheel(platform, file, data, version, sums, notices):
    tag = file[len(WHEEL_DIST + "-" + version + "-py3-none-"):-len(".whl")]
    dist = WHEEL_DIST + "-" + version
    info = dist + ".dist-info"
    entries = read_zip(data)
    binary = dist + ".data/scripts/" + exe(platform)
    order = [binary, info + "/METADATA", info + "/WHEEL", info + "/licenses/THIRD-PARTY-NOTICES.txt", info + "/RECORD"]
    files = check_entries(file, entries, {n: (0o755 if n == binary else 0o644) for n in order})
    if [e[0] for e in entries] != order:
        raise Refused(file + ": its files are not in the packer's order (RECORD last)")
    if sha256(files[binary]) != sums[binary_name(platform)]:
        raise Refused(file + ": its binary is not the one SHA256SUMS signs for " + platform)
    if sha256(files[info + "/licenses/THIRD-PARTY-NOTICES.txt"]) != notices:
        raise Refused(file + ": its notices are not the signed ones")
    want_wheel = "Wheel-Version: 1.0\nGenerator: rightnow pypi-pack\nRoot-Is-Purelib: false\n" + "".join("Tag: py3-none-" + t + "\n" for t in tag.split("."))
    if files[info + "/WHEEL"] != want_wheel.encode():
        raise Refused(file + ": its WHEEL is not the packer's")
    record = "".join(n + ",sha256=" + b64(hashlib.sha256(files[n]).digest()) + "," + str(len(files[n])) + "\n" for n in order[:-1]) + info + "/RECORD,,\n"
    if files[info + "/RECORD"] != record.encode():
        raise Refused(file + ": its RECORD does not hold exactly its files' sha256 and sizes")
    check_metadata(file, files[info + "/METADATA"], version)


def check_metadata(file, body, version):
    try:
        text = body.decode("utf-8")
    except UnicodeDecodeError:
        raise Refused(file + ": METADATA is not UTF-8")
    head = text.split("\n\n", 1)[0].split("\n")
    fields = {}
    for line in head:
        m = re.fullmatch(r"([A-Za-z-]+): (.*)", line)
        if not m:
            raise Refused(file + ": METADATA has a header line that is not one field: " + json.dumps(line))
        fields.setdefault(m.group(1), []).append(m.group(2))
    if not set(fields) <= METADATA_FIELDS:
        raise Refused(file + ": METADATA has fields beyond the packer's: " + ", ".join(sorted(set(fields) - METADATA_FIELDS)))
    one = {k: v[0] for k, v in fields.items() if len(v) == 1}
    if one.get("Metadata-Version") != "2.4" or one.get("Name") != PYPI_NAME or one.get("Version") != version:
        raise Refused(file + ": METADATA does not name " + PYPI_NAME + " " + version + " in Metadata 2.4")
    if fields.get("License-File") != ["THIRD-PARTY-NOTICES.txt"]:
        raise Refused(file + ": METADATA's License-File is not the notices")
    if "Keywords" in fields:
        if len(fields["Keywords"]) != 1:
            raise Refused(file + ": METADATA has more than one Keywords line")
        check_keywords(file, fields["Keywords"][0].split(","))
    for url in fields.get("Project-URL", []):
        target = url.split(", ", 1)[-1]
        if not target.startswith(URL_PREFIXES):
            raise Refused(file + ": METADATA links " + json.dumps(target) + ", which is none of ours")


# ---- the manifest and the run --------------------------------------------------------------------------------------

def package_files(dist):
    out = {}
    for folder, suffix in (("npm", ".tgz"), ("pypi", ".whl")):
        path = os.path.join(dist, folder)
        if not os.path.isdir(path):
            raise Refused(path + " is missing")
        for f in sorted(os.listdir(path)):
            full = os.path.join(path, f)
            if not f.endswith(suffix) or not os.path.isfile(full) or os.path.islink(full):
                raise Refused(folder + "/" + f + " is not a " + suffix + " file")
            out[folder + "/" + f] = full
    return out


def write_manifest(dist, version):
    files = {}
    for rel, full in package_files(dist).items():
        with open(full, "rb") as fh:
            b = fh.read()
        files[rel] = {"sha256": sha256(b), "size": len(b)}
    body = (json.dumps({"version": version, "files": files}, indent=2, sort_keys=True) + "\n").encode()
    with open(os.path.join(dist, "manifest.json"), "wb") as fh:
        fh.write(body)
    return sha256(body), len(files)


def check(dist, version, digest, sums_path, sig_path, installer_path, launcher_path):
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        raise Refused("--version takes a release version like 2.0.0")
    if tuple(int(x) for x in version.split(".")) < FIRST_REGISTRY_VERSION:
        raise Refused(f"{version} is below 2.0.0, the first version the registries take (PyPI's rightnow-cli holds an older project's 1.0.0)")
    if not re.fullmatch(r"[0-9a-f]{64}", digest):
        raise Refused("--digest takes the manifest's sha256 in hex")
    with open(os.path.join(dist, "manifest.json"), "rb") as fh:
        body = fh.read()
    if sha256(body) != digest:
        raise Refused("manifest.json is not the one the pack step wrote (its sha256 is not the digest given)")
    manifest = json.loads(body.decode("utf-8"))
    if manifest.get("version") != version or set(manifest) != {"version", "files"}:
        raise Refused("manifest.json is not this version's")
    on_disk = package_files(dist)
    if set(on_disk) != set(manifest["files"]):
        raise Refused("the packages on disk are not the manifest's: " + ", ".join(sorted(set(on_disk) ^ set(manifest["files"]))))
    blobs = {}
    for rel, full in on_disk.items():
        with open(full, "rb") as fh:
            b = fh.read()
        if manifest["files"][rel] != {"sha256": sha256(b), "size": len(b)}:
            raise Refused(rel + " changed after the manifest was written")
        blobs[rel] = b

    with open(sums_path, "rb") as fh:
        sums_bytes = fh.read()
    with open(sig_path, "rb") as fh:
        sig = raw_signature(fh.read())
    with open(installer_path, "r", encoding="utf-8") as fh:
        key_der = pinned_key_der(fh.read())
    with open(launcher_path, "rb") as fh:
        launcher = fh.read()
    sums = read_sums(sums_bytes)

    lines, refusals = [], []
    notices = sums["THIRD-PARTY-NOTICES.txt"]
    main_rel = "npm/" + tarball_name(NPM_SCOPE + "/cli", version)
    plain_rel = "npm/" + tarball_name(PLAIN_NAME, version)
    want_npm = {"npm/" + tarball_name(NPM_SCOPE + "/cli-" + p, version): p for p in PLATFORMS}
    want_npm[main_rel] = None
    want_npm[plain_rel] = PLAIN_NAME
    have_npm = {r for r in blobs if r.startswith("npm/")}
    if have_npm != set(want_npm):
        raise Refused("dist/npm is not one package per platform, the command and " + PLAIN_NAME + ": " + ", ".join(sorted(have_npm ^ set(want_npm))))

    for rel, platform in sorted(want_npm.items(), key=lambda kv: (kv[1] == PLAIN_NAME, kv[0])):
        try:
            if platform is None:
                check_main_tgz(blobs[rel], version, notices, launcher, key_der)
            elif platform == PLAIN_NAME:
                main_files = {n: b for n, _, b in read_tgz(blobs[main_rel])}
                check_plain_tgz(blobs[rel], version, notices, main_files.get("README.md"))
            else:
                check_platform_tgz(platform, blobs[rel], version, sums, sums_bytes, sig, notices)
            lines.append("  ok  " + rel)
        except Refused as e:
            refusals.append(str(e))

    wheels = {r for r in blobs if r.startswith("pypi/")}
    seen = {}
    for rel in sorted(wheels):
        file = rel[len("pypi/"):]
        m = re.fullmatch(re.escape(WHEEL_DIST + "-" + version) + r"-py3-none-([a-z0-9_.]+)\.whl", file)
        platform = None
        if m:
            fits = [p for p, spec in PLATFORMS.items() if re.fullmatch(spec["tag"], m.group(1))]
            platform = fits[0] if len(fits) == 1 else None
        if platform is None:
            refusals.append(rel + ": not a wheel name with a tag of one known platform")
            continue
        if platform in seen:
            refusals.append(rel + ": a second wheel for " + platform + " (" + seen[platform] + ")")
            continue
        seen[platform] = rel
        try:
            check_wheel(platform, file, blobs[rel], version, sums, notices)
            lines.append("  ok  " + rel)
        except Refused as e:
            refusals.append(str(e))
    for p in sorted(set(PLATFORMS) - set(seen)):
        refusals.append("dist/pypi has no wheel for " + p)
    return lines, refusals


def arg(argv, name):
    if name not in argv or argv.index(name) + 1 >= len(argv):
        raise Refused("missing " + name)
    return argv[argv.index(name) + 1]


def main(argv):
    try:
        if argv[:1] == ["manifest"]:
            digest, count = write_manifest(arg(argv, "--dist"), arg(argv, "--version"))
            print("manifest.json: " + str(count) + " packages; sha256 " + digest)
            return 0
        if argv[:1] == ["check"]:
            lines, refusals = check(arg(argv, "--dist"), arg(argv, "--version"), arg(argv, "--digest"), arg(argv, "--sums"),
                                    arg(argv, "--sig"), arg(argv, "--installer"), arg(argv, "--launcher"))
            print("\n".join(lines))
            if refusals:
                print("verify-packages: refused:\n" + "\n".join("  - " + r for r in refusals), file=sys.stderr)
                return 1
            print("verify-packages: " + str(len(lines)) + " packages checked against the signed release")
            return 0
        print(__doc__.strip().split("\n\n")[1], file=sys.stderr)
        return 2
    except Refused as e:
        print("verify-packages: refused: " + str(e), file=sys.stderr)
        return 1
    except (OSError, ValueError) as e:
        print("verify-packages: refused: " + type(e).__name__ + ": " + str(e), file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
