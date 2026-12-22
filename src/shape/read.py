"""The shape of a model, without a name or a value of it. Standard input: what each class of the library may say. Argument: the model's folder.

It reads config.json and the headers of the safetensors files, builds the class of the model library installed here with empty
tensors, and compares the two. It runs no code of the model, opens no connection, writes nothing, and prints one line."""
import json
import math
import os
import re
import struct
import sys

MOST_CONFIG, MOST_HEADER, MOST_TENSORS, MOST_DIFFERS, MOST_LIST = 4 << 20, 100 << 20, 200_000, 4096, 1024
TYPES = {"F64", "F32", "F16", "BF16", "I64", "I32", "I16", "I8", "U64", "U32", "U16", "U8", "BOOL", "F8_E4M3", "F8_E5M2", "C64"}


def end(state, **more):
    sys.stdout.write(json.dumps({"state": state, **more}) + "\n")
    sys.stdout.flush()
    os._exit(0)


def no(why, **more):
    end("not_covered", why=why, **more)


def quiet(event, args):
    if event in ("socket.connect", "socket.getaddrinfo", "socket.sendto"):
        raise RuntimeError("no connection is opened here")


def flat(value):
    for one in value:
        if isinstance(one, (list, tuple)):
            yield from flat(one)
        else:
            yield one


def number(v):
    return (type(v) is int and abs(v) < 1 << 63) or (type(v) is float and math.isfinite(v))


def fits(value, row, words):
    """Is this value one that may be told: a number, yes or no, a word of the library's own lists, or a list of these?"""
    if value is None:
        return True
    kinds = [row["kind"]] if isinstance(row["kind"], str) else row["kind"]
    if isinstance(value, (list, tuple)):
        inner = list(flat(value))
        if len(inner) > MOST_LIST:
            return False
        good = {"numbers": lambda v: number(v) or type(v) is bool, "words": lambda v: type(v) is str and v in words.get(row.get("words"), ())}
        return any(all(v is None or good[k](v) for v in inner) for k in kinds if k in good)
    good = {"number": number, "bool": lambda v: type(v) is bool, "word": lambda v: type(v) is str and v in words.get(row.get("words"), ())}
    return any(good[k](value) for k in kinds if k in good)


def written(value):
    """A fraction as the shortest text that reads back to the same double. Nobody writes it again."""
    if type(value) is float:
        return repr(value)
    return [written(v) for v in value] if isinstance(value, (list, tuple)) else value


def members(config, name, known):
    """(what of the config may be told, the same as the library takes it, how many values may not be told, how many
    members the class does not declare)."""
    rows, said, raw, unsaid, others = {**known["every"], **known["configs"][name]}, {}, {}, 0, 0
    for key, value in config.items():
        row = rows.get(key)
        if row is None:
            others += 1
        elif row["kind"] == "stays":
            # The names of what it tells apart stay here. How many there are is a side of its last tensor.
            if key == "id2label" and isinstance(value, dict):
                said["num_labels"] = raw["num_labels"] = len(value)
        elif fits(value, row, known["words"]):
            said[key], raw[key] = written(value), value
        elif isinstance(value, dict) and "of" in row:
            said[key], raw[key], more, rest = inside(value, row, known)
            unsaid, others = unsaid + more, others + rest
        else:
            unsaid += 1
    return said, raw, unsaid, others


def inside(value, row, known):
    """The same for a config inside another one, or for one by each kind of layer. A part that does not say which it is
    stays here whole."""
    each = known["words"].get(row.get("by"), ())
    if value and all(k in each and isinstance(v, dict) for k, v in value.items()):
        parts = {k: members(v, row["of"], known) for k, v in value.items()}
        return {k: p[0] for k, p in parts.items()}, {k: p[1] for k, p in parts.items()}, sum(p[2] for p in parts.values()), sum(p[3] for p in parts.values())
    name = known["types"].get(str(value.get("model_type"))) if row["of"] == "*" else row["of"]
    return members(value, name, known) if name in known["configs"] else ({}, {}, max(1, len(value)), 0)


