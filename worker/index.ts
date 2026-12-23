import { exports } from "cloudflare:workers";
import { CAUSES, type FaultCause } from "../src/core/types.ts";

export { Budget } from "./budget.ts";
export { Destination } from "./destination.ts";
export { Workspace } from "./workspace.ts";

declare global {
  interface Env {
    /** Optional secret. Set with `wrangler secret put ANTHROPIC_API_KEY`. */
    ANTHROPIC_API_KEY?: string;
  }
}

const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const fail = (status: number, error: string) => Response.json({ error }, { status });

async function handle(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const [, , resource, id, action] = url.pathname.split("/");
  if (resource !== "workspaces") return fail(404, "Not found.");

  // Browsers send Origin on every POST; another site must not drive a visitor's workspace.
  const origin = request.headers.get("origin");
  if (request.method === "POST" && origin && new URL(origin).host !== url.host) return fail(403, "Wrong origin.");

  if (!id) {
    if (request.method !== "POST") return fail(405, "Use POST.");
    const ip = request.headers.get("cf-connecting-ip") ?? "local";
    if (!(await env.CREATE_LIMIT.limit({ key: ip })).success) return fail(429, "Too many workspaces. Wait a minute and try again.");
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
      console.error("request failed", error instanceof Error ? error.message : error);
      return fail(503, "The relay is restarting. Your messages are stored; try again in a second.");
    }
  },
} satisfies ExportedHandler<Env>;
