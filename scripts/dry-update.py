"""The way from the public version to the next one, with an agent's session open all the while (dry-release.sh runs it in
a clean container after the public version was installed):

    python3 -I dry-update.py <public version> <next version> <the update's own line>

It says "ok" or "BAD" for each thing a person would notice, and ends with 1 on any BAD.
"""
import json
import shutil
import subprocess
import sys

OLD, NEW, UPDATE = sys.argv[1:4]
HELLO = {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "dry-release", "version": "1"}}
exe = shutil.which("rightnow")
bad = 0


def say(ok, *words):
    global bad
    bad += not ok
    print("ok  " if ok else "BAD ", *words, flush=True)


class Session:
    """What a coding agent holds open: `rightnow mcp`, asked over its standard input."""

    def __init__(self):
        self.at = 0
        self.program = subprocess.Popen([exe, "mcp"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
        self.version = self.ask("initialize", HELLO)["serverInfo"]["version"]
        self.tell({"jsonrpc": "2.0", "method": "notifications/initialized"})
        self.tools = [tool["name"] for tool in self.ask("tools/list")["tools"]]

    def tell(self, message):
        self.program.stdin.write(json.dumps(message) + "\n")
        self.program.stdin.flush()

    def ask(self, method, params=None):
        self.at += 1
        self.tell({"jsonrpc": "2.0", "id": self.at, "method": method, "params": params or {}})
        while True:
            said = json.loads(self.program.stdout.readline())
            if said.get("id") == self.at:
                return said.get("result") or said

    def answers(self):
        return self.program.poll() is None and not self.ask("tools/call", {"name": "rightnow_doctor", "arguments": {}}).get("isError")


def version():
    return subprocess.run([exe, "--version"], capture_output=True, text=True).stdout.strip()


say(version() == "rightnow " + OLD, "before:", version(), "at", exe)
old = Session()
say(old.version == OLD, "an open session speaks", old.version, "with", len(old.tools), "tools")
update = subprocess.run(["sh", "-c", UPDATE], capture_output=True, text=True)
say(update.returncode == 0, "the update ran", "" if update.returncode == 0 else (update.stdout + update.stderr)[-600:])
say(version() == "rightnow " + NEW, "after:", version(), "at the same path")
say(old.answers(), "the session that was open still answers")
new = Session()
say(new.version == NEW and new.answers(), "a new session speaks", new.version, "with", len(new.tools), "tools")
gone = sorted(set(old.tools) - set(new.tools))
print("tools that left:", ", ".join(gone) or "none", "| tools that came:", ", ".join(sorted(set(new.tools) - set(old.tools))) or "none")
sys.exit(1 if bad else 0)
