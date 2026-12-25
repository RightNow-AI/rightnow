/**
 * The CLI a detached verify runs, for tests only: the same `kit verify <dir> --model <m> --json`, with
 * the test's kit keys (VERIFY_CHILD_KEYS: the shipped CLI trusts only the pinned keys) and a machine with one free B200
 * (VERIFY_CHILD_MACHINE: another one) in place of reading this one's. Not a test file: a test starts it through KitDeps.self.
 */
import { CliError, describeUnexpected } from "../src/core/errors.ts";
import { emit, emitError, processIo } from "../src/core/output.ts";
import { DETACHED_ENV } from "../src/kit/local.ts";
import { verifyKit } from "../src/kit/run.ts";
import type { Report } from "../src/machine/doctor.ts";

// As src/main.ts does for the shipped CLI: a hangup does not stop a detached verify.
if (process.env[DETACHED_ENV] === "1") process.on("SIGHUP", () => {});
const args = process.argv.slice(2);
const dir = args[2] ?? "";
const at = args.indexOf("--model");
const model = at >= 0 ? args[at + 1] : undefined;
const after = (flag: string): string | undefined => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
const keys = JSON.parse(process.env.VERIFY_CHILD_KEYS ?? "{}") as Record<string, string>;
const B200: Report = { os: "linux", gpu: { vendor: "nvidia", name: "NVIDIA B200", count: 1, memory_gb: 180, driver: "580.65.06", runtime: "13.0" }, engine: { name: "vllm", version: "0.11.0" }, checks: [], gpus: [{ index: 0, memory_used_mib: 0, busy: false }] };
const machine = process.env.VERIFY_CHILD_MACHINE ? JSON.parse(process.env.VERIFY_CHILD_MACHINE) as Report : B200;
const io = processIo(true);
verifyKit(dir, { model, post: args.includes("--post"), last: false, allowUnread: args.includes("--allow-unread-gpus"), asRoot: args.includes("--as-root"), whole: args.includes("--whole"), sounds: after("--sounds"), beside: after("--beside"), keyFrom: after("--key-from"), agreed: after("--agreed") }, io, { keys, machine: () => machine, arch: "x64" }).then(
  (r) => process.exit(emit(io, r)),
  (e) => process.exit(emitError(io, "kit verify", e instanceof CliError ? e : describeUnexpected(e))),
);
