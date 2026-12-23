import { useState } from "react";
import { Code } from "@/components/ui/copy.tsx";

const PLACEHOLDER = "YOUR_TOKEN";

/** How to connect each client. The formats come from each client's own documentation. */
export function McpSetup({ token = PLACEHOLDER }: { token?: string }) {
  const [client, setClient] = useState<"claude" | "json">("claude");
  const url = `${window.location.origin}/mcp`;
  const text = client === "claude"
    ? `claude mcp add --transport http relais ${url} \\\n  --header "Authorization: Bearer ${token}"`
    : JSON.stringify({ mcpServers: { relais: { type: "http", url, headers: { Authorization: `Bearer ${token}` } } } }, null, 2);
  return (
    <div className="grid min-w-0 gap-3">
      <div role="group" aria-label="Client" className="flex flex-wrap gap-1">
        {([["claude", "Claude Code"], ["json", "JSON settings"]] as const).map(([id, name]) => (
          <button key={id} type="button" aria-pressed={client === id} onClick={() => setClient(id)}
            className="h-9 rounded-full px-4 text-sm text-soft hover:text-ink aria-pressed:bg-raised aria-pressed:text-ink">{name}</button>
        ))}
      </div>
      <Code text={text} label="Copy the setup" />
      <p className="text-sm text-faint">{client === "claude" ? "Run it in a terminal, then type /mcp in Claude Code to check the connection." : "For clients that read an mcpServers list, such as Claude Code's .mcp.json. The field names can differ elsewhere: check your client's guide."}</p>
    </div>
  );
}
