import type { ReactNode } from "react";

export const Heading = ({ children, lead }: { children: ReactNode; lead: ReactNode }) => (
  <><h1 className="max-w-4xl text-[clamp(2.5rem,6vw,4.75rem)]">{children}</h1><p className="mt-7 max-w-2xl text-lg text-soft">{lead}</p></>
);

export const Part = ({ id, title, children }: { id: string; title: string; children: ReactNode }) => (
  <section id={id} aria-labelledby={`${id}-title`} className="grid scroll-mt-20 gap-x-16 gap-y-6 border-t border-line py-14 lg:grid-cols-[18rem_minmax(0,1fr)]">
    <h2 id={`${id}-title`} className="text-2xl">{title}</h2><div className="min-w-0 max-w-3xl">{children}</div>
  </section>
);

/** A list of terms, each with its explanation. */
export const Facts = ({ rows, wide = false }: { rows: readonly (readonly [ReactNode, ReactNode])[]; wide?: boolean }) => (
  <dl className="border-t border-line">
    {rows.map(([name, text], i) => (
      <div key={i} className={`grid gap-x-6 gap-y-1 border-b border-line py-4 ${wide ? "sm:grid-cols-[14rem_1fr]" : "sm:grid-cols-[9rem_1fr]"}`}><dt>{name}</dt><dd className="min-w-0 text-soft">{text}</dd></div>
    ))}
  </dl>
);
