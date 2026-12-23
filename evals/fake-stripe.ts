// A stand-in for the few Stripe calls Relais makes, so billing can be checked without an account or a network.
// It proves Relais's own logic, not that Stripe accepts the same requests: only a real test-mode payment does.
import { createServer, type Server } from "node:http";
import Stripe from "stripe";
import { APP, LOCAL_STRIPE, priceKey } from "../src/core/stripe-names.ts";

const price = (plan: string) => ({ id: `price_${plan}`, object: "price", lookup_key: priceKey(plan as "pro"), metadata: { app: APP, plan } });
const list = (data: unknown[]) => ({ object: "list", data, has_more: false });
const day = 24 * 60 * 60;

export class FakeStripe {
  customers = new Map<string, Record<string, string>>();
  subscriptions: any[] = [];
  sessions: any[] = [];
  portals: Record<string, string>[] = [];
  down = false;
  private byKey = new Map<string, unknown>();
  private n = 0;
  private server: Server;
  private readonly site: string;

  constructor(site: string) {
    this.site = site;
    this.server = createServer(async (request, response) => {
      let raw = "";
      for await (const chunk of request) raw += chunk;
      const url = new URL(request.url!, `http://localhost:${LOCAL_STRIPE.port}`);
      if (url.pathname.startsWith("/pay/")) {
        const session = await this.pay(url.pathname.slice(5));
        return response.writeHead(302, { location: session.success_url }).end();
      }
      const answer = this.down ? null : this.answer(request.method!, url, new URLSearchParams(raw), request.headers["idempotency-key"] as string | undefined);
      response.writeHead(this.down ? 500 : answer ? 200 : 404, { "content-type": "application/json" });
      response.end(JSON.stringify(answer ?? { error: { type: "api_error", message: "fake failure" } }));
    }).listen(LOCAL_STRIPE.port);
  }

  close() { this.server.close(); this.server.closeAllConnections(); }

  private answer(method: string, url: URL, body: URLSearchParams, key?: string): unknown {
    const path = url.pathname.replace("/v1/", "");
    const customer = url.searchParams.get("customer");
    const id = path.split("/").at(-1)!;
    if (method === "POST" && path === "customers") {
      if (key && this.byKey.has(key)) return this.byKey.get(key);
      const created = { id: `cus_${Date.now().toString(36)}${++this.n}`, object: "customer" };
      this.customers.set(created.id, Object.fromEntries(body));
      if (key) this.byKey.set(key, created);
      return created;
    }
    if (method === "GET" && path === "prices") return list([price(url.searchParams.get("lookup_keys[0]")!.split("_")[1]!)]);
    if (method === "GET" && path === "subscriptions") return list(this.subscriptions.filter((s) => s.customer === customer && s.status !== "canceled"));
    if (method === "DELETE" && path.startsWith("subscriptions/")) return Object.assign(this.subscriptions.find((s) => s.id === id), { status: "canceled" });
    if (method === "GET" && path === "checkout/sessions") return list(this.sessions.filter((s) => s.customer === customer && s.status === "open"));
    if (method === "POST" && path === "checkout/sessions") {
      const session = { id: `cs_${++this.n}`, object: "checkout.session", status: "open", customer: body.get("customer")!, price: body.get("line_items[0][price]")!, success_url: body.get("success_url")!, url: "" };
      session.url = `http://localhost:${LOCAL_STRIPE.port}/pay/${session.id}`;
      this.sessions.push(session);
      return session;
    }
    if (method === "POST" && path.endsWith("/expire")) return Object.assign(this.sessions.find((s) => s.id === path.split("/")[2]), { status: "expired" });
    if (method === "GET" && path === "billing_portal/configurations") return list([{ id: "bpc_other", metadata: {} }, { id: "bpc_relais", metadata: { app: APP } }]);
    if (method === "POST" && path === "billing_portal/sessions") {
      this.portals.push(Object.fromEntries(body));
      return { id: "bps_1", object: "billing_portal.session", url: body.get("return_url") };
    }
    if (method === "GET" && path === "invoices") {
      return list(this.subscriptions.filter((s) => s.customer === customer).map((s, i) => ({
        id: `in_${s.id}`, number: `TEST-000${i + 1}`, created: s.created, total: s.items.data[0].price.id === "price_team" ? 5900 : 1900,
        currency: "eur", status: "paid", hosted_invoice_url: "https://invoice.stripe.com/i/test", invoice_pdf: "https://pay.stripe.com/invoice/test/pdf",
      })));
    }
    return null;
  }

  /** What Stripe does when someone pays: the subscription starts, then the signed event leaves. */
  async pay(sessionId: string) {
    const session = this.sessions.find((s) => s.id === sessionId);
    if (session.status !== "open") throw new Error("this checkout is closed");
    session.status = "complete";
    const now = Math.floor(Date.now() / 1000);
    this.subscriptions.push({
      id: `sub_${++this.n}`, object: "subscription", customer: session.customer, status: "active", created: now, cancel_at: null, cancel_at_period_end: false,
      items: { data: [{ id: `si_${this.n}`, current_period_end: now + 30 * day, price: price(session.price.split("_")[1]) }] },
    });
    await this.send(session.customer, "checkout.session.completed");
    return session;
  }

  async change(customer: string, change: { plan?: string; [key: string]: unknown }) {
    const subscription = this.subscriptions.findLast((s) => s.customer === customer);
    const { plan, ...fields } = change;
    if (plan) subscription.items.data[0].price = price(plan);
    Object.assign(subscription, fields);
    return this.send(customer, "customer.subscription.updated");
  }

  async send(customer: string, type: string, options: { secret?: string; timestamp?: number; signed?: boolean } = {}) {
    const payload = JSON.stringify({ id: `evt_${++this.n}`, object: "event", type, data: { object: { customer } } });
    const signature = await new Stripe(LOCAL_STRIPE.key).webhooks.generateTestHeaderStringAsync({
      payload, secret: options.secret ?? LOCAL_STRIPE.webhookSecret, timestamp: options.timestamp,
    } as Stripe.WebhookTestHeaderOptions);
    return fetch(`${this.site}/api/stripe/webhook`, { method: "POST", body: payload, headers: options.signed === false ? {} : { "stripe-signature": signature } });
  }
}

if (process.argv[1] === import.meta.filename) {
  new FakeStripe(process.argv[2] ?? "http://localhost:5199");
  console.log(`Simulated Stripe on http://localhost:${LOCAL_STRIPE.port}`);
}
