import { z } from "zod";
import { PLANS } from "../src/core/plans.ts";
import type { Team } from "../src/lib/platform-types.ts";
import * as db from "./db.ts";
import { fail, notFound, readBody } from "./http.ts";

const TokenBody = z.object({ token: z.string().regex(/^[\w-]{43}$/) });
const GONE = "This invite has expired, was already used, or its team is no longer active. Ask for a new link.";

export async function handleTeam(request: Request, env: Env, user: db.User, [resource, id]: string[]): Promise<Response> {
  switch (`${request.method} ${resource ?? ""}${id ? "/:id" : ""}`) {
    case "GET ": {
      const [members, invites, teams] = await Promise.all([
        db.listMembers(env.DB, user.id), db.listInvites(env.DB, user.id, Date.now()), db.listTeams(env.DB, user.id),
      ]);
      return Response.json({ members, invites, teams: teams.map((t) => ({ ...t, active: t.active === 1 })) } satisfies Team);
    }
    case "POST invites": {
      if (user.plan !== "team") return fail(403, "Inviting people needs the Team plan.");
      if ((await db.listMembers(env.DB, user.id)).length >= PLANS.team.members - 1) return fail(409, `A team has ${PLANS.team.members} people at most. Remove someone first.`);
      const token = await db.createInvite(env.DB, user.id, Date.now());
      return token ? Response.json({ token }, { status: 201 }) : fail(409, "20 invites are already waiting. Cancel one first.");
    }
    case "DELETE invites/:id":
      return (await db.deleteInvite(env.DB, user.id, id!)) ? Response.json({ ok: true }) : notFound();
    case "DELETE members/:id":
      return (await db.removeMember(env.DB, user.id, id!)) ? Response.json({ ok: true }) : notFound();
    case "DELETE memberships/:id":
      return (await db.removeMember(env.DB, id!, user.id)) ? Response.json({ ok: true }) : notFound();
    default:
      return notFound();
  }
}

/** The token travels in the body, never in an address, so it isn't written to the request logs. */
export async function handleInvite(request: Request, env: Env, user: db.User, action: string | undefined): Promise<Response> {
  if (request.method !== "POST" || (action !== "preview" && action !== "accept")) return notFound();
  const body = await readBody(request, TokenBody);
  if (!body) return fail(404, GONE);
  if (action === "preview") {
    const owner = await db.inviteOwner(env.DB, body.token, Date.now());
    return owner ? Response.json({ owner: owner.name, own: owner.id === user.id }) : fail(404, GONE);
  }
  return (await db.acceptInvite(env.DB, body.token, user.id, Date.now())) ? Response.json({ ok: true }) : fail(409, "This invite can't be used: it is gone, or the team is full. Ask for a new link.");
}
