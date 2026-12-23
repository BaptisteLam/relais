import { PLANS, type PlanId } from "./plans.ts";

/** The part of a Stripe subscription that decides what an account can do. */
export interface SubscriptionLike {
  id: string;
  status: string;
  cancel_at: number | null;
  cancel_at_period_end: boolean;
  items: { data: { current_period_end: number; price: { metadata: Record<string, string> } }[] };
}
export interface PlanState { plan: PlanId; status: "active" | "past_due" | null; endsAt: number | null }

const GIVES_ACCESS = ["active", "trialing", "past_due"];
const OVER = ["canceled", "incomplete", "incomplete_expired"];

export const isOver = (s: SubscriptionLike) => OVER.includes(s.status);

export function planOf(s: SubscriptionLike): PlanId {
  const plan = s.items.data[0]?.price.metadata.plan;
  return plan === "pro" || plan === "team" ? plan : "free";
}

/** The best plan among the subscriptions that give access. Stripe counts in seconds, we count in milliseconds. */
export function readSubscriptions(all: SubscriptionLike[]): PlanState {
  const best = all.filter((s) => GIVES_ACCESS.includes(s.status) && planOf(s) !== "free")
    .sort((a, b) => PLANS[planOf(b)].price - PLANS[planOf(a)].price)[0];
  if (!best) return { plan: "free", status: null, endsAt: null };
  const end = best.cancel_at ?? (best.cancel_at_period_end ? best.items.data[0]!.current_period_end : null);
  return { plan: planOf(best), status: best.status === "past_due" ? "past_due" : "active", endsAt: end && end * 1000 };
}
