import type { AlertKind } from "../core/alerts.ts";
import type { Endpoint, HealthHour, OutboxAttempt, OutboxCounts, OutboxEvent } from "../core/outbox.ts";
import type { Plan, PlanId } from "../core/plans.ts";
import type { Proposal } from "../core/proposals.ts";
import type { MessageState } from "../core/relay.ts";
import type { Controls } from "../core/remedies.ts";
import type { Diagnosis } from "../core/types.ts";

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
  /** `ready` is false when this server has no model key: the rules answer, and nothing is counted. */
  ai: { ready: boolean; used: number };
}
export interface AgentToken { id: string; name: string; hint: string; createdAt: number; usedAt: number | null }
/** The latest diagnosis of a real project. Each piece of evidence leads to its event. */
export interface ProjectDiagnosis extends Omit<Diagnosis, "evidence"> {
  notice: string | null;
  at: number;
  evidence: { attempt: string; why: string; eventId: string | null; type: string; status: number | null }[];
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
  /** Failed attempts in the last day. */
  recentFailures: number;
  diagnosis: ProjectDiagnosis | null;
  proposals: Proposal[];
  controls: Controls;
  held: number;
  health: HealthHour[];
  alert: AlertState | null;
}
export interface AlertState { kind: AlertKind; hint: string; error: string | null }
export interface ProjectHealth { hours: HealthHour[]; ready: boolean; retrying: number; attention: number }
/** Health is null when the project didn't answer in time. */
export interface ProjectListItem extends ProjectSummary { health: ProjectHealth | null }
export interface ProjectState extends ProjectActivity { project: ProjectSummary; keys: ApiKey[] }
export type EventDetail = OutboxEvent & { payload: string; tries: OutboxAttempt[] };
