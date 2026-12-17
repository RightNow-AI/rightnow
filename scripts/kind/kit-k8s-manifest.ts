/**
 * The manifest `rightnow kit manifest` prints (src/kit/kube.ts kubeManifest), for the Kubernetes test on a kind cluster
 * with no GPU (scripts/kind/kit-k8s-test.sh). A kit is the CLI's own object here: a real kit opens only under the
 * release's kit keys, which no runner holds. Four things change, and only these, so the cluster can run it:
 *   - the engine image is the stand-in loaded into kind (scripts/kind/standin.Dockerfile);
 *   - the GPU limit goes (kind has none);
 *   - the kit and model volumes are folders on every node (hostPath), read only as before;
 *   - STANDIN says how the stand-in behaves.
 * The probes, the rollout, its deadline, the cache folder on the container's own disk (made before serve.sh starts)
 * and the offline setting are kept as printed. It prints one JSON List, which kubectl apply takes.
 *
 *   bun scripts/kind/kit-k8s-manifest.ts NAME STANDIN [REPLICAS]
 */
import { kubeManifest } from "../../src/kit/kube.ts";
import type { LocalKit } from "../../src/kit/local.ts";

const [name = "kit-on", standin = "on", replicas = "1"] = process.argv.slice(2);
const kit = {
  manifest: { run_id: "run_kind_test", kit_id: "kit_run_kind_test", order: { gpu_vendor: "nvidia", gpu_name: "NVIDIA B200", gpu_count: 1, engine: "vllm", engine_version: "0.11.0" } },
  uk: { serve: { port: 8000, ready_s: 30, health: "/health" }, ops: [{ loader: "kitops", names: ["attn"] }] },
} as unknown as LocalKit;
const k = kubeManifest(kit, { image: `registry.invalid/standin@sha256:${"0".repeat(64)}`, name, replicas: Number(replicas) });
const [dep, ...rest] = Bun.YAML.parse(k.yaml) as Record<string, any>[];
const c = dep!.spec.template.spec.containers[0];
c.image = "kit-standin:1";
delete c.resources;
c.env.push({ name: "STANDIN", value: standin }, { name: "STANDIN_LOAD_S", value: "5" });
dep!.spec.template.spec.volumes = [
  { name: "kit", hostPath: { path: "/srv/rightnow-kit", type: "Directory" } },
  { name: "model", hostPath: { path: "/srv/rightnow-model", type: "Directory" } },
];
console.log(JSON.stringify({ apiVersion: "v1", kind: "List", items: [dep, ...rest] }));
