import { Button } from "@/components/ui/button.tsx";
import type { Me } from "@/lib/platform-types.ts";
import { request, useAction } from "@/lib/platform.ts";
import { Link } from "@/lib/router.tsx";
import { AgentTokens } from "./agents.tsx";
import { UsageBar } from "./projects.tsx";
import { Avatar, ConfirmDelete, Section } from "./shared.tsx";

export function Account({ me, onSignedOut }: { me: Me; onSignedOut: () => void }) {
  const { busy, error, run } = useAction();
  return (
    <div className="shell py-12">
      <div className="flex flex-wrap items-center gap-5">
        <Avatar person={me} className="size-16 text-2xl" />
        <div className="mr-auto min-w-0">
          <h1 className="text-4xl break-words">{me.name ?? me.login}</h1>
          <p className="mt-1 text-soft">Member since {new Date(me.createdAt).toLocaleDateString("en", { month: "long", year: "numeric" })}</p>
        </div>
        <Button variant="outline" disabled={busy} onClick={() => run(async () => { await request("POST", "/signout"); onSignedOut(); })}>Sign out</Button>
      </div>
      {error && <p role="alert" className="mt-4 text-sm text-bad">{error}</p>}
      <div className="mt-10">
        <Section title="Profile" description="Comes from GitHub each time you sign in. Change it there.">
          <dl className="border-t border-line">
            {([["GitHub", me.login], ["Email", me.email ?? "Not shared"]] as const).map(([name, value]) => (
              <div key={name} className="flex flex-wrap justify-between gap-x-6 border-b border-line py-3"><dt className="text-soft">{name}</dt><dd className="min-w-0 break-all">{value}</dd></div>
            ))}
          </dl>
        </Section>
        <Section title="Plan" description="Usage starts again on the 1st of each month, UTC.">
          <p className="mb-6 text-lg"><span className="font-medium">{me.plan.name}</span> <span className="text-soft">{me.plan.events.toLocaleString("en")} events a month, {me.plan.retentionDays} days of history, {me.plan.projects} projects</span></p>
          <UsageBar me={me} />
          <Button className="mt-6" variant="outline" asChild><Link href="/app/billing">{me.planId === "free" ? "See paid plans" : "Manage billing"}</Link></Button>
        </Section>
        <Section title="AI agents" description={<>Lets an agent such as Claude Code read your deliveries and suggest fixes. You apply them. <Link href="/docs/mcp" className="text-ink underline underline-offset-4">How it works</Link></>}><AgentTokens /></Section>
        <Section title="Sign out everywhere" description="Ends your session on every computer and phone, this one included. Keys and agent tokens keep working.">
          <Button variant="outline" disabled={busy} onClick={() => run(async () => { await request("POST", "/signout-all"); onSignedOut(); })}>Sign out everywhere</Button>
        </Section>
        <Section title="Delete account" description={`Removes your profile, projects, events and keys for good. Events not delivered yet are lost.${me.billing.customer ? " Any subscription is cancelled at once, without a refund. Stripe keeps your past invoices." : ""}`}>
          <ConfirmDelete button="Delete account" title="Delete your account?" description="This can't be undone." expected={me.login}
            onConfirm={async () => { await request("DELETE", "/me"); onSignedOut(); }} />
        </Section>
      </div>
    </div>
  );
}
