// End-to-end check of accounts, projects and real deliveries, against `npm run dev -- --port 5199`.
import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import type { EventDetail, ProjectState } from "../src/lib/platform-types.ts";

const base = process.argv[2] ?? "http://localhost:5199";
const PORT = 4010;
const run = Date.now().toString(36);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
function check(name: string, pass: boolean, detail: unknown = "") {
  if (!pass) failures++;
  console.log(pass ? "PASS" : "FAIL", name, pass ? "" : JSON.stringify(detail));
}

// The customer's server. The path chooses how it behaves.
const received: { path: string; id: string; body: any; raw: string; headers: Record<string, any> }[] = [];
const receiver = createServer(async (request, response) => {
  let raw = "";
  for await (const chunk of request) raw += chunk;
  const path = request.url!;
  const body = JSON.parse(raw);
  if (body.type === "relais.verification") {
    if (path.startsWith("/mute")) return response.end("hello");
    return response.end(body.data.challenge);
  }
  const id = String(request.headers["webhook-id"]);
  received.push({ path, id, body, raw, headers: request.headers });
  if (path.startsWith("/flaky") && received.filter((r) => r.id === id).length === 1) response.statusCode = 500;
  if (path.startsWith("/moved")) response.writeHead(302, { location: `http://localhost:${PORT}/stolen` });
  response.end("ok");
}).listen(PORT);

