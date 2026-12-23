import { exports } from "cloudflare:workers";
import { z } from "zod";
import { checkEndpoint } from "../src/core/endpoint.ts";
import { PLANS } from "../src/core/plans.ts";
import type { Me, ProjectState } from "../src/lib/platform-types.ts";
import { clearSession, currentUser, isLocal, sessionToken } from "./auth.ts";
import * as db from "./db.ts";

const MAX_EVENT_BYTES = 256 * 1024;
const STATES = ["pending", "in_flight", "delivered", "attention"];

const fail = (status: number, error: string, headers?: HeadersInit) => Response.json({ error }, { status, headers });
const notFound = () => fail(404, "Not found.");
const object = (projectId: string) => exports.Project.getByName(projectId);

const EventBody = z.object({
  type: z.string().regex(/^[\w.-]{1,100}$/, "type must be 1 to 100 letters, digits, dots, dashes or underscores"),
  data: z.record(z.string(), z.unknown(), "data must be an object"),
});
const Name = z.object({ name: z.string().trim().min(1).max(60) });
const Url = z.object({ url: z.string().trim() });

async function readBody<T>(request: Request, schema: z.ZodType<T>): Promise<T | null> {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  return parsed.success ? parsed.data : null;
}

/** Null when the body is larger than the limit. Counts bytes as they arrive: the length header can be missing or wrong. */
async function readCapped(request: Request, limit: number): Promise<string | null> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (!request.body) return "";
  for await (const chunk of request.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.length;
    if (size > limit) return null;
    chunks.push(chunk);
  }
  return new Blob(chunks as BlobPart[]).text();
}

const envelope = (type: string, data: unknown) => JSON.stringify({ type, timestamp: new Date().toISOString(), data });
const eventId = () => `evt_${crypto.randomUUID().replaceAll("-", "")}`;

type Owner = { projectId: string; userId: string; plan: db.User["plan"] };

/** Stores one event and counts it. Refused and repeated events are not counted. */
async function store(env: Env, owner: Owner, type: string, data: unknown, key: string | null): Promise<Response> {
  const now = Date.now();
  const plan = PLANS[owner.plan];
  if (!(await db.takeUsage(env.DB, owner.userId, owner.plan, now))) {
    return fail(429, `This account has used its ${plan.events.toLocaleString("en")} events for the month. Events already accepted are still delivered.`);
  }
  let accepted: { id: string; duplicate: boolean } | null = null;
  try {
    accepted = await object(owner.projectId).accept({ id: eventId(), type, payload: envelope(type, data), key }, plan.retentionDays);
  } finally {
    if (!accepted || accepted.duplicate) await db.refundUsage(env.DB, owner.userId, now);
  }
  if (!accepted) return fail(507, "This project has reached its 1 GB of stored events. Older events are deleted at the end of your plan's history.");
  return Response.json(accepted, { status: 202 });
}

/** POST /api/v1/events: the public API. It only accepts an API key, never the browser session. */
export async function handleIngest(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") return fail(405, "Use POST.", { allow: "POST" });
  const secret = /^Bearer (rl_[\w-]{43})$/.exec(request.headers.get("authorization") ?? "")?.[1];
  const owner = secret ? await db.projectForKey(env.DB, secret) : null;
  if (!owner) return fail(401, "Send a valid API key: Authorization: Bearer rl_…");
  if (!(await env.INGEST_LIMIT.limit({ key: owner.projectId })).success) {
    return fail(429, "Too many requests. A project accepts 300 events every 10 seconds.", { "retry-after": "10" });
  }
  const key = request.headers.get("idempotency-key");
  if (key !== null && (key === "" || key.length > 200)) return fail(400, "Idempotency-Key must be 1 to 200 characters.");
  const text = await readCapped(request, MAX_EVENT_BYTES);
  if (text === null) return fail(413, "An event can be 256 KB at most.");
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return fail(400, "The body isn't valid JSON.");
  }
  const event = EventBody.safeParse(json);
  if (!event.success) return fail(400, `${event.error.issues[0]!.message}. Expected {"type": "order.paid", "data": {…}}.`);
  return store(env, owner, event.data.type, event.data.data, key);
}

