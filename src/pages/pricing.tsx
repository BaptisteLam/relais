import { Button } from "@/components/ui/button.tsx";
import { PlanCells } from "@/components/plan-cells.tsx";
import { TEST_NOTICE } from "@/components/plan-facts.ts";
import { PLAN_IDS, PLANS, type Plan, type PlanId } from "@/core/plans.ts";
import { model } from "@/lib/reports.ts";
import { Link } from "@/lib/router.tsx";

const PITCH: Record<PlanId, string> = {
  free: "For a side project, or to see if Relais suits you.",
  pro: "For an app with customers who notice a missing order.",
  team: "For several people looking after the same deliveries.",
};
const ROWS: [string, (p: Plan) => string][] = [
  ["Events a month", (p) => p.events.toLocaleString("en")],
  ["History", (p) => `${p.retentionDays} days`],
  ["Projects", (p) => String(p.projects)],
  ["People", (p) => (p.members === 1 ? "1" : `Up to ${p.members}`)],
  ["Retries over about 24 hours", () => "Included"],
  ["Signed deliveries", () => "Included"],
  ["Webhooks from Stripe, GitHub, Shopify", () => "Included"],
  ["Slack and Discord alerts", () => "Included"],
  ["Diagnosis by simple rules", () => "Included"],
  ["MCP server for your AI agent", () => "Included"],
  // Sold as available only once its accuracy is published.
  [model ? "AI diagnoses a month" : "AI diagnoses a month (once its accuracy is measured)", (p) => String(p.diagnoses)],
];
const QUESTIONS = [
  ["What counts as an event?", "Each event your app sends counts once. Retries, replays and repeated idempotency keys are free."],
  ["What happens at the limit?", "New events get a clear 429 error until the 1st of the next month, or until you change plan. Events already accepted are still delivered. There is never an overage bill."],
  ["Can I cancel?", "Yes, from the billing page, in two clicks. You keep your plan until the end of the month you paid for, then go back to Free."],
  ["Does an AI read my events?", "Never their body. A diagnosis reads the delivery tries: event type, size, timing, status and the start of your endpoint's reply."],
  ["What happens to my projects if I go back to Free?", "They keep working. You can't create new ones above the limit, history shortens to 3 days, and people you invited lose access."],
] as const;

export function Pricing() {
  return (
    <div className="shell py-16 sm:py-24">
      <h1 className="max-w-4xl text-[clamp(2.5rem,6vw,4.5rem)]">Pay for events, <span className="text-faint">never for retries.</span></h1>
      <p className="mt-6 max-w-2xl text-lg text-soft">Every plan stores first, signs every delivery and retries for about a day. You pay for volume, history and people.</p>

      <div className="mt-14 grid gap-px border border-line bg-line lg:grid-cols-3">
        {PLAN_IDS.map((id) => (
          <section key={id} aria-labelledby={`plan-${id}`} className="flex flex-col bg-ground p-6 sm:p-8">
            <h2 id={`plan-${id}`} className="text-2xl">{PLANS[id].name}</h2>
            <p className="mt-4 flex items-baseline gap-2"><span className="text-5xl tracking-tighter tabular-nums">€{PLANS[id].price}</span><span className="text-soft">a month</span></p>
            <p className="mt-4 min-h-12 text-soft">{PITCH[id]}</p>
            <div className="mt-6"><PlanCells plan={id} /></div>
            <p className="mt-3 text-sm text-soft">{PLANS[id].events.toLocaleString("en")} events a month</p>
            <Button className="mt-8" variant={id === "pro" ? "default" : "outline"} asChild>
              <Link href={id === "free" ? "/app" : "/app/billing"}>{id === "free" ? "Start free" : `Choose ${PLANS[id].name}`}</Link>
            </Button>
          </section>
        ))}
      </div>
      <p className="mt-4 text-sm text-faint">One cell is 10,000 events. {TEST_NOTICE}</p>

      <section className="mt-24">
        <h2 className="text-3xl">What each plan includes</h2>
        <div className="mt-8 overflow-x-auto" tabIndex={0} role="region" aria-label="Plan comparison, scrollable">
          <table className="w-full min-w-[34rem] text-left">
            <thead><tr className="border-b border-line-strong"><th className="py-3 font-normal"><span className="sr-only">Feature</span></th>
              {PLAN_IDS.map((id) => <th key={id} scope="col" className="w-1/5 py-3 pl-4 font-medium">{PLANS[id].name}</th>)}</tr></thead>
            <tbody>
              {ROWS.map(([name, value]) => (
                <tr key={name} className="border-b border-line"><th scope="row" className="py-3.5 font-normal text-soft">{name}</th>
                  {PLAN_IDS.map((id) => <td key={id} className="py-3.5 pl-4 tabular-nums">{value(PLANS[id])}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mt-24 grid gap-x-16 gap-y-10 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <h2 className="text-3xl">Before you choose</h2>
        <dl className="grid max-w-2xl gap-8">
          {QUESTIONS.map(([q, a]) => <div key={q}><dt className="font-medium">{q}</dt><dd className="mt-2 text-soft">{a}</dd></div>)}
        </dl>
      </section>
    </div>
  );
}
