import { describe, expect, it } from "vitest";
import { readSubscriptions, type SubscriptionLike } from "../src/core/subscription.ts";

const sub = (plan: string, status = "active", more: Partial<SubscriptionLike> = {}): SubscriptionLike => ({
  id: "sub_1", status, cancel_at: null, cancel_at_period_end: false,
  items: { data: [{ current_period_end: 2000, price: { metadata: { plan } } }] }, ...more,
});

describe("reading subscriptions", () => {
  it("gives the plan while it is paid, and while Stripe retries a card", () => {
    expect(readSubscriptions([sub("pro")])).toEqual({ plan: "pro", status: "active", endsAt: null });
    expect(readSubscriptions([sub("team", "past_due")])).toEqual({ plan: "team", status: "past_due", endsAt: null });
  });
  it.each(["canceled", "unpaid", "paused", "incomplete", "incomplete_expired"])("falls back to Free when %s", (status) => {
    expect(readSubscriptions([sub("team", status)]).plan).toBe("free");
  });
  it("ignores products that aren't ours", () => {
    expect(readSubscriptions([sub("something-else")]).plan).toBe("free");
    expect(readSubscriptions([]).plan).toBe("free");
  });
  it("keeps the best plan when there are two", () => {
    expect(readSubscriptions([sub("pro"), sub("team")]).plan).toBe("team");
  });
  it("tells when a cancelled plan ends, in milliseconds", () => {
    expect(readSubscriptions([sub("pro", "active", { cancel_at: 1500 })]).endsAt).toBe(1_500_000);
    expect(readSubscriptions([sub("pro", "active", { cancel_at_period_end: true })]).endsAt).toBe(2_000_000);
  });
});
