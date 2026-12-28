import { existsSync, readFileSync } from "node:fs";

/** A cgroup line of a container's runtime. */
const CONTAINER_CGROUP = /docker|containerd|kubepods|libpod|crio|lxc/;

function readOr(path: string): string {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
}

/** The machine's own facts say this process runs inside a container. */
export function containerFacts(read: (path: string) => string = readOr, exists: (path: string) => boolean = existsSync): boolean {
  if (exists("/.dockerenv") || exists("/run/.containerenv")) return true;
  if (CONTAINER_CGROUP.test(read("/proc/1/cgroup"))) return true;
  // mountinfo: "<id> <parent> <dev> <root> <mount point> <options> ... - <fs type> <source> <super options>"
  return read("/proc/self/mountinfo").split("\n").some((l) => {
    const f = l.split(" ");
    const sep = f.indexOf("-");
    return f[4] === "/" && sep > 0 && f[sep + 1] === "overlay";
  });
}
