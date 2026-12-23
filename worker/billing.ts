import { exports } from "cloudflare:workers";
import Stripe from "stripe";
import { z } from "zod";
import { PLANS } from "../src/core/plans.ts";
import { APP, isTestKey, LOCAL_STRIPE, priceKey } from "../src/core/stripe-names.ts";
import { isOver, planOf, readSubscriptions } from "../src/core/subscription.ts";
import type { Invoice } from "../src/lib/platform-types.ts";
import * as db from "./db.ts";
import { fail, notFound, readBody, readCapped } from "./http.ts";

const PlanBody = z.object({ plan: z.enum(["free", "pro", "team"]) });

/** Local mode without a key talks to the simulated Stripe of `npm run smoke:billing`. */
const simulated = (env: Env) => env.LOCAL_MODE === "1" && !env.STRIPE_SECRET_KEY;

function connect(env: Env): Stripe | null {
  const httpClient = Stripe.createFetchHttpClient();
  if (simulated(env)) {
    return new Stripe(LOCAL_STRIPE.key, { httpClient, host: "localhost", port: LOCAL_STRIPE.port, protocol: "http", maxNetworkRetries: 0, timeout: 5000 });
  }
  return isTestKey(env.STRIPE_SECRET_KEY) ? new Stripe(env.STRIPE_SECRET_KEY, { httpClient, maxNetworkRetries: 1, timeout: 15_000 }) : null;
}

export const billingReady = (env: Env) => simulated(env) || isTestKey(env.STRIPE_SECRET_KEY);

const subscriptions = async (stripe: Stripe, customer: string) => (await stripe.subscriptions.list({ customer, limit: 100 })).data;

async function closeCheckouts(stripe: Stripe, customer: string): Promise<void> {
  const open = await stripe.checkout.sessions.list({ customer, status: "open", limit: 100 });
  await Promise.all(open.data.map((s) => stripe.checkout.sessions.expire(s.id)));
}

async function ensureCustomer(env: Env, stripe: Stripe, user: db.User): Promise<string> {
  if (user.customerId) return user.customerId;
  // The idempotency key makes two parallel clicks share one customer.
  const customer = await stripe.customers.create(
    { email: user.email ?? undefined, name: user.name ?? user.login, metadata: { app: APP, user_id: user.id } },
    { idempotencyKey: `${APP}-customer-${user.id}` },
  );
  await db.setCustomer(env.DB, user.id, customer.id);
  return customer.id;
}

async function priceId(stripe: Stripe, plan: "pro" | "team"): Promise<string> {
  const { data } = await stripe.prices.list({ lookup_keys: [priceKey(plan)], active: true, limit: 1 });
  if (!data[0]) throw new Error(`Stripe has no price ${priceKey(plan)}. Run npm run stripe:setup.`);
  return data[0].id;
}

async function openPortal(stripe: Stripe, customer: string, back: string, flow?: Stripe.BillingPortal.SessionCreateParams.FlowData): Promise<string> {
  const { data } = await stripe.billingPortal.configurations.list({ active: true, limit: 100 });
  const ours = data.find((c) => c.metadata?.app === APP);
  if (!ours) throw new Error("Stripe has no Relais portal. Run npm run stripe:setup.");
  return (await stripe.billingPortal.sessions.create({ customer, configuration: ours.id, return_url: back, flow_data: flow })).url;
}

/** Where to send the person to get the plan they chose. Nothing changes here: only a signed webhook changes a plan. */
async function choosePlan(env: Env, stripe: Stripe, user: db.User, plan: db.User["plan"], origin: string): Promise<Response> {
  const back = `${origin}/app/billing`;
  const current = user.customerId ? (await subscriptions(stripe, user.customerId)).filter((s) => !isOver(s)) : [];
  if (current.length > 0) {
    const customer = user.customerId!;
    const [subscription] = current;
    const state = readSubscriptions(current);
    // Several subscriptions, an unpaid one or one about to end: the portal's home page shows all the choices.
    if (current.length > 1 || state.status !== "active" || state.endsAt !== null) return Response.json({ url: await openPortal(stripe, customer, back) });
    if (planOf(subscription!) === plan) return fail(409, `You already have the ${PLANS[plan].name} plan.`);
    if (plan === "free") {
      return Response.json({ url: await openPortal(stripe, customer, back, { type: "subscription_cancel", subscription_cancel: { subscription: subscription!.id } }) });
    }
    const items = [{ id: subscription!.items.data[0]!.id, price: await priceId(stripe, plan), quantity: 1 }];
    return Response.json({
      url: await openPortal(stripe, customer, back, { type: "subscription_update_confirm", subscription_update_confirm: { subscription: subscription!.id, items } }),
    });
  }
  if (plan === "free") return fail(409, "You already have the Free plan.");
  const customer = await ensureCustomer(env, stripe, user);
  // An older tab must not be able to pay for a second subscription.
  await closeCheckouts(stripe, customer);
  const session = await stripe.checkout.sessions.create({
    mode: "subscription", customer, line_items: [{ price: await priceId(stripe, plan), quantity: 1 }],
    success_url: `${back}?paid=1`, cancel_url: back,
  });
  return Response.json({ url: session.url });
}

