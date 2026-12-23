// End-to-end check of plans, invoices, limits and teams against a simulated Stripe.
// Needs `npm run dev -- --port 5199`, with no STRIPE_SECRET_KEY in .dev.vars.
import { FakeStripe } from "./fake-stripe.ts";

const base = process.argv[2] ?? "http://localhost:5199";
const run = Date.now().toString(36);
let failures = 0;
function check(name: string, pass: boolean, detail: unknown = "") {
  if (!pass) failures++;
  console.log(pass ? "PASS" : "FAIL", name, pass ? "" : JSON.stringify(detail));
}
async function signIn(login: string) {
  const response = await fetch(`${base}/api/auth/local?login=${login}`, { redirect: "manual" });
  const cookie = response.headers.get("set-cookie")!.split(";")[0]!;
  return async (method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> => {
    const answer = await fetch(`${base}/api${path}`, { method, headers: { cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: answer.status, body: await answer.json().catch(() => null) };
  };
}
type Api = Awaited<ReturnType<typeof signIn>>;
const me = async (api: Api) => (await api("GET", "/me")).body;
const stripe = new FakeStripe(base);
const lastSession = () => stripe.sessions.at(-1);

async function buy(api: Api, plan: string): Promise<string> {
  await api("POST", "/billing/plan", { plan });
  const session = lastSession();
  await stripe.pay(session.id);
  return session.customer;
}

async function money() {
  const ada = await signIn(`ada-${run}`);
  for (const name of ["One", "Two"]) await ada("POST", "/projects", { name });
  check("free stops at two projects", (await ada("POST", "/projects", { name: "Three" })).status === 409);
  check("refuses an unknown plan", (await ada("POST", "/billing/plan", { plan: "gold" })).status === 400);

  const clicks = await Promise.all([1, 2].map(() => ada("POST", "/billing/plan", { plan: "pro" })));
  check("opens a Stripe checkout", clicks.every((c) => c.status === 200 && c.body.url.includes("/pay/")), clicks);
  check("two parallel clicks share one customer", new Set(stripe.sessions.map((s) => s.customer)).size === 1, stripe.sessions);
  await ada("POST", "/billing/plan", { plan: "pro" });
  check("a new checkout closes the older ones", stripe.sessions.filter((s) => s.status === "open").length === 1, stripe.sessions);
  check("opening a checkout doesn't change the plan", (await me(ada)).planId === "free");

  const session = lastSession();
  const customer = session.customer as string;
  await stripe.pay(session.id);
  check("a payment gives the Pro plan", (await me(ada)).planId === "pro", await me(ada));
  check("and its limits", (await ada("POST", "/projects", { name: "Three" })).status === 201);
  const bills = (await ada("GET", "/billing/invoices")).body;
  check("shows the invoice", bills.length === 1 && bills[0].total === 1900 && bills[0].status === "paid", bills);

  // The subscription really changes in Stripe, but only bad messages say so.
  stripe.subscriptions.find((s) => s.customer === customer).status = "canceled";
  const forged = await Promise.all([
    stripe.send(customer, "customer.subscription.deleted", { signed: false }),
    stripe.send(customer, "customer.subscription.deleted", { secret: "whsec_wrong" }),
    stripe.send(customer, "customer.subscription.deleted", { timestamp: Math.floor(Date.now() / 1000) - 3600 }),
  ]);
  check("refuses unsigned, forged and hour-old webhooks", forged.every((r) => r.status === 400), forged.map((r) => r.status));
  check("and the plan doesn't move", (await me(ada)).planId === "pro");
  stripe.subscriptions.find((s) => s.customer === customer).status = "active";

  const sessions = stripe.sessions.length;
  await ada("POST", "/billing/plan", { plan: "team" });
  check("an upgrade goes through the portal, not a second checkout",
    stripe.sessions.length === sessions && stripe.portals.at(-1)?.["flow_data[type]"] === "subscription_update_confirm" && stripe.portals.at(-1)?.configuration === "bpc_relais", stripe.portals.at(-1));
  check("choosing the current plan again is refused", (await ada("POST", "/billing/plan", { plan: "pro" })).status === 409);
  await ada("POST", "/billing/plan", { plan: "free" });
  check("cancelling goes through the portal", stripe.portals.at(-1)?.["flow_data[type]"] === "subscription_cancel", stripe.portals.at(-1));

  await stripe.change(customer, { cancel_at: Math.floor(Date.now() / 1000) + 1000 });
  const ending = await me(ada);
  check("a cancelled plan lasts until its end", ending.planId === "pro" && ending.planEndsAt > Date.now(), ending);
  await stripe.change(customer, { cancel_at: null, status: "past_due" });
  check("a failed card keeps the plan and says so", (await me(ada)).planId === "pro" && (await me(ada)).planStatus === "past_due");
  await stripe.change(customer, { status: "unpaid" });
  check("an unpaid plan falls back to Free", (await me(ada)).planId === "free");
  check("and keeps its projects", (await ada("GET", "/projects")).body.length === 3);
  await stripe.change(customer, { status: "active" });

  stripe.down = true;
  check("answers clearly when Stripe is down", (await ada("GET", "/billing/invoices")).status === 502);
  check("asks Stripe to resend when it can't read the subscription", (await stripe.send(customer, "customer.subscription.updated")).status >= 500);
  check("refuses to delete an account it can't stop charging", (await ada("DELETE", "/me")).status === 502 && (await me(ada)).planId === "pro");
  stripe.down = false;
  check("then deletes it", (await ada("DELETE", "/me")).status === 200);
  check("with its subscription cancelled", stripe.subscriptions.filter((s) => s.customer === customer).every((s) => s.status === "canceled"));
}

async function team() {
  const [olga, bob, cleo] = await Promise.all(["olga", "bob", "cleo"].map((n) => signIn(`${n}-${run}`))) as [Api, Api, Api];
  check("inviting needs the Team plan", (await olga("POST", "/team/invites")).status === 403);
  const customer = await buy(olga, "team");
  const { id } = (await olga("POST", "/projects", { name: "Shared" })).body;
  const { token } = (await olga("POST", "/team/invites")).body;
  check("shows who invites", (await bob("POST", "/invites/preview", { token })).body.owner === `olga-${run}`);
  check("an invite needs an account", (await fetch(`${base}/api/invites/accept`, { method: "POST", body: JSON.stringify({ token }) })).status === 401);
  const race = await Promise.all([bob, cleo].map((api) => api("POST", "/invites/accept", { token })));
  check("two people using one link: one gets in", race.map((r) => r.status).sort().join() === "200,409", race);
  const [member, outsider] = race[0]!.status === 200 ? [bob, cleo] : [cleo, bob];

  check("a member sees the project and its owner", (await member("GET", "/projects")).body[0]?.owner === `olga-${run}`);
  const { secret } = (await member("POST", `/projects/${id}/keys`, { name: "Server" })).body;
  check("a member can create a key", /^rl_/.test(secret));
  const sent = await fetch(`${base}/api/v1/events`, { method: "POST", headers: { authorization: `Bearer ${secret}` }, body: JSON.stringify({ type: "a.b", data: {} }) });
  check("its events count on the owner's plan", sent.status === 202 && (await me(olga)).used === 1 && (await me(member)).used === 0);
  check("a member can't delete the project", (await member("DELETE", `/projects/${id}`)).status === 403);
  check("an outsider sees nothing", (await outsider("GET", `/projects/${id}`)).status === 404);

  const agent = (await member("POST", "/tokens", { name: "Agent" })).body.secret;
  const asAgent = async () => (await fetch(`${base}/mcp`, {
    method: "POST", headers: { authorization: `Bearer ${agent}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_project", arguments: { project: id } } }),
  })).text();
  check("a member's agent sees the shared project", (await asAgent()).includes("Shared"));

  const roster = (await olga("GET", "/team")).body;
  const memberId = roster.members[0].id;
  check("nobody else can remove a member", (await outsider("DELETE", `/team/members/${memberId}`)).status === 404 && (await olga("GET", "/team")).body.members.length === 1);
  await stripe.change(customer, { plan: "pro" });
  check("without the Team plan, members lose access", (await member("GET", `/projects/${id}`)).status === 404 && (await member("GET", "/projects")).body.length === 0);
  await stripe.change(customer, { plan: "team" });
  check("and get it back with it", (await member("GET", `/projects/${id}`)).status === 200);
  await olga("DELETE", `/team/members/${memberId}`);
  check("a removed member loses access", (await member("GET", `/projects/${id}`)).status === 404);
  check("and so does their agent", (await asAgent()).includes("No such project"));
  await Promise.all([olga, bob, cleo].map((api) => api("DELETE", "/me")));
}

try {
  const go = await fetch(`${base}/api/auth/local?login=x-${run}&next=https://evil.example`, { redirect: "manual" });
  check("a sign-in link can't lead to another site", go.headers.get("location") === "/app", go.headers.get("location"));
  await money();
  await team();
} finally {
  stripe.close();
}
console.log(failures ? `${failures} failed` : "All passed");
process.exit(failures ? 1 : 0);
