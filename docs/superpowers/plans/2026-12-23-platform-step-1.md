# Platform Step 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A signed-in user creates a project, connects a real HTTPS endpoint, sends events through an API key and sees every delivery attempt.

**Architecture:** D1 holds accounts, sessions, projects, key hashes and monthly usage. One `Project` Durable Object per project holds the endpoint, the signing secret, events and attempts, and delivers from its alarm. The public demo keeps its own objects and is not changed.

**Tech Stack:** Cloudflare Workers, Durable Objects (SQLite), D1, React 19, Tailwind 4, zod, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-23-platform-design.md`

## Global Constraints

- Free plan: 10,000 events a month, 3 days of history, 2 projects, 1 member. Retries are not counted.
- Over quota: 429 for new events; accepted events are still delivered.
- Event body: JSON, 256 KB at most. 202 only once stored.
- Delivery: HTTPS, port 443, no credentials in the URL, no IP or local names, redirects never followed, 2 KB of response read, 10 s timeout.
- About 24 h of retries. Signature follows Standard Webhooks.
- No delivery before the endpoint has echoed a challenge.
- Session tokens and API keys are stored as SHA-256 hashes only.
- Interface in English. No invented customers, figures or uptime.
- Local sign-in and `http://localhost` endpoints exist only when Vite runs in `development` mode.

## Review Focus

- Same `Idempotency-Key` sent twice, also concurrently: one event, counted once (Task 2 and 3 tests).
- Another account's project, event or key id: 404, never 403 or data (Task 5 script).
- Secret rotated while the receiver still has the old one: both signatures sent for 24 h (Task 2 test).
- Endpoint changed while events wait: they are held until the new address is verified (Task 2 test).
- Relay killed mid-delivery: the lease expires and the event is sent again (Task 2 test).

---

### Task 1: Accounts database

**Files:** Create `migrations/0001_accounts.sql`, `worker/db.ts`, `src/core/plans.ts`, `tests/d1.ts`, `tests/db.test.ts`. Modify `cloudflare.config.ts`.

