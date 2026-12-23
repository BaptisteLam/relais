import type { MessageState } from "@/core/relay.ts";
import type { WorkspaceState } from "@/lib/api-types.ts";

export interface BoardState {
  counts: Record<MessageState, number> & { accepted: number };
  messages: { id: string; type: string; state: MessageState; attempts: number }[];
}

const EMPTY = 200;

const LEGEND = [
  ["delivered", "Delivered"],
  ["pending", "Waiting"],
  ["retry", "Retrying"],
  ["attention", "Set aside"],
] as const;

function glow(state: BoardState | null): string {
  if (!state || state.counts.accepted === 0) return "#8a9494";
  if (state.counts.attention > 0) return "var(--color-bad)";
  if (state.messages.some((m) => m.state === "pending" && m.attempts > 0)) return "var(--color-wait)";
  return "var(--color-ok)";
}

/** One cell per message, in the order they were accepted. */
export function Board({ state }: { state: BoardState | null }) {
  const messages = state?.messages ?? [];
  const c = state?.counts;
  const label = c && c.accepted > 0
    ? `${c.accepted} messages: ${c.delivered} delivered, ${c.pending + c.in_flight} waiting, ${c.attention} set aside for a person.`
    : "Empty board: no messages yet.";
  return (
    <div className="backlit" style={{ "--glow": glow(state) } as React.CSSProperties}>
      <div className="border border-line-strong bg-ground p-3 sm:p-4">
        <div role="img" aria-label={label} className="grid grid-cols-[repeat(20,minmax(0,1fr))] sm:grid-cols-[repeat(50,minmax(0,1fr))] gap-[3px]">
          {messages.map((m) => (
            <span key={m.id} className="cell" title={`${m.type}, ${m.attempts} attempt${m.attempts === 1 ? "" : "s"}`}
              data-s={m.state === "pending" && m.attempts > 0 ? "retry" : m.state} />
          ))}
          {Array.from({ length: Math.max(0, EMPTY - messages.length) }, (_, i) => <span key={i} className="cell" />)}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-soft">
          {LEGEND.map(([s, name]) => (
            <span key={s} className="flex items-center gap-2"><span className="cell size-2.5" data-s={s} />{name}</span>
          ))}
          {c && c.accepted > messages.length && <span className="ml-auto">Showing the last {messages.length}</span>}
        </div>
      </div>
    </div>
  );
}

export function Counters({ state }: { state: WorkspaceState | null }) {
  const c = state?.counts;
  const waiting = c ? c.pending + c.in_flight : 0;
  const items: [string, number, string?][] = [
    ["Accepted", c?.accepted ?? 0],
    ["Delivered", c?.delivered ?? 0],
    ["Waiting", waiting],
    ["Set aside", c?.attention ?? 0, c?.attention ? "text-bad" : undefined],
    ["Lost", state?.lost ?? 0, state?.lost ? "text-bad" : "text-ok"],
  ];
  return (
    <dl className="grid grid-cols-2 gap-px border border-line bg-line sm:grid-cols-5">
      {items.map(([name, value, tone]) => (
        <div key={name} className="flex flex-col-reverse bg-ground px-4 py-3 last:max-sm:col-span-2">
          <dt className="text-xs text-soft">{name}</dt>
          <dd className={`text-3xl tracking-tight tabular-nums ${tone ?? ""}`}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
