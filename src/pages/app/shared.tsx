import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Dialog } from "@/components/ui/dialog.tsx";
import { Field } from "@/components/ui/input.tsx";
import { useAction, type ApiError } from "@/lib/platform.ts";
import { Link } from "@/lib/router.tsx";

export function Avatar({ person, className = "size-8" }: { person: { avatar: string | null; login: string }; className?: string }) {
  return person.avatar ? <img src={person.avatar} alt="" className={`${className} rounded-full bg-raised`} />
    : <span aria-hidden="true" className={`${className} grid shrink-0 place-items-center rounded-full bg-raised text-sm font-medium uppercase`}>{person.login[0]}</span>;
}

export function Loading() {
  return <div role="status" aria-label="Loading" className="shell grid gap-4 py-12"><div className="skeleton h-10 w-64 max-w-full" /><div className="skeleton h-56" /><div className="skeleton h-24" /></div>;
}

export function Problem({ error, retry }: { error: ApiError; retry: () => void }) {
  const missing = error.status === 404;
  return (
    <div className="shell py-24">
      <h1 className="text-4xl">{missing ? "This doesn't exist, or it isn't yours." : "This page couldn't load."}</h1>
      <p className="mt-4 text-soft">{missing ? "It may have been deleted, or belong to another account." : error.message}</p>
      <div className="mt-8 flex gap-3">
        {!missing && <Button onClick={retry}>Try again</Button>}
        <Button variant="outline" asChild><Link href="/app">All projects</Link></Button>
      </div>
    </div>
  );
}

export function Section({ id, title, description, children }: { id?: string; title: string; description: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className="grid scroll-mt-20 gap-x-12 gap-y-5 border-t border-line py-10 lg:grid-cols-[18rem_minmax(0,1fr)]">
      <div><h2 className="text-xl font-medium tracking-tight">{title}</h2><p className="mt-2 text-sm text-soft">{description}</p></div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

/** Asks the person to type a name before something that can't be undone. */
export function ConfirmDelete({ button, title, description, expected, onConfirm }: {
  button: string; title: string; description: string; expected: string; onConfirm: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const { busy, error, run } = useAction();
  return (
    <>
      <Button variant="danger" onClick={() => { setTyped(""); setOpen(true); }}>{button}</Button>
      <Dialog open={open} onOpenChange={setOpen} title={title} description={description}>
        <form className="grid gap-5" onSubmit={(e) => { e.preventDefault(); void run(onConfirm); }}>
          <Field label={`Type "${expected}" to confirm`} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoFocus error={error} />
          <Button type="submit" variant="danger" disabled={busy || typed !== expected}>{busy ? "Deleting…" : button}</Button>
        </form>
      </Dialog>
    </>
  );
}
