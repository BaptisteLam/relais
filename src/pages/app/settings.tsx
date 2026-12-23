import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Code } from "@/components/ui/copy.tsx";
import { Dialog } from "@/components/ui/dialog.tsx";
import { Field } from "@/components/ui/input.tsx";
import type { AlertState, ApiKey, ProjectState } from "@/lib/platform-types.ts";
import { request, useAction, useApi, when } from "@/lib/platform.ts";
import { Link, navigate } from "@/lib/router.tsx";
import { ProjectHeader } from "./project.tsx";
import { ConfirmDelete, Loading, Problem, Section } from "./shared.tsx";

export function EndpointForm({ projectId, current = "", onSaved }: { projectId: string; current?: string; onSaved: () => void }) {
  const [url, setUrl] = useState(current);
  const { busy, error, run } = useAction();
  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void run(async () => { await request("PUT", `/projects/${projectId}/endpoint`, { url }); onSaved(); }); }}>
      <Field label="Endpoint address" type="url" inputMode="url" required value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://api.example.com/webhooks" error={error}
        hint={current ? "Changing it holds new deliveries until the new address is verified." : "The public HTTPS address of your app that receives the events."} />
      <Button type="submit" className="justify-self-start" disabled={busy || !url || url === current}>{busy ? "Saving…" : "Save endpoint"}</Button>
    </form>
  );
}

export function KeyForm({ projectId, onCreated }: { projectId: string; onCreated: (secret: string) => void }) {
  const [name, setName] = useState("Production");
  const { busy, error, run } = useAction();
  const create = () => run(async () => onCreated((await request<{ key: ApiKey; secret: string }>("POST", `/projects/${projectId}/keys`, { name })).secret));
  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void create(); }}>
      <Field label="Key name" value={name} maxLength={60} required onChange={(e) => setName(e.target.value)} autoComplete="off" hint="Where this key will be used." error={error} />
      <Button type="submit" className="justify-self-start" disabled={busy || !name.trim()}>Create key</Button>
    </form>
  );
}

function Keys({ projectId, keys, reload }: { projectId: string; keys: ApiKey[]; reload: () => void }) {
  const [adding, setAdding] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<ApiKey | null>(null);
  const { busy, error, run } = useAction();
  return (
    <>
      {keys.length === 0 ? <p className="text-soft">No keys yet. Your app needs one to send events.</p> : (
        <ul className="border-t border-line">
          {keys.map((k) => (
            <li key={k.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line py-3">
              <span className="min-w-0 flex-1 truncate font-medium">{k.name}</span>
              <span className="font-mono text-sm text-soft">rl_…{k.hint}</span>
              <span className="text-sm text-faint">{when(k.createdAt)}</span>
              <Button size="sm" variant="ghost" aria-label={`Revoke ${k.name}`} onClick={() => setRevoking(k)}>Revoke</Button>
            </li>
          ))}
        </ul>
      )}
      <Button variant="outline" className="mt-5" onClick={() => { setSecret(null); setAdding(true); }}>New key</Button>
      <Dialog open={adding} onOpenChange={setAdding} title={secret ? "Copy your key" : "New key"} description={secret ? "We only keep a fingerprint of it, so it won't be shown again." : undefined}>
        {secret ? <div className="grid min-w-0 gap-5"><Code text={secret} label="Copy the key" />
            <div className="grid min-w-0 gap-2"><p className="text-sm text-soft">For Stripe, GitHub or another service, paste this address there instead. <Link href="/docs#services" className="link text-ink">How</Link></p>
              <Code text={`${window.location.origin}/api/v1/in/${secret}`} label="Copy the address" /></div><Button onClick={() => setAdding(false)}>I've saved it</Button></div>
          : <KeyForm projectId={projectId} onCreated={(value) => { setSecret(value); reload(); }} />}
      </Dialog>
      <Dialog open={revoking !== null} onOpenChange={() => setRevoking(null)} title={`Revoke "${revoking?.name}"?`} description="Apps using this key stop being able to send events immediately.">
        {error && <p role="alert" className="mb-4 text-sm text-bad">{error}</p>}
        <Button variant="danger" disabled={busy} onClick={() => run(async () => { await request("DELETE", `/projects/${projectId}/keys/${revoking!.id}`); setRevoking(null); reload(); })}>Revoke key</Button>
      </Dialog>
    </>
  );
}

function Secret({ projectId }: { projectId: string }) {
  const [secret, setSecret] = useState<string | null>(null);
  const [rotating, setRotating] = useState(false);
  const { busy, error, run } = useAction();
  const load = (method: string) => run(async () => { setSecret((await request<{ secret: string }>(method, `/projects/${projectId}/secret`)).secret); setRotating(false); });
  return (
    <div className="grid gap-4">
      {secret && <Code text={secret} label="Copy the signing secret" />}
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      <div className="flex flex-wrap gap-3">
        {secret ? <Button variant="outline" onClick={() => setSecret(null)}>Hide</Button> : <Button variant="outline" disabled={busy} onClick={() => load("GET")}>Show secret</Button>}
        <Button variant="ghost" onClick={() => setRotating(true)}>Replace secret</Button>
      </div>
      <Dialog open={rotating} onOpenChange={setRotating} title="Replace the signing secret?" description="For 24 hours, events carry both signatures. Update your app before then.">
        <Button disabled={busy} onClick={() => load("POST")}>Replace secret</Button>
      </Dialog>
    </div>
  );
}

function Alerts({ projectId, alert, reload }: { projectId: string; alert: AlertState | null; reload: () => void }) {
  const [url, setUrl] = useState("");
  const [sent, setSent] = useState(false);
  const { busy, error, run } = useAction();
  const path = `/projects/${projectId}/alert`;
  const service = alert?.kind === "discord" ? "Discord" : "Slack";
  if (!alert) return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void run(async () => { await request("PUT", path, { url: url.trim() }); setUrl(""); reload(); }); }}>
      <Field label="Slack or Discord webhook address" type="url" inputMode="url" required value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://hooks.slack.com/services/…" autoComplete="off" error={error}
        hint="In Slack, create an incoming webhook. In Discord, open a channel's settings, then Integrations." />
      <Button type="submit" className="justify-self-start" disabled={busy || !url.trim()}>{busy ? "Saving…" : "Turn on alerts"}</Button>
    </form>
  );
  return (
    <div className="grid gap-4">
      <p><span className="text-ok">On</span> <span className="text-soft">{service}, address ending in {alert.hint}</span></p>
      {(error ?? alert.error) ? <p role="alert" className="text-sm text-bad">{error ?? `The last alert wasn't sent. ${alert.error}`}</p> : sent && <p role="status" className="text-sm text-ok">Sent. Look in {service}.</p>}
      <div className="flex flex-wrap gap-3">
        <Button variant="outline" disabled={busy} onClick={() => run(async () => { setSent(false); try { await request("POST", path); setSent(true); } finally { reload(); } })}>Send a test alert</Button>
        <Button variant="ghost" disabled={busy} onClick={() => run(async () => { await request("DELETE", path); setSent(false); reload(); })}>Turn off</Button>
      </div>
    </div>
  );
}

