import { useEffect, useState } from "react";
import { facts, TEST_NOTICE } from "@/components/plan-facts.ts";
import { Button } from "@/components/ui/button.tsx";
import { PLAN_IDS, PLANS, type PlanId } from "@/core/plans.ts";
import type { Invoice, Me } from "@/lib/platform-types.ts";
import { request, useAction, useApi } from "@/lib/platform.ts";
import { navigate } from "@/lib/router.tsx";
import { UsageBar } from "./projects.tsx";
import { Section } from "./shared.tsx";

const day = (time: number) => new Date(time).toLocaleDateString("en", { dateStyle: "long" });
const money = (i: Invoice) => new Intl.NumberFormat("en", { style: "currency", currency: i.currency }).format(i.total / 100);
const STATUS: Record<string, string> = { paid: "Paid", open: "To pay", void: "Cancelled", uncollectible: "Unpaid" };

/** After paying, the plan changes when Stripe's signed message arrives, usually within seconds. */
function Waiting({ reload }: { reload: () => void }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const poll = setInterval(reload, 1500);
    const late = setTimeout(() => setSlow(true), 30_000);
    return () => { clearInterval(poll); clearTimeout(late); };
  }, [reload]);
  return <p role="status" className="mt-6 border border-line bg-panel px-4 py-3 text-sm text-soft">
    {slow ? "Stripe hasn't confirmed a payment yet. If you paid, your plan will change by itself. You can leave this page." : "Waiting for Stripe to confirm your payment…"}</p>;
}

export function Billing({ me, reload }: { me: Me; reload: () => void }) {
  const { data: invoices, error: invoicesError } = useApi<Invoice[]>("/billing/invoices");
  const { busy, error, run } = useAction();
  const [returned, setReturned] = useState(() => new URLSearchParams(window.location.search).has("paid"));
  const paid = me.planId !== "free";
  useEffect(() => { if (returned && paid) { setReturned(false); navigate("/app/billing"); } }, [returned, paid]);
  // On success the browser leaves for Stripe, so the buttons stay disabled until then.
  const leave = (path: string, body?: unknown) => run(async () => {
    window.location.assign((await request<{ url: string }>("POST", path, body)).url);
    await new Promise((resolve) => setTimeout(resolve, 5000));
  });
  const label = (id: PlanId) => (id === "free" ? "Cancel my plan" : PLANS[id].price > me.plan.price ? `Upgrade to ${PLANS[id].name}` : `Switch to ${PLANS[id].name}`);

  return (
    <div className="shell py-12">
      <h1 className="text-4xl">Billing</h1>
      <p className="mt-3 text-soft">{me.billing.ready ? TEST_NOTICE : "Payments aren't set up on this server yet. Every account is on the Free plan."}</p>
      {returned && !paid && <Waiting reload={reload} />}
      {me.planStatus === "past_due" && <p role="alert" className="mt-6 border border-wait/40 px-4 py-3 text-sm text-wait">Your last payment failed. Update your card to keep the {me.plan.name} plan.</p>}
      {me.planEndsAt && <p className="mt-6 border border-line bg-panel px-4 py-3 text-sm text-soft">Your {me.plan.name} plan is cancelled and runs until {day(me.planEndsAt)}. You can resume it before then.</p>}

      <div className="mt-10">
        <Section title="Your plan" description="A new plan's limits apply as soon as Stripe confirms the payment.">
          <ul className="grid gap-px border border-line bg-line md:grid-cols-3">
            {PLAN_IDS.map((id) => {
              const current = id === me.planId;
              return (
                <li key={id} className={`flex flex-col p-5 ${current ? "bg-panel" : "bg-ground"}`}>
                  <h3 className="flex items-center justify-between gap-2">{PLANS[id].name}{current && <span className="text-sm font-normal text-ok">Current</span>}</h3>
                  <p className="mt-2"><span className="text-3xl tracking-tight tabular-nums">€{PLANS[id].price}</span> <span className="text-sm text-soft">a month</span></p>
                  <ul className="mt-4 mb-6 grid gap-1 text-sm text-soft">{facts(PLANS[id]).map((f) => <li key={f}>{f}</li>)}</ul>
                  {!current && !(id === "free" && me.planEndsAt) && (
                    <Button className="mt-auto" size="sm" variant={id === "free" ? "ghost" : PLANS[id].price > me.plan.price ? "default" : "outline"}
                      disabled={busy || !me.billing.ready} onClick={() => leave("/billing/plan", { plan: id })}>{label(id)}</Button>
                  )}
                </li>
              );
            })}
          </ul>
          {error && <p role="alert" className="mt-4 text-sm text-bad">{error}</p>}
          {me.billing.customer && paid && <Button className="mt-5" variant="outline" disabled={busy} onClick={() => leave("/billing/portal")}>Update card or billing details</Button>}
        </Section>
        <Section title="Usage" description="Starts again on the 1st of each month, UTC."><UsageBar me={me} /></Section>
        <Section title="Invoices" description="Issued and kept by Stripe.">
          {invoicesError ? <p className="text-soft">{me.billing.ready ? "Your invoices can't be loaded right now. Reload the page to try again." : "No invoices."}</p>
            : !invoices ? <div role="status" aria-label="Loading invoices" className="skeleton h-12" />
            : invoices.length === 0 ? <p className="text-soft">No invoices yet.</p> : (
              <ul className="border-t border-line">
                {invoices.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center gap-x-6 gap-y-1 border-b border-line py-3 text-sm">
                    <span className="min-w-0 flex-1">{day(i.createdAt)}</span>
                    <span className="tabular-nums">{money(i)}</span>
                    <span className={i.status === "paid" ? "text-ok" : "text-wait"}>{STATUS[i.status] ?? i.status}</span>
                    <span className="flex gap-4">
                      {i.url && <a href={i.url} target="_blank" rel="noreferrer" aria-label={`View invoice ${i.number ?? ""}`} className="py-1 underline underline-offset-4">View</a>}
                      {i.pdf && <a href={i.pdf} aria-label={`Download invoice ${i.number ?? ""} as PDF`} className="py-1 underline underline-offset-4">PDF</a>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
        </Section>
      </div>
    </div>
  );
}
