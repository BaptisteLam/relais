import { useCallback, useEffect, useState } from "react";

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, "You seem to be offline. Check your connection and try again.");
  }
  const json = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok || json === null) throw new ApiError(response.status, json?.error ?? "The server didn't answer. Try again.");
  return json;
}

/** Loads a path and keeps it fresh. A failed refresh keeps the last data on screen. */
export function useApi<T>(path: string, pollMs?: number) {
  const [result, setResult] = useState<{ path: string; data: T | null; error: ApiError | null }>({ path, data: null, error: null });
  const [round, setRound] = useState(0);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      if (!document.hidden || !pollMs) {
        try {
          const data = await request<T>("GET", path);
          if (!stopped) setResult({ path, data, error: null });
        } catch (e) {
          if (!stopped) setResult((old) => ({ path, data: old.path === path ? old.data : null, error: e as ApiError }));
        }
      }
      if (!stopped && pollMs) timer = setTimeout(load, pollMs);
    };
    void load();
    return () => { stopped = true; clearTimeout(timer); };
  }, [path, pollMs, round]);
  const reload = useCallback(() => setRound((n) => n + 1), []);
  const current = result.path === path ? result : { data: null, error: null };
  return { data: current.data, error: current.error, reload };
}

/** Runs one action at a time and keeps its error next to the button that caused it. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, run };
}

const UNITS = [[86_400_000, "day"], [3_600_000, "hour"], [60_000, "minute"], [1000, "second"]] as const;
const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
export function when(time: number): string {
  const gap = time - Date.now();
  const [size, unit] = UNITS.find(([ms]) => Math.abs(gap) >= ms) ?? UNITS[3];
  return relative.format(Math.round(gap / size), unit);
}
export const fullDate = (time: number) => new Date(time).toLocaleString("en", { dateStyle: "medium", timeStyle: "medium" });