async function signIn(login: string) {
  const response = await fetch(`${base}/api/auth/local?login=${login}`, { redirect: "manual" });
  const cookie = response.headers.get("set-cookie")!.split(";")[0]!;
  return async (method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> => {
    const answer = await fetch(`${base}/api${path}`, { method, headers: { cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: answer.status, body: await answer.json().catch(() => null) };
  };
}
type Api = Awaited<ReturnType<typeof signIn>>;

const send = async (key: string, body: unknown, headers: Record<string, string> = {}) => {
  const response = await fetch(`${base}/api/v1/events`, {
    method: "POST", headers: { authorization: `Bearer ${key}`, ...headers }, body: typeof body === "string" ? body : JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json()) as any };
};
const order = (n: number) => ({ type: "order.paid", data: { order: n } });

async function until<T>(read: () => Promise<T>, done: (value: T) => boolean, ms = 15_000): Promise<T> {
  for (const end = Date.now() + ms; ; await sleep(200)) {
    const value = await read();
    if (done(value) || Date.now() > end) return value;
  }
}
const state = (api: Api, id: string) => async () => (await api("GET", `/projects/${id}`)).body as ProjectState;

async function project(api: Api, name: string, path: string, verify = true) {
  const { id } = (await api("POST", "/projects", { name })).body;
  const { secret: key } = (await api("POST", `/projects/${id}/keys`, { name: "Server" })).body;
  await api("PUT", `/projects/${id}/endpoint`, { url: `http://localhost:${PORT}${path}` });
  if (verify) await api("POST", `/projects/${id}/verify`);
  return { id, key } as { id: string; key: string };
}

async function deliveries() {
  const ada = await signIn(`ada-${run}`);
  const eve = await signIn(`eve-${run}`);
  const shop = await project(ada, "Shop", "/mute", false);

  const held = await send(shop.key, order(1));
  check("accepts an event before the endpoint is verified", held.status === 202, held);
  const refused = await ada("POST", `/projects/${shop.id}/verify`);
  check("refuses an endpoint that doesn't return the challenge", refused.body.ok === false, refused);
  await sleep(500);
  check("sends nothing to an unverified endpoint", !received.some((r) => r.path === "/mute"));

  await ada("PUT", `/projects/${shop.id}/endpoint`, { url: `http://localhost:${PORT}/ok` });
  check("verifies an endpoint that returns the challenge", (await ada("POST", `/projects/${shop.id}/verify`)).body.ok === true);
  const s = await until(state(ada, shop.id), (x) => x.counts.delivered === 1);
  check("then delivers the event it was holding", s.counts.delivered === 1, s.counts);

  const got = received.find((r) => r.id === held.body.id)!;
  const { secret } = (await ada("GET", `/projects/${shop.id}/secret`)).body;
  const expected = createHmac("sha256", Buffer.from(secret.slice(6), "base64"))
    .update(`${got.id}.${got.headers["webhook-timestamp"]}.${got.raw}`).digest("base64");
  check("signs the exact body it sends", got.headers["webhook-signature"] === `v1,${expected}`, got.headers);
  check("delivers the data unchanged", got.body.type === "order.paid" && got.body.data.order === 1, got.body);

  const twins = await Promise.all([1, 2, 3].map(() => send(shop.key, order(2), { "idempotency-key": "order-2" })));
  check("stores one event for a repeated key, even in parallel", new Set(twins.map((t) => t.body.id)).size === 1 && twins.filter((t) => t.body.duplicate).length === 2, twins);
  await until(state(ada, shop.id), (x) => x.counts.delivered === 2);
  check("delivers it once", received.filter((r) => r.id === twins[0]!.body.id).length === 1);
  check("counts it once", (await ada("GET", "/me")).body.used === 2, (await ada("GET", "/me")).body.used);

  const statuses = [
    ["a wrong key", 401, await send(`rl_${"x".repeat(43)}`, order(3))],
    ["invalid JSON", 400, await send(shop.key, "{nope")],
    ["a missing type", 400, await send(shop.key, { data: {} })],
    ["a body over 256 KB", 413, await send(shop.key, { type: "big", data: { text: "x".repeat(257 * 1024) } })],
  ] as const;
  for (const [name, status, answer] of statuses) check(`answers ${status} to ${name}`, answer.status === status, answer);
  check("refuses a private endpoint", (await ada("PUT", `/projects/${shop.id}/endpoint`, { url: "https://169.254.169.254/" })).status === 400);
  const foreign = await fetch(`${base}/api/projects`, { method: "POST", headers: { origin: "https://evil.example" }, body: "{}" });
  check("refuses a request from another site", foreign.status === 403, foreign.status);

  const keyId = (await state(ada, shop.id)()).keys[0]!.id;
  const own = await project(eve, "Eve", "/ok", false);
  const attempts: [string, string, unknown?][] = [
    ["GET", ""], ["PATCH", "", { name: "x" }], ["DELETE", ""], ["PUT", "/endpoint", { url: "https://evil.example/" }], ["POST", "/verify"], ["POST", "/test"],
    ["GET", "/secret"], ["POST", "/secret"], ["POST", "/keys", { name: "x" }], ["DELETE", `/keys/${keyId}`],
    ["GET", `/events/${held.body.id}`], ["POST", `/events/${held.body.id}/replay`], ["POST", "/replay"],
  ];
  const answers = await Promise.all(attempts.map(([method, path, body]) => eve(method, `/projects/${shop.id}${path}`, body)));
  check("answers 404 to another account on all 13 routes", answers.every((a) => a.status === 404), answers.map((a) => a.status));
  const through = [await eve("DELETE", `/projects/${own.id}/keys/${keyId}`), await eve("GET", `/projects/${own.id}/events/${held.body.id}`)];
  check("and through its own project", through.every((a) => a.status === 404), through);

  check("deletes a project", (await ada("DELETE", `/projects/${shop.id}`)).status === 200);
  check("and stops its key", (await send(shop.key, order(4))).status === 401);
  check("deletes an account", (await ada("DELETE", "/me")).status === 200);
  check("and ends its session", (await ada("GET", "/me")).status === 401);
  await eve("DELETE", "/me");
}

async function troubles() {
  const bob = await signIn(`bob-${run}`);
  const [flaky, moved] = await Promise.all([project(bob, "Flaky", "/flaky"), project(bob, "Moved", "/moved")]);
  check("stops at two projects on the free plan", (await bob("POST", "/projects", { name: "Three" })).status === 409);
  const [a, b] = await Promise.all([send(flaky.key, order(1)), send(moved.key, order(1))]);

  const f = await until(state(bob, flaky.id), (x) => x.counts.delivered === 1);
  const detail = (await bob("GET", `/projects/${flaky.id}/events/${a.body.id}`)).body as EventDetail;
  check("retries after a 500 and delivers", f.counts.delivered === 1 && detail.tries.map((t) => t.status).join() === "200,500", detail.tries);

  const redirected = (await bob("GET", `/projects/${moved.id}/events/${b.body.id}`)).body as EventDetail;
  check("records a redirect as a failure", redirected.state === "pending" && redirected.tries[0]?.status === 302, redirected);
  check("and never follows it", !received.some((r) => r.path === "/stolen"));

  check("sends a delivered event again on request", (await bob("POST", `/projects/${flaky.id}/events/${a.body.id}/replay`)).status === 200);
  const again = await until(async () => received.filter((r) => r.id === a.body.id).length, (n) => n === 3);
  check("with the same id", again === 3, again);
  await bob("DELETE", "/me");
}

try {
  await Promise.all([deliveries(), troubles()]);
} finally {
  receiver.close();
  receiver.closeAllConnections();
}
console.log(failures ? `${failures} failed` : "All passed");
process.exit(failures ? 1 : 0);
