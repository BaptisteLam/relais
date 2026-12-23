import { PLANS, type PlanId } from "../src/core/plans.ts";
import type { PlanState } from "../src/core/subscription.ts";

export interface User {
  id: string;
  login: string;
  name: string | null;
  email: string | null;
  avatar: string | null;
  plan: PlanId;
  createdAt: number;
  customerId: string | null;
  planStatus: PlanState["status"];
  planEndsAt: number | null;
}
/** A project as one person sees it. `owner` is null on their own projects. */
export interface ProjectAccess extends ProjectRow { owner: string | null; ownerId: string; ownerPlan: PlanId }
export interface ProjectRow { id: string; name: string; createdAt: number }
export interface KeyRow { id: string; name: string; hint: string; createdAt: number }

export const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_KEYS = 10;
const USER_COLUMNS = `id, login, name, email, avatar, plan, created_at AS createdAt, stripe_customer_id AS customerId, plan_status AS planStatus, plan_ends_at AS planEndsAt`;
const PROJECT = `id, name, created_at AS createdAt`;
const KEY = `id, name, hint, created_at AS createdAt`;

export function randomToken(prefix: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return prefix + btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

export async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function upsertUser(
  db: D1Database,
  profile: { githubId: number; login: string; name: string | null; email: string | null; avatar: string | null },
  now: number,
): Promise<User> {
  const user = await db.prepare(
    `INSERT INTO users (id, github_id, login, name, email, avatar, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (github_id) DO UPDATE SET login = excluded.login, name = excluded.name, email = excluded.email, avatar = excluded.avatar
     RETURNING ${USER_COLUMNS}`,
  ).bind(crypto.randomUUID(), profile.githubId, profile.login, profile.name, profile.email, profile.avatar, now).first<User>();
  return user!;
}

export const deleteUser = (db: D1Database, id: string) => db.prepare(`DELETE FROM users WHERE id = ?`).bind(id).run();

/** Returns the token for the cookie. Only its hash is stored. */
export async function createSession(db: D1Database, userId: string, now: number): Promise<string> {
  const token = randomToken("");
  await db.batch([
    db.prepare(`DELETE FROM sessions WHERE expires_at <= ?`).bind(now),
    db.prepare(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)`)
      .bind(await sha256(token), userId, now + SESSION_MS),
  ]);
  return token;
}

export async function userForSession(db: D1Database, token: string, now: number): Promise<User | null> {
  return db.prepare(
    `SELECT ${USER_COLUMNS} FROM users WHERE id = (SELECT user_id FROM sessions WHERE token_hash = ? AND expires_at > ?)`,
  ).bind(await sha256(token), now).first<User>();
}

export async function endSession(db: D1Database, token: string): Promise<void> {
  await db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).bind(await sha256(token)).run();
}

export const endAllSessions = (db: D1Database, userId: string) => db.prepare(`DELETE FROM sessions WHERE user_id = ?`).bind(userId).run();

/** Null when the plan's project limit is reached. The check and the insert are one statement. */
export function createProject(db: D1Database, user: User, name: string, now: number): Promise<ProjectRow | null> {
  return db.prepare(
    `INSERT INTO projects (id, user_id, name, created_at)
     SELECT ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM projects WHERE user_id = ?) < ? RETURNING ${PROJECT}`,
  ).bind(crypto.randomUUID(), user.id, name, now, user.id, PLANS[user.plan].projects).first<ProjectRow>();
}

export async function listProjects(db: D1Database, userId: string): Promise<ProjectRow[]> {
  return (await db.prepare(`SELECT ${PROJECT} FROM projects WHERE user_id = ? ORDER BY created_at`).bind(userId).all<ProjectRow>()).results;
}

const ACCESS = `SELECT p.id, p.name, p.created_at AS createdAt, u.id AS ownerId, u.plan AS ownerPlan,
    CASE WHEN p.user_id = ? THEN NULL ELSE COALESCE(u.name, u.login) END AS owner
  FROM projects p JOIN users u ON u.id = p.user_id
  WHERE (p.user_id = ? OR (u.plan = 'team' AND EXISTS (SELECT 1 FROM members m WHERE m.owner_id = p.user_id AND m.user_id = ?)))`;

/** The person's own projects, then those of the teams they belong to. */
export async function accessibleProjects(db: D1Database, userId: string): Promise<ProjectAccess[]> {
  return (await db.prepare(`${ACCESS} ORDER BY owner IS NOT NULL, p.created_at`).bind(userId, userId, userId).all<ProjectAccess>()).results;
}

/** The only way the API reaches a project: one the person can't see looks exactly like a missing one. */
export function accessProject(db: D1Database, userId: string, id: string): Promise<ProjectAccess | null> {
  return db.prepare(`${ACCESS} AND p.id = ?`).bind(userId, userId, userId, id).first<ProjectAccess>();
}

export const renameProject = (db: D1Database, id: string, name: string) =>
  db.prepare(`UPDATE projects SET name = ? WHERE id = ?`).bind(name, id).run();
export const deleteProject = (db: D1Database, id: string) => db.prepare(`DELETE FROM projects WHERE id = ?`).bind(id).run();

/** The secret is returned once and never stored. Null when the project already has ten keys. */
export async function createKey(db: D1Database, projectId: string, name: string, now: number): Promise<{ key: KeyRow; secret: string } | null> {
  const secret = randomToken("rl_");
  const key = await db.prepare(
    `INSERT INTO api_keys (id, project_id, name, hint, key_hash, created_at)
     SELECT ?, ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM api_keys WHERE project_id = ?) < ? RETURNING ${KEY}`,
  ).bind(crypto.randomUUID(), projectId, name, secret.slice(-4), await sha256(secret), now, projectId, MAX_KEYS).first<KeyRow>();
  return key && { key, secret };
}

export async function listKeys(db: D1Database, projectId: string): Promise<KeyRow[]> {
  return (await db.prepare(`SELECT ${KEY} FROM api_keys WHERE project_id = ? ORDER BY created_at`).bind(projectId).all<KeyRow>()).results;
}

export async function revokeKey(db: D1Database, projectId: string, id: string): Promise<boolean> {
  return (await db.prepare(`DELETE FROM api_keys WHERE id = ? AND project_id = ? RETURNING id`).bind(id, projectId).first()) !== null;
}

export async function projectForKey(db: D1Database, secret: string): Promise<{ projectId: string; userId: string; plan: PlanId } | null> {
  return db.prepare(
    `SELECT p.id AS projectId, u.id AS userId, u.plan FROM api_keys k
     JOIN projects p ON p.id = k.project_id JOIN users u ON u.id = p.user_id WHERE k.key_hash = ?`,
  ).bind(await sha256(secret)).first();
}

const month = (now: number) => new Date(now).toISOString().slice(0, 7);

/** Counts one event, or returns false when the month's quota is used up. Atomic, so parallel requests can't overshoot. */
export async function takeUsage(db: D1Database, userId: string, plan: PlanId, now: number): Promise<boolean> {
  const row = await db.prepare(
    `INSERT INTO usage (user_id, month, events) VALUES (?, ?, 1)
     ON CONFLICT (user_id, month) DO UPDATE SET events = events + 1 WHERE events < ? RETURNING events`,
  ).bind(userId, month(now), PLANS[plan].events).first();
  return row !== null;
}

export const refundUsage = (db: D1Database, userId: string, now: number) =>
  db.prepare(`UPDATE usage SET events = events - 1 WHERE user_id = ? AND month = ? AND events > 0`).bind(userId, month(now)).run();

export async function usage(db: D1Database, userId: string, now: number): Promise<number> {
  return (await db.prepare(`SELECT events FROM usage WHERE user_id = ? AND month = ?`).bind(userId, month(now)).first<number>("events")) ?? 0;
}

/** Counts one AI diagnosis, or returns false when the month's are used up. */
export async function takeDiagnosis(db: D1Database, userId: string, plan: PlanId, now: number): Promise<boolean> {
  return (await db.prepare(
    `INSERT INTO usage (user_id, month, events, diagnoses) VALUES (?, ?, 0, 1)
     ON CONFLICT (user_id, month) DO UPDATE SET diagnoses = diagnoses + 1 WHERE diagnoses < ? RETURNING diagnoses`,
  ).bind(userId, month(now), PLANS[plan].diagnoses).first()) !== null;
}

export const refundDiagnosis = (db: D1Database, userId: string, now: number) =>
  db.prepare(`UPDATE usage SET diagnoses = diagnoses - 1 WHERE user_id = ? AND month = ? AND diagnoses > 0`).bind(userId, month(now)).run();

export async function diagnosesUsed(db: D1Database, userId: string, now: number): Promise<number> {
  return (await db.prepare(`SELECT diagnoses FROM usage WHERE user_id = ? AND month = ?`).bind(userId, month(now)).first<number>("diagnoses")) ?? 0;
}

const MAX_TOKENS = 10;
const TOKEN = `id, name, hint, created_at AS createdAt, used_at AS usedAt`;
export interface TokenRow extends KeyRow { usedAt: number | null }

/** An access token for AI agents. Returned once, stored as a hash. Null when the person already has ten. */
export async function createToken(db: D1Database, userId: string, name: string, now: number): Promise<{ token: TokenRow; secret: string } | null> {
  const secret = randomToken("rm_");
  const token = await db.prepare(
    `INSERT INTO agent_tokens (id, user_id, name, hint, token_hash, created_at)
     SELECT ?, ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM agent_tokens WHERE user_id = ?) < ? RETURNING ${TOKEN}`,
  ).bind(crypto.randomUUID(), userId, name, secret.slice(-4), await sha256(secret), now, userId, MAX_TOKENS).first<TokenRow>();
  return token && { token, secret };
}

export async function listTokens(db: D1Database, userId: string): Promise<TokenRow[]> {
  return (await db.prepare(`SELECT ${TOKEN} FROM agent_tokens WHERE user_id = ? ORDER BY created_at`).bind(userId).all<TokenRow>()).results;
}

export async function revokeToken(db: D1Database, userId: string, id: string): Promise<boolean> {
  return (await db.prepare(`DELETE FROM agent_tokens WHERE id = ? AND user_id = ? RETURNING id`).bind(id, userId).first()) !== null;
}

/** Whose token this is. "Last used" is written once a minute at most. */
export async function agentForToken(db: D1Database, secret: string, now: number): Promise<{ userId: string; tokenId: string; name: string } | null> {
  const row = await db.prepare(`SELECT id AS tokenId, user_id AS userId, name, used_at AS usedAt FROM agent_tokens WHERE token_hash = ?`)
    .bind(await sha256(secret)).first<{ userId: string; tokenId: string; name: string; usedAt: number | null }>();
  if (!row) return null;
  if (now - (row.usedAt ?? 0) > 60_000) await db.prepare(`UPDATE agent_tokens SET used_at = ? WHERE id = ?`).bind(now, row.tokenId).run();
  return { userId: row.userId, tokenId: row.tokenId, name: row.name };
}

export const setCustomer = (db: D1Database, userId: string, customerId: string) =>
  db.prepare(`UPDATE users SET stripe_customer_id = ? WHERE id = ? AND stripe_customer_id IS NULL`).bind(customerId, userId).run();

/** Null when no account has this customer, or when a more recent read is already stored. */
export function savePlan(db: D1Database, customerId: string, state: PlanState, readAt: number): Promise<{ id: string } | null> {
  return db.prepare(
    `UPDATE users SET plan = ?, plan_status = ?, plan_ends_at = ?, plan_synced_at = ?
     WHERE stripe_customer_id = ? AND plan_synced_at <= ? RETURNING id`,
  ).bind(state.plan, state.status, state.endsAt, readAt, customerId, readAt).first<{ id: string }>();
}

export const INVITE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_INVITES = 20;
export interface MemberRow { id: string; login: string; name: string | null; avatar: string | null; joinedAt: number }
export interface InviteRow { id: string; expiresAt: number }
export interface TeamRow { id: string; login: string; name: string | null; active: number }

export async function listMembers(db: D1Database, ownerId: string): Promise<MemberRow[]> {
  return (await db.prepare(
    `SELECT u.id, u.login, u.name, u.avatar, m.created_at AS joinedAt FROM members m JOIN users u ON u.id = m.user_id WHERE m.owner_id = ? ORDER BY m.created_at`,
  ).bind(ownerId).all<MemberRow>()).results;
}

/** The teams someone else invited this person to. */
export async function listTeams(db: D1Database, userId: string): Promise<TeamRow[]> {
  return (await db.prepare(
    `SELECT u.id, u.login, u.name, u.plan = 'team' AS active FROM members m JOIN users u ON u.id = m.owner_id WHERE m.user_id = ? ORDER BY m.created_at`,
  ).bind(userId).all<TeamRow>()).results;
}

export async function listInvites(db: D1Database, ownerId: string, now: number): Promise<InviteRow[]> {
  return (await db.prepare(`SELECT id, expires_at AS expiresAt FROM invites WHERE owner_id = ? AND expires_at > ? ORDER BY expires_at`)
    .bind(ownerId, now).all<InviteRow>()).results;
}

/** Returns the token for the link. Only its hash is stored. Null when 20 invites are already waiting. */
export async function createInvite(db: D1Database, ownerId: string, now: number): Promise<string | null> {
  const token = randomToken("");
  await db.prepare(`DELETE FROM invites WHERE expires_at <= ?`).bind(now).run();
  const row = await db.prepare(
    `INSERT INTO invites (id, owner_id, token_hash, expires_at)
     SELECT ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM invites WHERE owner_id = ?) < ? RETURNING id`,
  ).bind(crypto.randomUUID(), ownerId, await sha256(token), now + INVITE_MS, ownerId, MAX_INVITES).first();
  return row && token;
}

export async function inviteOwner(db: D1Database, token: string, now: number): Promise<{ id: string; name: string } | null> {
  return db.prepare(
    `SELECT u.id, COALESCE(u.name, u.login) AS name FROM invites i JOIN users u ON u.id = i.owner_id
     WHERE i.token_hash = ? AND i.expires_at > ? AND u.plan = 'team'`,
  ).bind(await sha256(token), now).first();
}

/**
 * Uses an invite once. The insert and the delete are one transaction, so two people can't share a link.
 * False when the invite is gone, the team is full, or it is the person's own team.
 */
export async function acceptInvite(db: D1Database, token: string, userId: string, now: number): Promise<boolean> {
  const hash = await sha256(token);
  const owner = await inviteOwner(db, token, now);
  if (!owner) return false;
  await db.batch([
    db.prepare(
      `INSERT INTO members (owner_id, user_id, created_at)
       SELECT i.owner_id, ?, ? FROM invites i JOIN users u ON u.id = i.owner_id
       WHERE i.token_hash = ? AND i.expires_at > ? AND i.owner_id <> ? AND u.plan = 'team'
         AND (SELECT COUNT(*) FROM members WHERE owner_id = i.owner_id) < ?
       ON CONFLICT DO NOTHING`,
    ).bind(userId, now, hash, now, userId, PLANS.team.members - 1),
    db.prepare(
      `DELETE FROM invites WHERE token_hash = ? AND EXISTS (SELECT 1 FROM members m WHERE m.owner_id = invites.owner_id AND m.user_id = ?)`,
    ).bind(hash, userId),
  ]);
  return (await db.prepare(`SELECT 1 AS yes FROM members WHERE owner_id = ? AND user_id = ?`).bind(owner.id, userId).first()) !== null;
}

export async function deleteInvite(db: D1Database, ownerId: string, id: string): Promise<boolean> {
  return (await db.prepare(`DELETE FROM invites WHERE id = ? AND owner_id = ? RETURNING id`).bind(id, ownerId).first()) !== null;
}

export async function removeMember(db: D1Database, ownerId: string, userId: string): Promise<boolean> {
  return (await db.prepare(`DELETE FROM members WHERE owner_id = ? AND user_id = ? RETURNING user_id`).bind(ownerId, userId).first()) !== null;
}
