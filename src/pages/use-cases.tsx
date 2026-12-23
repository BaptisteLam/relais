import { Heading } from "@/components/doc.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Link } from "@/lib/router.tsx";

const CASES = [
  {
    title: "Orders that must reach the warehouse", type: "order.paid",
    before: "The warehouse's server is down when the order is paid. Nobody notices until the customer writes.",
    after: "The order is stored, then tried again for about a day. It leaves by itself when the server is back.",
    how: "Send an idempotency key such as the order number, so a double click can't ship twice.",
  },
  {
    title: "Webhooks from Stripe, GitHub or Shopify", type: "invoice.paid",
    before: "Your app is being deployed at the moment the payment arrives. You depend on the sender's own retries, and see little of them.",
    after: "Relais answers at once, stores the webhook and delivers it when your app is ready. A copy sent twice is stored once.",
    how: "Paste a Relais address in the other service. No code to write on that side.",
  },
  {
    title: "Results from long AI jobs", type: "report.ready",
    before: "The model takes ten minutes. The connection closed long ago, and the result has nowhere to go.",
    after: "The worker sends one event when it's done. The app receives the result, even if it was restarted meanwhile.",
    how: "Put a link to the result in the event if it can be larger than 256 KB.",
  },
  {
    title: "A partner who only takes five requests a second", type: "stock.updated",
    before: "A night import sends 8,000 updates in a minute. Most are refused.",
    after: "Relais sends at the speed you set. The others queue instead of failing.",
    how: "The diagnosis recognises refusals caused by speed and suggests the limit. You apply it in one click.",
  },
  {
    title: "Planned maintenance", type: "deliveries paused",
    before: "You stop a server for an hour and hope nothing important was sent.",
    after: "Relais tries one event a minute and resumes by itself when one gets through. The others keep all their retries.",
    how: "Suggested when a diagnosis finds an outage, or by your AI agent.",
  },
  {
    title: "The person on call at 3 a.m.", type: "alert",
    before: "Error 401 everywhere. Is it the secret, the clock, or a deployment?",
    after: "Slack or Discord says deliveries are failing. The diagnosis names the likely cause and the tries that show it.",
    how: "You get one message when it starts and one when it ends, not one per failure.",
  },
];
const NOT = [
  ["Sending webhooks to thousands of your own customers", "A Relais project delivers to one endpoint, and there is no page where your customers manage theirs. Svix, Hook0 and Convoy are made for that.", "/compare"],
  ["Medical, banking or other regulated data", "Relais has no SOC 2 report, no HIPAA agreement and no service-level guarantee.", "/security"],
  ["Large files, or messages in a strict order", "An event is 256 KB at most, and a retried event arrives after newer ones.", "/docs#delivery"],
] as const;

export function UseCases() {
  return (
    <div className="shell py-16 sm:py-24">
      <Heading lead="If an app sends a message and someone is waiting on the other side, it belongs here. These are the situations Relais was built around.">What people lose when a webhook fails.</Heading>
      <div className="mt-20">
        {CASES.map((c) => (
          <section key={c.title} className="grid gap-x-16 gap-y-8 border-t border-line py-14 lg:grid-cols-[22rem_minmax(0,1fr)]">
            <div><h2 className="text-3xl">{c.title}</h2><code className="mt-4 block font-mono text-sm text-faint">{c.type}</code></div>
            <div className="grid gap-x-10 gap-y-6 sm:grid-cols-2">
              <div><span aria-hidden="true" className="mb-4 block h-[3px] rounded-sm bg-raised" /><h3 className="text-sm text-faint">Without it</h3><p className="mt-1.5 text-soft">{c.before}</p></div>
              <div><span aria-hidden="true" className="tube mb-4 block" /><h3 className="text-sm text-ok">With Relais</h3><p className="mt-1.5">{c.after}</p></div>
              <p className="text-sm text-faint sm:col-span-2">{c.how}</p>
            </div>
          </section>
        ))}
      </div>
      <section className="mt-12 border border-line-strong p-6 sm:p-10">
        <h2 className="text-3xl">When to use something else</h2>
        <ul className="mt-8 grid gap-8 md:grid-cols-3">
          {NOT.map(([title, text, href]) => <li key={title}><h3>{title}</h3><p className="mt-2 text-soft">{text}</p><p className="mt-3 text-sm"><a href={href} className="link">{href === "/compare" ? "Compare them" : href === "/security" ? "What's missing" : "Delivery rules"}</a></p></li>)}
        </ul>
      </section>
      <div className="mt-16 flex flex-wrap gap-3"><Button asChild size="lg"><Link href="/app">Start free</Link></Button><Button asChild size="lg" variant="outline"><Link href="/console">Try the demo first</Link></Button></div>
    </div>
  );
}
