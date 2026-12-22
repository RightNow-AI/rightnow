"""Runs a program as an ordinary user where this shell is root. That user need not exist: a free number is enough.

    python3 -I plain.py UID GID GROUPS WORD...        becomes that user for good, then is replaced by the program
    python3 -I plain.py UID GID GROUPS < THINGS       runs nothing, and prints which of the things that user can use

GROUPS: numbers with commas, or -. THINGS: one JSON object of lists of paths, by any name: true means that every one of
them can be read, and a folder entered. `python` is added here: this very Python starts, and what root's own Python loads
from is open to that user too. Exit 78: this machine gives no other user. Standard library only.
"""
import ctypes, json, os, subprocess, sys

NOT_HERE = 78
FOUND = "import json, sys; print(json.dumps([sys.executable, sys.prefix, sys.base_prefix] + sys.path))"


def become(uid, gid, groups):
    try:
        os.setgroups(groups)
        os.setgid(gid)
        os.setuid(uid)                                                # of root: the real, the effective and the saved one
    except OSError as e:
        print("plain: this machine gives no other user: %s" % e.strerror, file=sys.stderr, flush=True)
        sys.exit(NOT_HERE)
    if sys.platform.startswith("linux"):
        ctypes.CDLL(None).prctl(38, 1, 0, 0, 0)                       # no program behind this one gains a right again
    try:
        os.setuid(0)
    except OSError:
        return
    print("plain: this machine lets that user be root again", file=sys.stderr, flush=True)
    sys.exit(NOT_HERE)


def opens(path):
    return os.access(path, os.R_OK | os.X_OK if os.path.isdir(path) else os.R_OK)


def starts():
    try:
        return subprocess.run([sys.executable, "-B", "-c", ""], stdin=subprocess.DEVNULL, capture_output=True).returncode == 0
    except OSError:
        return False


if __name__ == "__main__":
    uid, gid = int(sys.argv[1]), int(sys.argv[2])
    groups, words = [int(g) for g in sys.argv[3].split(",") if g != "-"], sys.argv[4:]
    if words:
        become(uid, gid, groups)
        os.execv(words[0], words)
    things = json.load(sys.stdin)
    # Asked while still root: afterwards a folder that is closed to the other user looks like one that is not there.
    found = subprocess.run([sys.executable, "-B", "-c", FOUND], stdin=subprocess.DEVNULL, capture_output=True, text=True).stdout
    python = [p for p in json.loads(found) if p and os.path.exists(p)]
    become(uid, gid, groups)
    said = {name: all(opens(p) for p in paths) for name, paths in things.items()}
    said["python"] = starts() and all(opens(p) for p in python)
    print(json.dumps(said))