def headers(folder):
    """Each tensor's type and sides, from the first bytes of each file. No weight is read."""
    found = {}
    names = sorted(n for n in os.listdir(folder) if n.endswith(".safetensors"))
    if not names:
        no("no_safetensors")
    for name in names:
        with open(os.path.join(folder, name), "rb") as f:
            size = struct.unpack("<Q", f.read(8))[0]
            if size > MOST_HEADER:
                no("unreadable")
            for key, t in json.loads(f.read(size)).items():
                if key == "__metadata__":
                    continue
                if t["dtype"] not in TYPES or len(found) >= MOST_TENSORS:
                    no("unreadable")
                found[key] = (t["dtype"].lower(), [int(n) for n in t["shape"]])
    return found


def main():
    sys.addaudithook(quiet)
    folder, known = sys.argv[1], json.load(sys.stdin)
    at = os.path.join(folder, "config.json")
    if not os.path.isfile(at) or os.path.getsize(at) > MOST_CONFIG:
        no("no_config")
    with open(at, encoding="utf-8") as f:
        config = json.load(f)
    if "auto_map" in config:
        no("own_code")
    if config.get("quantization_config") is not None:
        no("packed")
    named = config.get("architectures")
    name = named[0] if isinstance(named, list) and len(named) == 1 else None
    # Which class it is stays here, unless it is one of the list: a company's own class is named after the company.
    if name not in known["classes"]:
        no("class")
    have = headers(folder)
    try:
        import torch
        import transformers
    except Exception:
        end("no_library")
    version = re.match(r"\d+\.\d+\.\d+", transformers.__version__)
    if not version or not hasattr(transformers, name):
        end("no_library")
    try:
        # As the library gives it: only then do older names of a member read as today's. No code of the model is taken.
        whole, kind = transformers.AutoConfig.from_pretrained(folder, trust_remote_code=False, local_files_only=True), getattr(transformers, name)
        if type(whole).__name__ != known["classes"][name]:
            no("class")
        said, raw, unsaid, others = members(whole.to_dict(), known["classes"][name], known)
        # Built from what is told alone, as RightNow will build it. What hangs on anything else shows as a difference.
        with torch.device("meta"):
            model = kind(type(whole).from_dict(raw))
    except Exception:
        no("not_built")
    want = model.state_dict(keep_vars=True)
    names, prefix = list(want), getattr(model, "base_model_prefix", "") + "."
    # Some files leave out the first part of each name, and some add it.
    ways = (lambda n: n, lambda n: n[len(prefix):] if prefix != "." and n.startswith(prefix) else n, lambda n: prefix + n if prefix != "." else n)
    way = max(ways, key=lambda w: sum(w(n) in have for n in names))
    here = {n: have[way(n)] for n in names if way(n) in have}
    twins = {}
    for n in names:
        twins.setdefault(id(want[n]), []).append(n)
    parts, head = dict(model.named_modules()), getattr(model, "get_output_embeddings", lambda: None)()

    def group(n):
        m = parts.get(n.rpartition(".")[0])
        if m is head and head is not None:
            return "head"
        if isinstance(m, torch.nn.Embedding):
            return "embedding"
        if "norm" in type(m).__name__.lower():
            return "norm"
        return "inner" if isinstance(m, torch.nn.Linear) or type(m).__name__ == "Conv1D" else "other"

    seen = {}
    for n in here:
        counts = seen.setdefault(group(n), {})
        counts[here[n][0]] = counts.get(here[n][0], 0) + 1
    types = {g: max(sorted(c), key=lambda t: c[t]) for g, c in sorted(seen.items())}
    differs = []
    for i, n in enumerate(names):
        if n in here:
            if here[n][0] != types[group(n)] or here[n][1] != list(want[n].shape):
                differs.append([i, here[n][0], here[n][1]])
        elif not any(t in here for t in twins[id(want[n])]):
            differs.append([i, None, None])
    if len(differs) > MOST_DIFFERS or 2 * len(here) < len(names):
        no("not_the_class")
    shape = {"class": name, "config": said, "types": types, "differs": differs, "library": version.group(0), "list": known["version"], "not_known": unsaid, "others": others, "unplaced": len(have) - len(here)}
    end("read", shape=json.dumps(shape, separators=(",", ":"), ensure_ascii=True), tensors=len(have))


try:
    main()
except Exception:
    # What went wrong can hold a path or a name of theirs: the word alone is said.
    end("not_covered", why="unreadable")
