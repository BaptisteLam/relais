import { exports } from "cloudflare:workers";
import { z } from "zod";
import { checkAlertUrl } from "../src/core/alerts.ts";
import { checkEndpoint } from "../src/core/endpoint.ts";
import { OWN_HOSTS } from "../src/core/site.ts";
import { readInbound } from "../src/core/inbound.ts";
import { PLANS } from "../src/core/plans.ts";
import { ActionSchema } from "../src/core/remedies.ts";
import type { Me, ProjectListItem, ProjectState, ProjectSummary } from "../src/lib/platform-types.ts";
import { clearSession, currentUser, isLocal, sessionToken } from "./auth.ts";
import { billingReady, handleBilling, stopBilling } from "./billing.ts";
import * as db from "./db.ts";
import { diagnoseProject } from "./diagnose.ts";
import { modelFor } from "./model.ts";
import { fail, notFound, readBody, readCapped } from "./http.ts";
import { handleInvite, handleTeam } from "./team.ts";

const MAX_EVENT_BYTES = 256 * 1024;
const STATES = ["pending", "in_flight", "delivered", "attention"];

const object = (projectId: string) => exports.Project.getByName(projectId);

const EventBody = z.object({
  type: z.string().regex(/^[\w.-]{1,100}$/, "type must be 1 to 100 letters, digits, dots, dashes or underscores"),
  data: z.record(z.string(), z.unknown(), "data must be an object"),
});
const Name = z.object({ name: z.string().trim().min(1).max(60) });
const Url = z.object({ url: z.string().trim() });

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

async function sender(env: Env, key: string | undefined, help: string): Promise<Owner | Response> {
  const owner = key && /^rl_[\w-]{43}$/.test(key) ? await db.projectForKey(env.DB, key) : null;
  if (!owner) return fail(401, help);
  const { success } = await env.INGEST_LIMIT.limit({ key: owner.projectId });
  return success ? owner : fail(429, "Too many requests. A project accepts 300 events every 10 seconds.", { "retry-after": "10" });
}

async function readEvent(request: Request): Promise<unknown> {
  const text = await readCapped(request, MAX_EVENT_BYTES);
  if (text === null) return fail(413, "An event can be 256 KB at most.");
  try {
    return JSON.parse(text);
  } catch {
    return fail(400, "The body isn't valid JSON.");
  }
}

/** POST /api/v1/in/:key: for services such as Stripe or GitHub, which can only be given an address. */
export async function handleInbound(request: Request, env: Env, key: string): Promise<Response> {
  if (request.method !== "POST") return fail(405, "Use POST.", { allow: "POST" });
  const owner = await sender(env, key, "This address doesn't exist, or its key was revoked.");
  if (owner instanceof Response) return owner;
  const json = await readEvent(request);
  if (json instanceof Response) return json;
  if (typeof json !== "object" || json === null || Array.isArray(json)) return fail(400, "The body must be a JSON object. In GitHub, set the content type to application/json.");
  const { type, key: repeat } = readInbound(request.headers, json as Record<string, unknown>);
  return store(env, owner, type, json, repeat);
}

/** POST /api/v1/events: the public API. It only accepts an API key, never the browser session. */
export async function handleIngest(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") return fail(405, "Use POST.", { allow: "POST" });
  const owner = await sender(env, /^Bearer (.+)$/.exec(request.headers.get("authorization") ?? "")?.[1], "Send a valid API key: Authorization: Bearer rl_…");
  if (owner instanceof Response) return owner;
  const key = request.headers.get("idempotency-key");
  if (key !== null && (key === "" || key.length > 200)) return fail(400, "Idempotency-Key must be 1 to 200 characters.");
  const json = await readEvent(request);
  if (json instanceof Response) return json;
  const event = EventBody.safeParse(json);
  if (!event.success) return fail(400, `${event.error.issues[0]!.message}. Expected {"type": "order.paid", "data": {…}}.`);
  return store(env, owner, event.data.type, event.data.data, key);
}

async function handleMe(request: Request, env: Env, user: db.User): Promise<Response> {
  if (request.method === "GET") {
    const { login, name, email, avatar, createdAt, plan, planStatus, planEndsAt } = user;
    const [used, diagnoses] = await Promise.all([db.usage(env.DB, user.id, Date.now()), db.diagnosesUsed(env.DB, user.id, Date.now())]);
    return Response.json({
      login, name, email, avatar, createdAt, planId: plan, plan: PLANS[plan], planStatus, planEndsAt, used,
      billing: { ready: billingReady(env), customer: user.customerId !== null },
      ai: { ready: modelFor(env) !== null, used: diagnoses },
    } satisfies Me);
  }
  if (request.method !== "DELETE") return fail(405, "Use GET or DELETE.");
  if (user.customerId) {
    try {
      await stopBilling(env, user.customerId);
    } catch (error) {
      console.error("could not cancel before deleting", error instanceof Error ? error.message : error);
      return fail(502, "Stripe didn't confirm that your subscription is cancelled, so nothing was deleted. Try again in a moment.");
    }
  }
  // Events next: once the account is gone, nothing would lead back to them.
  const own = (await db.accessibleProjects(env.DB, user.id)).filter((p) => p.ownerId === user.id);
  await Promise.all(own.map((p) => object(p.id).destroy()));
  await db.deleteUser(env.DB, user.id);
  return Response.json({ ok: true }, { headers: { "set-cookie": clearSession } });
}

