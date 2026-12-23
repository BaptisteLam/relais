import type { MessageState } from "@/core/relay.ts";

type Shown = { state: MessageState; attempts: number };
const key = (e: Shown) => (e.state === "pending" && e.attempts > 0 ? "retry" : e.state);
const NAMES = { pending: "Waiting", retry: "Retrying", in_flight: "Sending", delivered: "Delivered", attention: "Set aside" };

export function EventState({ event }: { event: Shown }) {
  return <span className="inline-flex items-center gap-2 whitespace-nowrap"><span className="cell size-2.5" data-s={key(event)} />{NAMES[key(event)]}</span>;
}
