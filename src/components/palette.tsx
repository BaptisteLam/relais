import { Search } from "lucide-react";
import { Dialog as Radix } from "radix-ui";
import { useEffect, useState } from "react";
import { PAGES } from "@/lib/pages.ts";
import { request } from "@/lib/platform.ts";
import type { ProjectSummary } from "@/lib/platform-types.ts";
import { navigate } from "@/lib/router.tsx";

interface Item { href: string; name: string; about: string }

/** Every page and project, one shortcut away. On a phone it is also the menu. */
export function Palette({ open, onOpenChange, signedIn }: { open: boolean; onOpenChange: (open: boolean) => void; signedIn: boolean }) {
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const [projects, setProjects] = useState<Item[]>([]);
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); onOpenChange(!open); }
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, [open, onOpenChange]);
  useEffect(() => {
    if (!open) return;
    setQuery("");
    setAt(0);
    if (signedIn) request<ProjectSummary[]>("GET", "/projects").then((list) => setProjects(list.flatMap((p) => [
      { href: `/app/projects/${p.id}`, name: p.name, about: "Project" },
      { href: `/app/projects/${p.id}/settings`, name: `${p.name}: settings`, about: "Endpoint, keys and alerts" },
    ])), () => setProjects([]));
  }, [open, signedIn]);

  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const items = [...(signedIn ? projects : []), ...PAGES].filter((i) => words.every((w) => `${i.name} ${i.about}`.toLowerCase().includes(w)));
  const go = (item: Item | undefined) => { if (item) { onOpenChange(false); navigate(item.href); } };
  const move = (step: number) => {
    const next = (at + step + items.length) % Math.max(1, items.length);
    setAt(next);
    document.getElementById(`go-${next}`)?.scrollIntoView({ block: "nearest" });
  };
  return (
    <Radix.Root open={open} onOpenChange={onOpenChange}>
      <Radix.Portal>
        <Radix.Overlay className="overlay fixed inset-0 z-40 bg-black/70 backdrop-blur-sm" />
        <Radix.Content aria-describedby={undefined} className="palette fixed top-[12dvh] left-1/2 z-50 flex max-h-[70dvh] w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 flex-col overflow-hidden rounded-xl border border-line-strong bg-panel outline-none">
          <Radix.Title className="sr-only">Go to</Radix.Title>
          <div className="flex items-center gap-3 border-b border-line px-4">
            <Search aria-hidden="true" className="size-4 shrink-0 text-faint" />
            <input autoFocus value={query} onChange={(e) => { setQuery(e.target.value); setAt(0); }} placeholder="Go to a page or a project" aria-label="Go to a page or a project"
              role="combobox" aria-expanded="true" aria-controls="go-list" aria-activedescendant={items[at] ? `go-${at}` : undefined}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") { e.preventDefault(); move(1); }
                if (e.key === "ArrowUp") { e.preventDefault(); move(-1); }
                if (e.key === "Enter") { e.preventDefault(); go(items[at]); }
              }}
              className="h-14 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-faint" />
          </div>
          <ul id="go-list" role="listbox" aria-label="Results" className="overflow-y-auto p-2">
            {items.map((item, i) => (
              <li key={item.href} id={`go-${i}`} role="option" aria-selected={i === at} onPointerMove={() => setAt(i)} onClick={() => go(item)}
                className="flex cursor-pointer items-baseline justify-between gap-4 rounded-md px-3 py-2.5 aria-selected:bg-raised">
                <span className="truncate">{item.name}</span><span className="shrink-0 text-sm text-faint max-sm:hidden">{item.about}</span>
              </li>
            ))}
            {items.length === 0 && <li className="px-3 py-8 text-center text-soft">Nothing matches “{query}”.</li>}
          </ul>
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}
