"""What this Python has of the packages that a kit lists, and what those ask for themselves. rightnow's own, run with -I.

No package is imported: all of it stands in the papers that an installer wrote beside each one. One JSON object comes in
and one goes out. None for a package: this Python has none of that name.
"""
import json, os, platform, re, site, sys

ask = json.load(sys.stdin)
said = None


def plain(name):
    return re.sub(r"[-_.]+", "-", name).lower()


try:
    from importlib import metadata
    # -I leaves out the user's own folder, and a package can be installed there. An environment that sees nothing around
    # itself has one prefix, and does not look there.
    places = ask["places"] + list(sys.path) + ([site.getusersitepackages()] if len(site.PREFIXES) > 1 else [])

    def names(paths):
        out = {}
        for one in metadata.distributions(path=paths):
            try:
                name = one.metadata["Name"]
            except Exception:
                continue
            if isinstance(name, str):
                out.setdefault(plain(name), one)
        return out

    here = names(places)
    # A kit's programs have a home of their own, so what lies in the user's own folder alone is not there for them.
    outside = names(ask["places"] + list(sys.path))

    def there(line):
        name = re.match(r"\s*([A-Za-z0-9][A-Za-z0-9._-]*)", line)
        return name is None or plain(name.group(1)) in here

    found = {}
    for name in ask["names"]:
        one = here.get(plain(name))
        found[name] = None if one is None else {"version": str(one.version), "needs": [[str(n), there(str(n))] for n in one.requires or []]}
    said = {"found": found, "user_only": sorted(n for n in here if n not in outside), "marks": {
        "os_name": os.name, "sys_platform": sys.platform, "platform_machine": platform.machine(), "platform_system": platform.system(),
        "platform_python_implementation": platform.python_implementation(), "implementation_name": sys.implementation.name,
        "python_version": ".".join(platform.python_version_tuple()[:2]), "python_full_version": platform.python_version()}}
except ImportError:
    pass
print(json.dumps(said))
