// Creates what Relais needs in a Stripe test account: two products, their prices, the customer portal and the webhook.
// Safe to run again: it finds what already exists. Usage: npm run stripe:setup [-- https://your-site]
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import Stripe from "stripe";
import { PLANS } from "../src/core/plans.ts";
import { APP, isTestKey, priceKey } from "../src/core/stripe-names.ts";

const FILE = new URL("../.dev.vars", import.meta.url);
const site = new URL(process.argv[2] ?? "https://relais.baptiste-trinitystudio.workers.dev").origin;
const vars = readFileSync(FILE, "utf8");
const read = (name: string) => new RegExp(`^${name}=["']?([^"'\\s]+)`, "m").exec(vars)?.[1];

const key = read("STRIPE_SECRET_KEY");
if (!isTestKey(key)) {
  console.error("Put a Stripe test key (sk_test_…) after STRIPE_SECRET_KEY= in .dev.vars. Live keys are refused.");
  process.exit(1);
}
const stripe = new Stripe(key);

async function ensurePrice(plan: "pro" | "team") {
  const { name, price: euros, events, retentionDays } = PLANS[plan];
  const found = (await stripe.prices.list({ lookup_keys: [priceKey(plan)], active: true, limit: 1 })).data[0];
  if (found) {
    if (found.unit_amount !== euros * 100 || found.currency !== "eur") throw new Error(`${priceKey(plan)} exists with another amount. Fix it in Stripe first.`);
    return found;
  }
  console.log(`creating ${name}, ${euros} € a month`);
  return stripe.prices.create({
    lookup_key: priceKey(plan), currency: "eur", unit_amount: euros * 100, recurring: { interval: "month" }, metadata: { app: APP, plan },
    product_data: { name: `Relais ${name}`, metadata: { app: APP, plan, events: String(events), history_days: String(retentionDays) } },
  });
}

const prices = [await ensurePrice("pro"), await ensurePrice("team")];
const portal: Stripe.BillingPortal.ConfigurationCreateParams = {
  metadata: { app: APP },
  default_return_url: `${site}/app/billing`,
  features: {
    invoice_history: { enabled: true },
    payment_method_update: { enabled: true },
    customer_update: { enabled: true, allowed_updates: ["name", "email", "address", "tax_id"] },
    subscription_cancel: { enabled: true, mode: "at_period_end" },
    subscription_update: {
      enabled: true, default_allowed_updates: ["price"], proration_behavior: "always_invoice",
      products: prices.map((p) => ({ product: typeof p.product === "string" ? p.product : p.product.id, prices: [p.id] })),
    },
  },
};
const configured = (await stripe.billingPortal.configurations.list({ active: true, limit: 100 })).data.find((c) => c.metadata?.app === APP);
if (configured) await stripe.billingPortal.configurations.update(configured.id, portal);
else await stripe.billingPortal.configurations.create(portal);
console.log("customer portal ready");

const url = `${site}/api/stripe/webhook`;
const hook = (await stripe.webhookEndpoints.list({ limit: 100 })).data.find((w) => w.url === url);
if (hook && read("STRIPE_WEBHOOK_SECRET")) {
  console.log("webhook ready");
} else if (hook) {
  console.error(`Stripe already sends to ${url}, but its secret isn't in .dev.vars. Copy it from the Stripe dashboard after STRIPE_WEBHOOK_SECRET=.`);
  process.exit(1);
} else {
  const { secret } = await stripe.webhookEndpoints.create({
    url, description: "Relais: plan changes", metadata: { app: APP },
    enabled_events: ["checkout.session.completed", "customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted", "customer.subscription.paused", "customer.subscription.resumed"],
  });
  const line = `STRIPE_WEBHOOK_SECRET=${secret}`;
  writeFileSync(FILE, /^STRIPE_WEBHOOK_SECRET=.*$/m.test(vars) ? vars.replace(/^STRIPE_WEBHOOK_SECRET=.*$/m, () => line) : `${vars.trimEnd()}\n${line}\n`);
  chmodSync(FILE, 0o600);
  console.log("webhook created, secret saved in .dev.vars");
}
