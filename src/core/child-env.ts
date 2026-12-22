type Env = Record<string, string | undefined>;

/** What a measured program may know of the person's settings: where its libraries are, and which GPUs they hid. Never a key, a sign-in or a home. */
const PASSED = ["PATH", "LD_LIBRARY_PATH", "SYSTEMROOT", "PROCESSOR_ARCHITECTURE", "OMP_NUM_THREADS"];
export function runnerEnv(env: Env): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) {
    const name = k.toUpperCase();
    if (v !== undefined && (PASSED.includes(name) || name.endsWith("_VISIBLE_DEVICES"))) out[k] = v;
  }
  return out;
}
