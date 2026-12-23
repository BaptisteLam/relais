import { RotateCcw } from "lucide-react";
import { EventState } from "@/components/event-state.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Code } from "@/components/ui/copy.tsx";
import type { EventDetail } from "@/lib/platform-types.ts";
import { fullDate, request, useAction, useApi, when } from "@/lib/platform.ts";
import { Link } from "@/lib/router.tsx";
import { Loading, Problem } from "./shared.tsx";

export function EventPage({ projectId, id }: { projectId: string; id: string }) {
  const path = `/projects/${projectId}/events/${id}`;
  const { data, error, reload } = useApi<EventDetail>(path, 2000);
  const { busy, error: failed, run } = useAction();
  if (!data || error?.status === 404) return error ? <Problem error={error} retry={reload} /> : <Loading />;
  return (
    <div className="shell py-10">
      <p className="text-sm text-faint"><Link href={`/app/projects/${projectId}`} className="hover:text-ink">Back to the project</Link></p>
      <div className="mt-2 flex flex-wrap items-center gap-4">
        <h1 className="mr-auto min-w-0 text-4xl break-all">{data.type}</h1>
        <Button variant="outline" disabled={busy || data.state === "in_flight"} onClick={() => run(async () => { await request("POST", `${path}/replay`); reload(); })}><RotateCcw />Send again</Button>
      </div>
      {failed && <p role="alert" className="mt-3 text-sm text-bad">{failed}</p>}
      <dl className="mt-8 grid gap-px border border-line bg-line sm:grid-cols-3">
        {([["Status", <EventState event={data} />], ["Received", <span title={fullDate(data.createdAt)}>{when(data.createdAt)}</span>],
          ["Next try", data.state === "pending" ? (data.nextAt > Date.now() ? when(data.nextAt) : "As soon as the endpoint is ready") : "None planned"]] as const).map(([name, value]) => (
          <div key={name} className="bg-ground px-4 py-3"><dt className="text-xs text-soft">{name}</dt><dd className="mt-1">{value}</dd></div>
        ))}
      </dl>
      <div className="mt-12 grid gap-12 lg:grid-cols-2">
        <section className="min-w-0">
          <h2 className="text-2xl">Tries</h2>
          {data.tries.length === 0 ? <p className="mt-4 text-soft">Not sent yet.</p> : (
            <ol className="mt-5 border-t border-line">
              {data.tries.map((t) => (
                <li key={t.n} className="border-b border-line py-4">
                  <p className="flex flex-wrap gap-x-4 text-sm">
                    <span className={t.status !== null && t.status < 300 ? "text-ok" : "text-bad"}>{t.status ?? "No answer"}</span>
                    <span className="text-soft tabular-nums">{t.durationMs} ms</span>
                    <span className="ml-auto text-faint" title={fullDate(t.sentAt)}>{when(t.sentAt)}</span>
                  </p>
                  {t.body && <pre className="mt-2 max-h-40 overflow-auto font-mono text-[0.8125rem] break-all whitespace-pre-wrap text-soft">{t.body}</pre>}
                </li>
              ))}
            </ol>
          )}
        </section>
        <section className="min-w-0">
          <h2 className="text-2xl">Body</h2>
          <div className="mt-5"><Code text={JSON.stringify(JSON.parse(data.payload), null, 2)} label="Copy the body" /></div>
          <p className="mt-4 text-sm break-all text-faint">{data.id}</p>
        </section>
      </div>
    </div>
  );
}