async function invoices(stripe: Stripe, customer: string): Promise<Invoice[]> {
  const { data } = await stripe.invoices.list({ customer, limit: 24 });
  return data.filter((i) => i.status !== "draft").map((i) => ({
    id: i.id!, number: i.number, createdAt: i.created * 1000, total: i.total, currency: i.currency,
    status: i.status ?? "open", url: i.hosted_invoice_url ?? null, pdf: i.invoice_pdf ?? null,
  }));
}

export async function handleBilling(request: Request, env: Env, url: URL, user: db.User, action: string | undefined): Promise<Response> {
  const route = `${request.method} ${action ?? ""}`;
  if (!["GET invoices", "POST plan", "POST portal"].includes(route)) return notFound();
  const stripe = connect(env);
  if (!stripe) return fail(503, "Payments aren't set up on this server yet.");
  if (!(await env.CREATE_LIMIT.limit({ key: `billing:${request.method}:${user.id}` })).success) return fail(429, "Too many tries. Wait a minute and try again.");
  try {
    if (route === "GET invoices") return Response.json(user.customerId ? await invoices(stripe, user.customerId) : []);
    if (route === "POST portal") {
      return user.customerId ? Response.json({ url: await openPortal(stripe, user.customerId, `${url.origin}/app/billing`) }) : fail(409, "There is nothing to manage yet.");
    }
    const body = await readBody(request, PlanBody);
    return body ? await choosePlan(env, stripe, user, body.plan, url.origin) : fail(400, "Unknown plan.");
  } catch (error) {
    console.error("stripe failed", error instanceof Error ? error.message : error);
    return fail(502, "Stripe didn't answer. Nothing was charged. Try again in a moment.");
  }
}

/** Stops every charge before an account disappears. Throws when Stripe can't confirm it. Past invoices stay in Stripe. */
export async function stopBilling(env: Env, customer: string): Promise<void> {
  const stripe = connect(env);
  if (!stripe) throw new Error("no Stripe key");
  await closeCheckouts(stripe, customer);
  const live = (await subscriptions(stripe, customer)).filter((s) => !isOver(s));
  await Promise.all(live.map((s) => stripe.subscriptions.cancel(s.id)));
}

/**
 * POST /api/stripe/webhook. Events can arrive late, twice or out of order, so an event only says "look again":
 * the subscription is read back from Stripe, and an older read never overwrites a newer one.
 */
export async function handleStripeWebhook(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") return fail(405, "Use POST.", { allow: "POST" });
  const stripe = connect(env);
  const secret = simulated(env) ? LOCAL_STRIPE.webhookSecret : env.STRIPE_WEBHOOK_SECRET;
  if (!stripe || !secret) return fail(503, "Payments aren't set up on this server yet.");
  const body = await readCapped(request, 1024 * 1024);
  if (body === null) return fail(413, "Too large.");
  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(body, request.headers.get("stripe-signature") ?? "", secret, undefined, Stripe.createSubtleCryptoProvider());
  } catch {
    return fail(400, "Invalid signature.");
  }
  if (event.type === "checkout.session.completed" || event.type.startsWith("customer.subscription.")) {
    const { customer } = event.data.object as { customer: string | { id: string } | null };
    const id = typeof customer === "string" ? customer : customer?.id;
    if (id) await syncPlan(env, stripe, id);
  }
  return Response.json({ received: true });
}

async function syncPlan(env: Env, stripe: Stripe, customer: string): Promise<void> {
  const readAt = Date.now();
  const state = readSubscriptions(await subscriptions(stripe, customer));
  const user = await db.savePlan(env.DB, customer, state, readAt);
  if (!user) return;
  // History follows the plan at once: a longer one must not wait for the next event to stop deletions.
  const projects = (await db.accessibleProjects(env.DB, user.id)).filter((p) => p.ownerId === user.id);
  await Promise.all(projects.map((p) => exports.Project.getByName(p.id).setRetention(PLANS[state.plan].retentionDays)));
}
