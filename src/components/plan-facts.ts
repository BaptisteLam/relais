import type { Plan } from "@/core/plans.ts";

export const TEST_NOTICE = "Test mode: no real money moves. Pay with card 4242 4242 4242 4242, any future date and any code.";

export const facts = (p: Plan) => [
  `${p.events.toLocaleString("en")} events a month`,
  `${p.retentionDays} days of history`,
  `${p.projects} projects`,
  p.members === 1 ? "1 person" : `Up to ${p.members} people`,
];
