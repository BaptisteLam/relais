export type PlanId = "free" | "pro" | "team";

export interface Plan {
  name: string;
  /** Euros per month. */
  price: number;
  /** Accepted events per calendar month (UTC), all projects together. Retries are not counted. */
  events: number;
  retentionDays: number;
  projects: number;
  /** People with access, the owner included. */
  members: number;
  /** Diagnoses answered by the model, per month, all projects together. Rule answers are not counted. */
  diagnoses: number;
}

export const PLANS: Record<PlanId, Plan> = {
  free: { name: "Free", price: 0, events: 10_000, retentionDays: 3, projects: 2, members: 1, diagnoses: 10 },
  pro: { name: "Pro", price: 19, events: 100_000, retentionDays: 30, projects: 10, members: 1, diagnoses: 100 },
  team: { name: "Team", price: 59, events: 1_000_000, retentionDays: 90, projects: 50, members: 10, diagnoses: 300 },
};
export const PLAN_IDS = Object.keys(PLANS) as PlanId[];