async function handleProject(request: Request, env: Env, url: URL, user: db.User, project: db.ProjectAccess, path: string[]): Promise<Response> {
  const [resource, id, action] = path;
  const target = object(project.id);
  const route = `${request.method} ${resource ?? ""}${id ? "/:id" : ""}${action ? `/${action}` : ""}`;
  switch (route) {
    case "GET ": {
      const state = url.searchParams.get("state");
      const before = Number(url.searchParams.get("before")) || null;
      if (state !== null && !STATES.includes(state)) return fail(400, "Unknown state.");
      const search = url.searchParams.get("search")?.trim().slice(0, 100) || null;
      const [activity, keys] = await Promise.all([target.activity({ state, before, search }), db.listKeys(env.DB, project.id)]);
      return Response.json({ project: summary(project), keys, ...activity } satisfies ProjectState);
    }
    case "PATCH ": {
      const body = await readBody(request, Name);
      if (!body) return fail(400, "Enter a name of 60 characters at most.");
      await db.renameProject(env.DB, project.id, body.name);
      await target.rename(body.name);
      return Response.json({ ok: true });
    }
    case "DELETE ":
      if (project.owner) return fail(403, "Only the project's owner can delete it.");
      await target.destroy();
      await db.deleteProject(env.DB, project.id);
      return Response.json({ ok: true });
    case "PUT endpoint": {
      const body = await readBody(request, Url);
      const checked = checkEndpoint(body?.url ?? "", [...OWN_HOSTS, url.hostname], isLocal(env, url));
      if ("error" in checked) return fail(400, checked.error);
      await target.setEndpoint(checked.url);
      return Response.json({ ok: true });
    }
    case "POST verify":
      if (!(await env.CREATE_LIMIT.limit({ key: `verify:${user.id}` })).success) return fail(429, "Too many checks. Wait a minute and try again.");
      return Response.json(await target.verify());
    case "POST test": {
      const custom = await readEvent(request);
      if (custom instanceof Response) return custom;
      const event = EventBody.safeParse(custom);
      if (!event.success) return fail(400, `${event.error.issues[0]!.message}.`);
      const { type, data } = event.data;
      return store(env, { projectId: project.id, userId: project.ownerId, plan: project.ownerPlan }, type, data, null);
    }
    case "PUT alert": {
      const body = await readBody(request, Url);
      const checked = checkAlertUrl(body?.url ?? "", isLocal(env, url));
      if ("error" in checked) return fail(400, checked.error);
      await target.setAlert({ ...checked, name: project.name, link: `${url.origin}/app/projects/${project.id}` });
      return Response.json({ ok: true });
    }
    case "POST alert": {
      if (!(await env.CREATE_LIMIT.limit({ key: `alert:${user.id}` })).success) return fail(429, "Too many tests. Wait a minute and try again.");
      const error = await target.alert({ kind: "test" });
      return error ? fail(502, error) : Response.json({ ok: true });
    }
    case "DELETE alert":
      await target.setAlert(null);
      return Response.json({ ok: true });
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
    case "POST diagnosis": {
      const result = await diagnoseProject(env, project);
      return "error" in result ? fail(409, result.error) : Response.json(result.diagnosis);
    }
    case "POST proposals/:id/apply":
    case "POST proposals/:id/dismiss":
      return (await target.decide(id!, action === "apply", user.name ?? user.login)) ? Response.json({ ok: true })
        : fail(409, "This suggestion was already answered, or replaced by a newer one.");
    case "POST undo": {
      const body = await readBody(request, ActionSchema);
      if (!body) return fail(400, "Unknown setting.");
      await target.undo(body);
      return Response.json({ ok: true });
    }
    case "POST replay":
      return Response.json({ count: await target.replayAll() });
    default:
      return notFound();
  }
}

const summary = ({ id, name, createdAt, owner }: db.ProjectAccess): ProjectSummary => ({ id, name, createdAt, owner });

async function handleTokens(request: Request, env: Env, user: db.User, id: string | undefined): Promise<Response> {
  if (id) return request.method === "DELETE" && (await db.revokeToken(env.DB, user.id, id)) ? Response.json({ ok: true }) : notFound();
  if (request.method === "GET") return Response.json(await db.listTokens(env.DB, user.id));
  if (request.method !== "POST") return fail(405, "Use GET or POST.");
  const body = await readBody(request, Name);
  if (!body) return fail(400, "Enter a name of 60 characters at most.");
  const created = await db.createToken(env.DB, user.id, body.name, Date.now());
  return created ? Response.json(created, { status: 201 }) : fail(409, "You can have ten tokens. Revoke one first.");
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
  if (resource === "signout-all" && request.method === "POST") {
    await db.endAllSessions(env.DB, user.id);
    return Response.json({ ok: true }, { headers: { "set-cookie": clearSession } });
  }
  if (resource === "me") return handleMe(request, env, user);
  if (resource === "billing") return handleBilling(request, env, url, user, id);
  if (resource === "team") return handleTeam(request, env, user, path.slice(1));
  if (resource === "tokens") return handleTokens(request, env, user, id);
  if (resource === "invites") return handleInvite(request, env, user, id);
  if (resource !== "projects") return notFound();
  if (!id) {
    if (request.method === "GET") {
      const projects = await db.accessibleProjects(env.DB, user.id);
      return Response.json(await Promise.all(projects.map(async (p): Promise<ProjectListItem> =>
        ({ ...summary(p), health: await object(p.id).health().catch(() => null) }))));
    }
    if (request.method !== "POST") return fail(405, "Use GET or POST.");
    const body = await readBody(request, Name);
    if (!body) return fail(400, "Enter a name of 60 characters at most.");
    const project = await db.createProject(env.DB, user, body.name, Date.now());
    return project ? Response.json({ ...project, owner: null } satisfies ProjectSummary, { status: 201 }) : fail(409, `The ${PLANS[user.plan].name} plan includes ${PLANS[user.plan].projects} projects.`);
  }
  const project = await db.accessProject(env.DB, user.id, id);
  return project ? handleProject(request, env, url, user, project, rest) : notFound();
}
