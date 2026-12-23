import { exports } from "cloudflare:workers";
import { handleAuth } from "./auth.ts";
import { handleStripeWebhook } from "./billing.ts";
import { handleMcp } from "./mcp.ts";
import { handlePage } from "./pages.ts";
import { handleInbound, handleIngest, handlePlatform } from "./platform.ts";
import { CAUSES, type FaultCause } from "../src/core/types.ts";

export { Budget } from "./budget.ts";
export { Destination } from "./destination.ts";
export { Monitor } from "./monitor.ts";
export { Project } from "./project.ts";
export { Workspace } from "./workspace.ts";
import { demoRows } from "./workspace.ts";

const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const DEMO_FULL = "The demo has used today's allowance, so that real deliveries keep theirs. It opens again at midnight UTC.";
const demoIsOpen = (env: Env) => demoRows().hasRoom(Number(env.DEMO_DAILY_ROWS));
const fail = (status: number, error: string) => Response.json({ error }, { status });

async function handle(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname === "/mcp") return handleMcp(request, env, url);
  if (!url.pathname.startsWith("/api/")) return handlePage(request, env, url);
  const path = url.pathname.split("/").slice(2);
  const [resource, id, action] = path;
  if (resource === "v1" && id === "events" && path.length === 2) return handleIngest(request, env);
  if (resource === "v1" && id === "in" && path.length === 3) return handleInbound(request, env, action!);
  if (resource === "status" && path.length === 1 && request.method === "GET") return Response.json(await exports.Monitor.getByName("main").report());
  if (resource === "stripe" && id === "webhook" && path.length === 2) return handleStripeWebhook(request, env);

  // Browsers send Origin on every request that changes something; another site must not act for a visitor.
  const origin = request.headers.get("origin");
  if (request.method !== "GET" && origin && (!URL.canParse(origin) || new URL(origin).host !== url.host)) return fail(403, "Wrong origin.");
  if (resource === "auth" && request.method === "GET") return handleAuth(request, env, url, id);
  if (resource !== "workspaces") return handlePlatform(request, env, url, path);

  if (!id) {
    if (request.method !== "POST") return fail(405, "Use POST.");
    const ip = request.headers.get("cf-connecting-ip") ?? "local";
    if (!(await env.CREATE_LIMIT.limit({ key: ip })).success) return fail(429, "Too many workspaces. Wait a minute and try again.");
    if (!(await demoIsOpen(env))) return fail(429, DEMO_FULL);
    const created = crypto.randomUUID();
    await exports.Workspace.getByName(created).open();
    return Response.json({ id: created }, { status: 201 });
  }

  if (!ID.test(id)) return fail(404, "Unknown workspace.");
  const workspace = exports.Workspace.getByName(id);
  if (!(await workspace.exists())) return fail(404, "This workspace has expired.");
  if (request.method === "GET" && !action) return Response.json(await workspace.state());
  if (request.method !== "POST") return fail(405, "Use POST.");

  switch (action) {
    case "messages":
      if (!(await demoIsOpen(env))) return fail(429, DEMO_FULL);
      if (!(await workspace.sendMessages(100))) return fail(409, "This workspace is full. Start a new one.");
      break;
    case "fault": {
      const { cause } = (await request.json().catch(() => ({}))) as { cause?: string };
      if (cause === "undetermined" || !CAUSES.includes(cause as FaultCause)) return fail(400, "Unknown fault.");
      await workspace.breakWith(cause as FaultCause);
      break;
    }
    case "restore":
      await workspace.restore();
      break;
    case "crash":
      await workspace.crash();
      break;
    case "diagnosis":
      if (!(await workspace.diagnose())) return fail(429, "This workspace has used its 8 diagnoses. Start a new one.");
      break;
    case "fix":
      if (!(await workspace.applyFix())) return fail(409, "There is no fix to apply.");
      break;
    default:
      return fail(404, "Not found.");
  }
  return Response.json(await workspace.state());
}

export default {
  async fetch(request, env): Promise<Response> {
    try {
      return await handle(request, env);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error("request failed", message);
      if (message.includes("free tier")) return fail(503, "Relais has reached today's storage limit. Send again after midnight UTC.");
      return fail(503, "The server is restarting. Everything already accepted is stored; try again in a second.");
    }
  },
} satisfies ExportedHandler<Env>;
