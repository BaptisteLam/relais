import type { Endpoint, OutboxAttempt, OutboxCounts, OutboxEvent } from "../core/outbox.ts";
import type { Plan, PlanId } from "../core/plans.ts";
import type { MessageState } from "../core/relay.ts";

export interface Me {
  login: string;
  name: string | null;
  email: string | null;
  avatar: string | null;
  createdAt: number;
  planId: PlanId;
  plan: Plan;
  planStatus: "active" | "past_due" | null;
  /** Set when the plan is cancelled and runs until the end of the paid period. */
  planEndsAt: number | null;
  billing: { ready: boolean; customer: boolean };
  used: number;
}
/** `owner` is null on your own projects, and a name on the ones a team shares with you. */
export interface ProjectSummary { id: string; name: string; createdAt: number; owner: string | null }
export interface Invoice {
  id: string; number: string | null; createdAt: number; total: number; currency: string; status: string; url: string | null; pdf: string | null;
}
export interface Team {
  members: { id: string; login: string; name: string | null; avatar: string | null; joinedAt: number }[];
  invites: { id: string; expiresAt: number }[];
  teams: { id: string; login: string; name: string | null; active: boolean }[];
}
export interface ApiKey { id: string; name: string; hint: string; createdAt: number }
export interface ProjectActivity {
  endpoint: Endpoint | null;
  counts: OutboxCounts;
  /** The last 200 events, oldest first. */
  board: { id: string; type: string; state: MessageState; attempts: number }[];
  events: OutboxEvent[];
}
export interface ProjectState extends ProjectActivity { project: ProjectSummary; keys: ApiKey[] }
export type EventDetail = OutboxEvent & { payload: string; tries: OutboxAttempt[] };
