import { useCallback, useEffect, useRef, useState } from "react";
import type { FaultCause } from "@/core/types.ts";
import type { WorkspaceState } from "./api-types.ts";

const KEY = "relais.workspace";
const POLL_MS = 700;

class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/workspaces${path}`, init);
  const body = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok || !body) throw new ApiError(response.status, body?.error ?? "The server didn't answer. Try again.");
  return body;
}

export type Action = "messages" | "fault" | "restore" | "crash" | "diagnosis" | "fix";

/** The visitor's workspace. It is created on their first action, not on page load. */
export function useWorkspace(active: boolean) {
  const [id, setId] = useState(() => localStorage.getItem(KEY));
  const [state, setState] = useState<WorkspaceState | null>(null);
  const [busy, setBusy] = useState<Action | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);

  const reset = useCallback(() => {
    localStorage.removeItem(KEY);
    setId(null);
    setState(null);
    setError(null);
  }, []);

  useEffect(() => {
    if (!id || !active) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      if (!document.hidden) {
        const ticket = ++latest.current;
        try {
          const next = await api<WorkspaceState>(`/${id}`);
          if (!stopped && ticket === latest.current) setState(next);
        } catch (e) {
          if (!stopped && e instanceof ApiError && e.status === 404) return reset();
          // Anything else is a restart or a network blip: the next poll recovers.
        }
      }
      if (!stopped) timer = setTimeout(poll, POLL_MS);
    };
    void poll();
    return () => { stopped = true; clearTimeout(timer); };
  }, [id, active, reset]);

  const act = useCallback(async (action: Action, cause?: FaultCause) => {
    setBusy(action);
    setError(null);
    try {
      let target = id;
      if (!target) {
        target = (await api<{ id: string }>("", { method: "POST" })).id;
        localStorage.setItem(KEY, target);
        setId(target);
      }
      const next = await api<WorkspaceState>(`/${target}/${action}`, {
        method: "POST",
        body: cause ? JSON.stringify({ cause }) : undefined,
      });
      latest.current++;
      setState(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Try again.");
    } finally {
      setBusy(null);
    }
  }, [id]);

  return { state, busy, error, act, reset };
}