**Interfaces, produced:**
- `PLANS: Record<PlanId, { name; events; retentionDays; projects }>`, `PlanId = "free" | "pro" | "team"`
- `randomToken(prefix: string): string`, `sha256(text: string): Promise<string>`
- `upsertUser(db, { githubId, login, name, email, avatar }): Promise<User>`
- `createSession(db, userId, now): Promise<string>`, `userForSession(db, token, now): Promise<User | null>`, `endSession(db, token)`
- `createProject(db, user, name, now): Promise<ProjectRow | null>` (null at the plan's limit), `listProjects`, `ownedProject(db, userId, id)`, `renameProject`, `deleteProject`
- `createKey(db, projectId, name, now): Promise<{ key: KeyRow; secret: string }>`, `listKeys`, `revokeKey`, `projectForKey(db, secret): Promise<{ projectId; user } | null>`
- `takeUsage(db, user, now): Promise<boolean>`, `refundUsage(db, userId, now)`, `usage(db, userId, now): Promise<number>`

- [ ] Write `tests/db.test.ts`, on `tests/d1.ts`, a small D1 stand-in over `node:sqlite` that runs the real migrations: expired session returns null; stored session and key never contain the token; third free project returns null; `ownedProject` with another user returns null; a revoked key returns null; `takeUsage` returns true 10,000 times then false, true again next month; deleting a user removes sessions, projects, keys and usage.
- [ ] `npx vitest run tests/db.test.ts` fails, implement, passes.
- [ ] Create the D1 database `relais` in the EU jurisdiction, bind it as `DB`, apply migrations locally. Commit.

### Task 2: Outbox

**Files:** Create `src/core/outbox.ts`, `tests/outbox.test.ts`.

**Interfaces, produced:** `class Outbox` over the existing `Sql`, with
- `accept({ id, type, payload, key }, now): { id: string; duplicate: boolean }`
- `setEndpoint(url, now)`, `markVerified()`, `endpoint: { url: string; verified: boolean } | null`
- `secrets(now): string[]`, `rotateSecret(now): string`
- `tick(clock, send): Promise<number>`, `nextWake(now): number | null`, `sweep(now, retentionMs): number`
- `counts()`, `events({ state?, before?, limit })`, `event(id)`, `replay(id, now): boolean`, `replayAll(now): number`
- `RETRY_DELAYS_MS = [5 s, 30 s, 2 min, 10 min, 30 min, 1 h, 2 h, 4 h, 8 h, 8 h]`, then set aside. Lease 30 s, batch 25.

- [ ] Write tests: healthy delivery; repeated key returns the first id with `duplicate: true`; crash between send and record redelivers; unverified endpoint sends nothing and `nextWake` ignores held events; changing the URL holds waiting events; 11 failures set the event aside, between 20 h and 26 h after acceptance, and `replay` sends it; rotation returns two secrets, one after 24 h; `sweep` removes finished events and keeps ones still retrying.
- [ ] Fails, implement, passes. Commit.

### Task 3: Safe delivery

**Files:** Create `src/core/endpoint.ts`, `src/core/signature.ts`, `worker/deliver.ts`, `tests/endpoint.test.ts`. Create `worker/project.ts` (Durable Object `Project`).

**Interfaces, produced:**
- `checkEndpoint(input: string, ownHost: string, local: boolean): { url: string } | { error: string }`
- `signatureHeaders(id, body, secrets, now): Promise<Record<string, string>>`
- `deliver(url, id, body, secrets): Promise<AttemptResult>`
- `Project` methods: `setup(retentionDays)`, `accept(event)`, `overview()`, `setEndpoint(url)`, `verify(): Promise<{ ok: boolean; reason: string }>`, `rotate()`, `secret()`, `events(query)`, `event(id)`, `replay(id)`, `replayAll()`, `destroy()`

- [ ] Write tests: refuse `http://`, port 8443, `user:pw@`, `127.0.0.1`, `[::1]`, `2130706433`, `localhost`, `x.local`, `x.internal`, single-label names, own host; accept `https://api.example.com/hook?x=1`; allow `http://localhost:4000` only when `local`. Signature equals an independently computed HMAC and carries one `v1,` entry per secret.
- [ ] Fails, implement, passes. Commit.

### Task 4: Sign-in and API

**Files:** Create `worker/auth.ts`, `worker/platform.ts`, `src/lib/platform-types.ts`. Modify `worker/index.ts`.

- GitHub OAuth with a `state` cookie, scope `read:user user:email`; cookie `__Host-relais_session`, `HttpOnly; Secure; SameSite=Lax`, 30 days.
- Origin must match on every non-GET request that carries a session.
- `/api/v1/events` accepts the API key only, never the session. 300 events per 10 s per project.
- `/api/me`, `/api/projects`, and per project: endpoint, verify, test event, secret, keys, events, replay, delete.

- [ ] Implement, `npm run typecheck` passes. Commit.

### Task 5: End-to-end script

**Files:** Create `evals/platform.ts`, script `smoke:platform`.

- [ ] Start a local receiver, sign in as two test users, and check: unverified endpoint holds events; wrong challenge refused; verified endpoint receives them with a valid signature; repeated key delivers once; 500 then 200 is retried; 302 is not followed; bodies over 256 KB get 413, invalid JSON 400, bad key 401; the second user gets 404 on every route of the first; deleting the project stops its key; deleting the account ends its session.
- [ ] Passes against `npm run dev`. Existing `npm test` and `npm run smoke` still pass. Commit.

### Task 6: Screens

**Files:** Create `src/lib/platform.ts` (fetch and polling hooks), `src/components/ui/{input,dialog,badge,copy}.tsx`, `src/pages/app/{login,projects,project,event,settings,account}.tsx`. Modify `src/app.tsx`, `src/lib/router.tsx`.

- Routes: `/login`, `/app`, `/app/projects/:id`, `/app/projects/:id/events/:event`, `/app/projects/:id/settings`, `/app/account`.
- New project flow shows the next missing step: endpoint, verification, key, first event.
- Destructive actions ask for the project name, or the login for an account.
- Every page has loading, empty and error states, works at 375 px and with a keyboard.

- [ ] Implement, build passes, check each page in the browser on desktop and at 375 px, no console errors. Commit.