export function Settings({ id }: { id: string }) {
  const { data, error, reload } = useApi<ProjectState>(`/projects/${id}`);
  const [name, setName] = useState<string | null>(null);
  const rename = useAction();
  const verify = useAction();
  const loaded = data !== null;
  // The page is drawn after the browser looked for the anchor.
  useEffect(() => { if (loaded && window.location.hash) document.getElementById(window.location.hash.slice(1))?.scrollIntoView(); }, [loaded]);
  if (!data) return error ? <Problem error={error} retry={reload} /> : <Loading />;
  const { project, endpoint, keys } = data;
  const typed = name ?? project.name;
  return (
    <div className="shell py-10">
      <ProjectHeader project={project} tab="settings" />
      <div className="[&>section:first-child]:border-0">
        <Section title="Name" description="Shown to you and your team.">
          <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void rename.run(async () => { await request("PATCH", `/projects/${id}`, { name: typed }); reload(); }); }}>
            <Field label="Project name" value={typed} maxLength={60} required onChange={(e) => setName(e.target.value)} error={rename.error} />
            <Button type="submit" className="justify-self-start" disabled={rename.busy || !typed.trim() || typed.trim() === project.name}>Save name</Button>
          </form>
        </Section>
        <Section title="Endpoint" description="Where Relais delivers this project's events.">
          <EndpointForm key={endpoint?.url} projectId={id} current={endpoint?.url} onSaved={reload} />
          {endpoint && (
            <div className="mt-5 flex flex-wrap items-center gap-4 text-sm">
              {endpoint.verified ? <span className="text-ok">Verified</span> : <>
                <span className="text-wait">Not verified: events are held.</span>
                <Button size="sm" variant="outline" disabled={verify.busy} onClick={() => verify.run(async () => {
                  const result = await request<{ ok: boolean; reason: string }>("POST", `/projects/${id}/verify`);
                  if (!result.ok) throw new Error(result.reason);
                  reload();
                })}>{verify.busy ? "Checking…" : "Verify endpoint"}</Button></>}
              {verify.error && <span role="alert" className="text-bad">{verify.error}</span>}
            </div>
          )}
        </Section>
        <Section title="API keys" description="Your app sends events with one of these."><Keys projectId={id} keys={keys} reload={reload} /></Section>
        <Section id="alerts" title="Alerts" description="One message when deliveries keep failing, one when they recover."><Alerts projectId={id} alert={data.alert} reload={reload} /></Section>
        <Section title="Signing secret" description="Use it to check that an event really comes from Relais. It works with any Standard Webhooks library."><Secret projectId={id} /></Section>
        {!project.owner && <Section title="Delete project" description="Removes its events, keys and history for good. Events not delivered yet are lost.">
          <ConfirmDelete button="Delete project" title={`Delete "${project.name}"?`} description="This can't be undone." expected={project.name}
            onConfirm={async () => { await request("DELETE", `/projects/${id}`); navigate("/app"); }} />
        </Section>}
      </div>
    </div>
  );
}
