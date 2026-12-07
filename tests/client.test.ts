import { describe, expect, test } from "bun:test";
import { createServer, type Socket } from "node:net";
import { call } from "../src/api/client.ts";
import type { Session } from "../src/auth/session.ts";
import { CliError } from "../src/core/errors.ts";
import { outcomeOf, readRun, waitForRun, type WaitClock } from "../src/remote.ts";

/**
 * call(), the one door to RightNow, against a plain loopback socket that can break an answer halfway: the headers and
 * part of the body sent, then the connection dropped or left hanging. Nothing leaves this machine.
 */

const RUN = "run_body001";
const TOKEN = "at_" + "b1o2d3y4".repeat(6);
const runJson = (more: Record<string, unknown> = {}) =>
  JSON.stringify({ id: RUN, order: { gpu_vendor: "nvidia", gpu_name: "NVIDIA B200", gpu_count: 1, engine: "vllm", engine_version: "0.11.0" }, state: "measuring", kit_state: "locked", result: null, trace: null, kit: null, ...more });

type Answer = "drop" | "hang" | { body: string };

/** A loopback server that answers its n-th connection (from 0) as `answer(n)` says, once the request's head is in. */
async function raw(answer: (n: number) => Answer): Promise<{ url: string; connections: () => number; stop: () => void }> {
  let n = 0;
  const open = new Set<Socket>();
  const server = createServer((s) => {
    open.add(s);
    s.on("close", () => open.delete(s));
    s.on("error", () => {});
    const a = answer(n++);
    let head = "";
    let answered = false;
    s.on("data", (d) => {
      head += d.toString("latin1");
      if (answered || !head.includes("\r\n\r\n")) return;
      answered = true;
      if (typeof a === "object") {
        const bytes = Buffer.from(a.body);
        s.end(`HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: ${bytes.length}\r\nConnection: close\r\n\r\n${a.body}`);
        return;
      }
      // The headers and the first bytes of a body said to be 100 bytes long, then the end of the connection or nothing.
      s.write('HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 100\r\n\r\n{"sta', () => {
        if (a === "drop") setTimeout(() => s.destroy(), 50);
      });
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const port = (server.address() as { port: number }).port;
  return {
    url: `http://127.0.0.1:${port}`,
    connections: () => n,
    stop: () => {
      for (const s of open) s.destroy();
      server.close();
    },
  };
}

const failure = (p: Promise<unknown>): Promise<CliError> => p.then(() => { throw new Error("it did not fail"); }, (e: unknown) => e as CliError);

describe("an answer that breaks off while its body arrives", () => {
  test("a GET reads it again, and the second answer is the one used", async () => {
    const api = await raw((n) => (n === 0 ? "drop" : { body: runJson() }));
    try {
      const r = await call<{ state: string }>(api.url, { method: "GET", path: `/optimizations/${RUN}` });
      expect(r.body.state).toBe("measuring");
      expect(api.connections()).toBe(2);
    } finally {
      api.stop();
    }
  });

  test("a GET that keeps breaking off is network, exit 7, after its two tries again: never a fault inside the CLI", async () => {
    const api = await raw(() => "drop");
    try {
      const e = await failure(call(api.url, { method: "GET", path: `/optimizations/${RUN}` }));
      expect(e).toBeInstanceOf(CliError);
      expect([e.code, e.exit]).toEqual(["network", "network"]);
      expect(api.connections()).toBe(3);
    } finally {
      api.stop();
    }
  }, 20_000);

  test("a POST that breaks off, or a body that does not come in time, is network at once, and never sent twice", async () => {
    for (const how of ["drop", "hang"] as const) {
      const api = await raw(() => how);
      try {
        const e = await failure(call(api.url, { method: "POST", path: `/optimizations/${RUN}/stop`, retry: false, timeoutMs: 500 }));
        expect(e).toBeInstanceOf(CliError);
        expect([e.code, e.exit], how).toEqual(["network", "network"]);
        expect(api.connections(), how).toBe(1);
      } finally {
        api.stop();
      }
    }
  });

  test("a stop from outside while the body arrives ends the call at once, with no try again", async () => {
    const api = await raw(() => "hang");
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 300);
    try {
      const started = Date.now();
      const e = await failure(call(api.url, { method: "GET", path: `/optimizations/${RUN}`, signal: stop.signal }));
      expect([e.code, e.exit]).toEqual(["network", "network"]);
      expect(api.connections()).toBe(1);
      expect(Date.now() - started).toBeLessThan(5_000);
    } finally {
      api.stop();
    }
  });

  test("a wait for the end waits a broken-off read out, as a read that did not reach RightNow, and still sees the end", async () => {
    // The first read, then three that break off (one read and its two tries again), then the run done.
    const api = await raw((n) => (n === 0 ? { body: runJson() } : n <= 3 ? "drop" : { body: runJson({ state: "confirmed", kit_state: "ready" }) }));
    const session: Session = { base: api.url, env: {}, fixed: true, creds: { api: api.url, access_token: TOKEN, refresh_token: "", expires_utc: "9999-12-31T00:00:00Z", workspace: { id: "", name: "" } } };
    let t = 1_000_000;
    const clock: WaitClock = { now: () => t, sleep: async (ms) => void (t += ms) };
    try {
      const first = await readRun(session, RUN);
      const w = await waitForRun({ session, id: RUN, first, capS: 3600, clock, until: "move" });
      expect(outcomeOf(w)).toBe("kit_ready");
      expect(api.connections()).toBe(5);
    } finally {
      api.stop();
    }
  }, 20_000);
});
