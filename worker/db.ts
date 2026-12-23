import { PLANS, type PlanId } from "../src/core/plans.ts";

export interface User {
  id: string;
  login: string;
  name: string | null;
  email: string | null;
  avatar: string | null;
  plan: PlanId;
  createdAt: number;
}
export interface ProjectRow { id: string; name: string; createdAt: number }
export interface KeyRow { id: string; name: string; hint: string; createdAt: number }

export const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_KEYS = 10;
const USER = `u.id, u.login, u.name, u.email, u.avatar, u.plan, u.created_at AS createdAt`;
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
     RETURNING id, login, name, email, avatar, plan, created_at AS createdAt`,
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
    `SELECT ${USER} FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?`,
  ).bind(await sha256(token), now).first<User>();
}

export async function endSession(db: D1Database, token: string): Promise<void> {
  await db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).bind(await sha256(token)).run();
}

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

/** The only way the API reaches a project: someone else's project looks exactly like a missing one. */
export function ownedProject(db: D1Database, userId: string, id: string): Promise<ProjectRow | null> {
  return db.prepare(`SELECT ${PROJECT} FROM projects WHERE id = ? AND user_id = ?`).bind(id, userId).first<ProjectRow>();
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
