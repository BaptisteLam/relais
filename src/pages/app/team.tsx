import { useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Code } from "@/components/ui/copy.tsx";
import { Dialog } from "@/components/ui/dialog.tsx";
import { PLANS } from "@/core/plans.ts";
import type { Me, Team } from "@/lib/platform-types.ts";
import { request, useAction, useApi, when } from "@/lib/platform.ts";
import { Link } from "@/lib/router.tsx";
import { Avatar, Loading, Problem, Section } from "./shared.tsx";

type Leaving = { path: string; title: string; description: string; button: string };

export function TeamPage({ me }: { me: Me }) {
  const { data, error, reload } = useApi<Team>("/team", 15_000);
  const [link, setLink] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<Leaving | null>(null);
  const invite = useAction();
  const remove = useAction();
  if (!data) return error ? <Problem error={error} retry={reload} /> : <Loading />;
  const { members, invites, teams } = data;
  const active = me.planId === "team";
  const seats = PLANS.team.members;
  const full = members.length >= seats - 1;
  const createLink = () => invite.run(async () => {
    const { token } = await request<{ token: string }>("POST", "/team/invites");
    setLink(`${window.location.origin}/join#${token}`);
    reload();
  });

  return (
    <div className="shell py-12">
      <h1 className="text-4xl">Team</h1>
      <p className="mt-3 max-w-2xl text-soft">People you invite see all your projects: they can change endpoints, manage keys and replay events. Only you can create or delete projects, pay and invite.</p>
      <div className="mt-10">
        <Section title="People" description={active ? `${members.length + 1} of ${seats}, you included.` : `The Team plan includes ${seats} people.`}>
          {!active && (
            <div className="mb-6 flex flex-wrap items-center justify-between gap-4 border border-dashed border-line-strong p-5">
              <p className="text-soft">{members.length ? "These people have lost access. It comes back with the Team plan." : `Work on deliveries together, for €${PLANS.team.price} a month.`}</p>
              <Button size="sm" asChild><Link href="/app/billing">See the Team plan</Link></Button>
            </div>
          )}
          <ul className="border-t border-line">
            <li className="flex items-center gap-4 border-b border-line py-3"><Avatar person={me} /><span className="min-w-0 flex-1 truncate font-medium">{me.name ?? me.login}</span><span className="text-sm text-faint">Owner, you</span></li>
            {members.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line py-3">
                <Avatar person={m} />
                <span className="min-w-0 flex-1 truncate font-medium">{m.name ?? m.login}</span>
                <span className="text-sm text-faint">Joined {when(m.joinedAt)}</span>
                <Button size="sm" variant="ghost" aria-label={`Remove ${m.login}`} onClick={() => setLeaving({
                  path: `/team/members/${m.id}`, title: `Remove ${m.name ?? m.login}?`, button: "Remove from team",
                  description: "They lose access immediately. API keys and signing secrets they copied keep working until you replace them.",
                })}>Remove</Button>
              </li>
            ))}
          </ul>
          {active && <Button className="mt-5" variant="outline" disabled={invite.busy || full} onClick={createLink}>Create an invite link</Button>}
          {invite.error && <p role="alert" className="mt-4 text-sm text-bad">{invite.error}</p>}
        </Section>
        {invites.length > 0 && (
          <Section title="Waiting invites" description="Each link works once.">
            <ul className="border-t border-line">
              {invites.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center gap-4 border-b border-line py-3"><span className="flex-1 text-soft">Expires {when(i.expiresAt)}</span>
                  <Button size="sm" variant="ghost" disabled={remove.busy} onClick={() => remove.run(async () => { await request("DELETE", `/team/invites/${i.id}`); reload(); })}>Cancel invite</Button></li>
              ))}
            </ul>
          </Section>
        )}
        {teams.length > 0 && (
          <Section title="Teams you're in" description="Their projects appear in your project list.">
            <ul className="border-t border-line">
              {teams.map((t) => (
                <li key={t.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line py-3">
                  <span className="min-w-0 flex-1 truncate font-medium">{t.name ?? t.login}</span>
                  {!t.active && <span className="text-sm text-wait">Paused: no Team plan</span>}
                  <Button size="sm" variant="ghost" aria-label={`Leave ${t.login}'s team`} onClick={() => setLeaving({
                    path: `/team/memberships/${t.id}`, title: `Leave ${t.name ?? t.login}'s team?`, button: "Leave team", description: "You'll need a new invite to come back.",
                  })}>Leave</Button>
                </li>
              ))}
            </ul>
          </Section>
        )}
      </div>
      <Dialog open={link !== null} onOpenChange={() => setLink(null)} title="Send this link to one person" description="It works once, for 7 days. It won't be shown again.">
        <div className="grid gap-5"><Code text={link ?? ""} label="Copy the invite link" /><Button onClick={() => setLink(null)}>Done</Button></div>
      </Dialog>
      <Dialog open={leaving !== null} onOpenChange={() => setLeaving(null)} title={leaving?.title ?? ""} description={leaving?.description}>
        {remove.error && <p role="alert" className="mb-4 text-sm text-bad">{remove.error}</p>}
        <Button variant="danger" disabled={remove.busy} onClick={() => remove.run(async () => { await request("DELETE", leaving!.path); setLeaving(null); reload(); })}>{leaving?.button}</Button>
      </Dialog>
    </div>
  );
}
