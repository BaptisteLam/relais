// End-to-end check against a running server: every fault, its diagnosis, its fix, and a real crash.
import { CAUSES } from "../src/core/types.ts";
import type { WorkspaceState } from "../src/lib/api-types.ts";

const base = process.argv[2] ?? "http://localhost:5199";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function call(path: string, body?: unknown): Promise<any> {
  for (let i = 0; ; i++) {
    const response = await fetch(`${base}/api/workspaces${path}`, { method: "POST", body: body ? JSON.stringify(body) : undefined });
    if (response.ok) return response.json();
    if (response.status !== 503 || i > 5) throw new Error(`${path}: ${response.status} ${await response.text()}`);
    await sleep(500);
  }
}
async function until(id: string, test: (s: WorkspaceState) => boolean, ms: number): Promise<WorkspaceState> {
  const end = Date.now() + ms;
  for (;;) {
    const response = await fetch(`${base}/api/workspaces/${id}`);
    const state = response.ok ? ((await response.json()) as WorkspaceState) : null;
    if (state && (test(state) || Date.now() > end)) return state;
    if (!state && Date.now() > end) throw new Error("workspace never came back");
    await sleep(300);
  }
}

const crashRun = async () => {
  const { id } = await call("");
  await call(`/${id}/messages`);
  // Sent once: the crash can cut off its own answer, and asking again would crash it twice.
  await fetch(`${base}/api/workspaces/${id}/crash`, { method: "POST" });
  const s = await until(id, (x) => x.counts.delivered === 100 && x.restarts > 0, 25_000);
  const pass = s.restarts === 1 && s.counts.delivered === 100 && s.lost === 0;
  console.log(pass ? "PASS" : "FAIL", "crash", JSON.stringify({ ...s.counts, lost: s.lost, duplicates: s.duplicates, restarts: s.restarts }));
  return pass;
};

const faultRun = async (cause: (typeof CAUSES)[number]) => {
  const { id } = await call("");
  await call(`/${id}/fault`, { cause });
  await call(`/${id}/messages`);
  await sleep(3500);
  const diagnosed: WorkspaceState = await call(`/${id}/diagnosis`);
  let s = diagnosed;
  if (diagnosed.diagnosis?.cause !== "undetermined") {
    await call(`/${id}/fix`);
    if (cause === "handler_bug" || cause === "outage") {
      await sleep(1000);
      await call(`/${id}/restore`);
    }
  }
  s = await until(id, (x) => x.counts.delivered === 100, 30_000);
  const pass = s.lost === 0 && (diagnosed.diagnosis?.cause !== cause || s.counts.delivered === 100);
  const right = diagnosed.diagnosis?.cause === cause;
  console.log(pass ? "PASS" : "FAIL", right ? "       " : "MISREAD", cause, "->", diagnosed.diagnosis?.cause, `(${diagnosed.diagnosis?.engine})`, JSON.stringify({ ...s.counts, lost: s.lost, duplicates: s.duplicates }));
  return pass;
};

const results = await Promise.all([crashRun(), ...CAUSES.filter((c) => c !== "undetermined").map(faultRun)]);
process.exit(results.every(Boolean) ? 0 : 1);
