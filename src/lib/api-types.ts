import type { MessageState } from "../core/relay.ts";
import type { Attempt, Diagnosis, EventType, FaultCause } from "../core/types.ts";

export interface WorkspaceState {
  counts: Record<MessageState, number> & { accepted: number };
  lost: number;
  duplicates: number;
  messages: { id: string; type: EventType; state: MessageState; attempts: number }[];
  attempts: Attempt[];
  fault: FaultCause | null;
  heldTypes: EventType[];
  paused: boolean;
  diagnosis: (Diagnosis & { fixed: boolean; notice: string | null }) | null;
  diagnosesLeft: number;
  restarts: number;
}
