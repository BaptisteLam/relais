import { useState } from "react";
import { McpSetup } from "@/components/mcp-setup.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Code } from "@/components/ui/copy.tsx";
import { Dialog } from "@/components/ui/dialog.tsx";
import { Field } from "@/components/ui/input.tsx";
import type { AgentToken } from "@/lib/platform-types.ts";
import { request, useAction, useApi, when } from "@/lib/platform.ts";

export function AgentTokens() {
  const { data, error: loadError, reload } = useApi<AgentToken[]>("/tokens");
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("Claude Code");
  const [secret, setSecret] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<AgentToken | null>(null);
  const create = useAction();
  const revoke = useAction();
  return (
    <>
      {loadError ? <p className="text-soft">Your tokens can't be loaded right now. Reload the page to try again.</p>
        : !data ? <div role="status" aria-label="Loading tokens" className="skeleton h-12" />
        : data.length === 0 ? <p className="text-soft">No tokens. Create one to connect Claude Code or another agent.</p> : (
          <ul className="border-t border-line">
            {data.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line py-3">
                <span className="min-w-0 flex-1 basis-40 truncate font-medium">{t.name}</span>
                <span className="font-mono text-sm text-soft">rm_…{t.hint}</span>
                <span className="text-sm text-faint">{t.usedAt ? `Used ${when(t.usedAt)}` : "Never used"}</span>
                <Button size="sm" variant="ghost" aria-label={`Revoke ${t.name}`} onClick={() => setRevoking(t)}>Revoke</Button>
              </li>
            ))}
          </ul>
        )}
      <Button variant="outline" className="mt-5" onClick={() => { setSecret(null); setAdding(true); }}>New token</Button>
      <Dialog open={adding} onOpenChange={setAdding} title={secret ? "Connect your agent" : "New token"}
        description={secret ? "Copy it now: we only keep a fingerprint of the token, so it won't be shown again." : "It can read all the projects you can see, and suggest changes. It can't apply any."}>
        {secret ? (
          <div className="grid min-w-0 gap-5"><Code text={secret} label="Copy the token" /><McpSetup token={secret} /><Button onClick={() => setAdding(false)}>I've saved it</Button></div>
        ) : (
          <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void create.run(async () => { setSecret((await request<{ secret: string }>("POST", "/tokens", { name })).secret); reload(); }); }}>
            <Field label="Token name" value={name} maxLength={60} required onChange={(e) => setName(e.target.value)} autoComplete="off" hint="Shown next to what this agent suggests." error={create.error} />
            <Button type="submit" className="justify-self-start" disabled={create.busy || !name.trim()}>Create token</Button>
          </form>
        )}
      </Dialog>
      <Dialog open={revoking !== null} onOpenChange={() => setRevoking(null)} title={`Revoke "${revoking?.name}"?`} description="Agents using this token are disconnected immediately. What they suggested stays.">
        {revoke.error && <p role="alert" className="mb-4 text-sm text-bad">{revoke.error}</p>}
        <Button variant="danger" disabled={revoke.busy} onClick={() => revoke.run(async () => { await request("DELETE", `/tokens/${revoking!.id}`); setRevoking(null); reload(); })}>Revoke token</Button>
      </Dialog>
    </>
  );
}
