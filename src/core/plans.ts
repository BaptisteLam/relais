export type PlanId = "free" | "pro" | "team";

export interface Plan {
  name: string;
  /** Accepted events per calendar month (UTC), all projects together. Retries are not counted. */
  events: number;
  retentionDays: number;
  projects: number;
}

export const PLANS: Record<PlanId, Plan> = {
  free: { name: "Free", events: 10_000, retentionDays: 3, projects: 2 },
  pro: { name: "Pro", events: 100_000, retentionDays: 30, projects: 10 },
  team: { name: "Team", events: 1_000_000, retentionDays: 90, projects: 50 },
};
