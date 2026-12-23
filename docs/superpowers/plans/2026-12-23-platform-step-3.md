# Platform Step 3 Implementation Plan: diagnosis and MCP

**Goal:** Relais explains why a real project's deliveries fail, and an AI agent can investigate and suggest a fix that only a signed-in person can apply.

**Architecture:** The project's Durable Object turns its delivery attempts into the same evidence the demo uses. The Worker runs the engine (Claude, or the rules) and stores the answer in the project. Fixes are a closed list of settings Relais itself controls. They are stored as proposals. The MCP server is one stateless endpoint, `/mcp`, that shares this code and has no way to apply anything.

**Spec:** `docs/superpowers/specs/2026-12-23-platform-design.md`

## Decisions (Claude's calls)

- The model reads attempts only: event type, size, status, timing, clock and the first 400 characters of the endpoint's reply. Never the body of an event.
- The closed list: pause and probe, hold one event type, limit the rate, wait longer, send set-aside events again. Each one can be undone.
- Causes that need a change in the customer's app (secret, clock, address, payload format) get written advice, not a button. In particular nobody can propose a new address: a reply from an endpoint could trick an agent into sending events elsewhere.
- A diagnosis counts against the project owner's month only when Claude answered. Without a key, over the quota or after an error, the rules answer, free, and the screen says so.
- Fewer than three recent failures: no diagnosis, nothing counted.
- Real projects have their own daily safety cap, apart from the demo's.
- An access token (`rm_…`) belongs to a person and reaches what that person can see. It is stored as a hash, shown once, and only works on `/mcp`. The API keys and the session don't work there.
- MCP uses the official SDK (specification 2026-07-28, older clients too). Clients that only accept OAuth can't connect yet; the documentation says so.
- Until Claude is measured on the 40 held-out cases, the pricing page doesn't sell AI diagnoses as available.

## Tasks

- [x] Delivery controls, incident window and proposals, with tests (`src/core/outbox.ts`, `src/core/remedies.ts`, `src/core/evidence.ts`)
- [x] Shared engine, monthly quota, access tokens, routes, with tests (`worker/engine.ts`, `worker/db.ts`, `worker/project.ts`, `worker/platform.ts`, `migrations/0003_ai.sql`)
- [x] MCP server, with tests using the official client (`worker/mcp.ts`, `evals/mcp.ts`)
- [x] Screens: diagnosis on the project page, tokens on the account page, `/docs/mcp`, pricing
- [x] End to end, then every existing check
- [ ] Claude's score on the 40 cases and its real cost, once the owner has added a key

## Review focus

- A reply that gives orders to the model or to the agent: no setting changes.
- A paused project: one probe at a time, no event loses its retries, and it resumes by itself.
- Two diagnoses at once: one runs, one is counted.
- A token after its owner is removed from the team, after it is revoked, and used on the other API routes.
- A proposal applied twice, or applied after being dismissed.
