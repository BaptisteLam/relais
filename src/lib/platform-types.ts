import type { Endpoint, OutboxAttempt, OutboxCounts, OutboxEvent } from "../core/outbox.ts";
import type { Plan } from "../core/plans.ts";
import type { MessageState } from "../core/relay.ts";

export interface Me {
  login: string;
  name: string | null;
  email: string | null;
  avatar: string | null;
  createdAt: number;
  plan: Plan;
  used: number;
}
export interface ProjectSummary { id: string; name: string; createdAt: number }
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
