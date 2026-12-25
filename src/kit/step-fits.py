"""Which version of an engine this Python has, and the sums of some of its files. rightnow's own, run with -I.

The engine is neither imported nor started: its version stands in what its installer wrote, and the files are read as
bytes. One JSON object comes in and one goes out. A null version: this Python has no such engine.
"""
import hashlib, json, os, site, sys

ask = json.load(sys.stdin)
said = {"version": None, "files": []}
try:
    from importlib import metadata
    # -I leaves out the user's own folder, and an engine can be installed there. An environment does not look there.
    places = list(sys.path) + ([site.getusersitepackages()] if sys.prefix == sys.base_prefix else [])
    found = next(iter(metadata.distributions(name=ask["name"], path=places)), None)
    if found is not None:
        said["version"] = str(found.version)
        for path in ask["files"]:
            try:
                with open(os.path.join(str(found.locate_file("")), *path.split("/")), "rb") as f:
                    said["files"].append(hashlib.sha256(f.read()).hexdigest())
            except OSError:
                said["files"].append(None)
except ImportError:
    said = None
print(json.dumps(said))