async function handleMe(request: Request, env: Env, user: db.User): Promise<Response> {
  if (request.method === "GET") {
    const { login, name, email, avatar, createdAt } = user;
    const used = await db.usage(env.DB, user.id, Date.now());
    return Response.json({ login, name, email, avatar, createdAt, plan: PLANS[user.plan], used } satisfies Me);
  }
  if (request.method !== "DELETE") return fail(405, "Use GET or DELETE.");
  // Events first: once the account is gone, nothing would lead back to them.
  await Promise.all((await db.listProjects(env.DB, user.id)).map((p) => object(p.id).destroy()));
  await db.deleteUser(env.DB, user.id);
  return Response.json({ ok: true }, { headers: { "set-cookie": clearSession } });
}

async function handleProject(request: Request, env: Env, url: URL, user: db.User, project: db.ProjectRow, path: string[]): Promise<Response> {
  const [resource, id, action] = path;
  const target = object(project.id);
  const route = `${request.method} ${resource ?? ""}${id ? "/:id" : ""}${action ? `/${action}` : ""}`;
  switch (route) {
    case "GET ": {
      const state = url.searchParams.get("state");
      const before = Number(url.searchParams.get("before")) || null;
      if (state !== null && !STATES.includes(state)) return fail(400, "Unknown state.");
      const [activity, keys] = await Promise.all([target.activity({ state, before }), db.listKeys(env.DB, project.id)]);
      return Response.json({ project, keys, ...activity } satisfies ProjectState);
    }
    case "PATCH ": {
      const body = await readBody(request, Name);
      if (!body) return fail(400, "Enter a name of 60 characters at most.");
      await db.renameProject(env.DB, project.id, body.name);
      return Response.json({ ok: true });
    }
    case "DELETE ":
      await target.destroy();
      await db.deleteProject(env.DB, project.id);
      return Response.json({ ok: true });
    case "PUT endpoint": {
      const body = await readBody(request, Url);
      const checked = checkEndpoint(body?.url ?? "", url.hostname, isLocal(env, url));
      if ("error" in checked) return fail(400, checked.error);
      await target.setEndpoint(checked.url);
      return Response.json({ ok: true });
    }
    case "POST verify":
      if (!(await env.CREATE_LIMIT.limit({ key: `verify:${user.id}` })).success) return fail(429, "Too many checks. Wait a minute and try again.");
      return Response.json(await target.verify());
    case "POST test":
      return store(env, { projectId: project.id, userId: user.id, plan: user.plan }, "relais.test", { message: "Hello from Relais" }, null);
    case "GET secret":
      return Response.json({ secret: await target.secret() });
    case "POST secret":
      return Response.json({ secret: await target.rotate() });
    case "POST keys": {
      const body = await readBody(request, Name);
      if (!body) return fail(400, "Enter a name of 60 characters at most.");
      const created = await db.createKey(env.DB, project.id, body.name, Date.now());
      return created ? Response.json(created, { status: 201 }) : fail(409, "A project can have ten keys. Revoke one first.");
    }
    case "DELETE keys/:id":
      return (await db.revokeKey(env.DB, project.id, id!)) ? Response.json({ ok: true }) : notFound();
    case "GET events/:id": {
      const event = await target.event(id!);
      return event ? Response.json(event) : notFound();
    }
    case "POST events/:id/replay":
      return (await target.replay(id!)) ? Response.json({ ok: true }) : fail(409, "This event is being sent right now, or no longer exists.");
    case "POST replay":
      return Response.json({ count: await target.replayAll() });
    default:
      return notFound();
  }
}

/** Everything the signed-in interface uses. */
export async function handlePlatform(request: Request, env: Env, url: URL, path: string[]): Promise<Response> {
  const [resource, id, ...rest] = path;
  const user = await currentUser(request, env);
  if (!user) return fail(401, "Sign in to continue.");
  if (resource === "signout" && request.method === "POST") {
    await db.endSession(env.DB, sessionToken(request)!);
    return Response.json({ ok: true }, { headers: { "set-cookie": clearSession } });
  }
  if (resource === "me") return handleMe(request, env, user);
  if (resource !== "projects") return notFound();
  if (!id) {
    if (request.method === "GET") return Response.json(await db.listProjects(env.DB, user.id));
    if (request.method !== "POST") return fail(405, "Use GET or POST.");
    const body = await readBody(request, Name);
    if (!body) return fail(400, "Enter a name of 60 characters at most.");
    const project = await db.createProject(env.DB, user, body.name, Date.now());
    return project ? Response.json(project, { status: 201 }) : fail(409, `The ${PLANS[user.plan].name} plan includes ${PLANS[user.plan].projects} projects.`);
  }
  const project = await db.ownedProject(env.DB, user.id, id);
  return project ? handleProject(request, env, url, user, project, rest) : notFound();
}
