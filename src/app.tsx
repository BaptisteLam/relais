import { useEffect } from "react";
import { Link, usePath } from "@/lib/router.tsx";
import { useWorkspace } from "@/lib/use-workspace.ts";
import { Console } from "@/pages/console.tsx";
import { Home } from "@/pages/home.tsx";
import { Reliability } from "@/pages/reliability.tsx";

const NAV = [["/console", "Console"], ["/reliability", "Reliability"]] as const;
const TITLES: Record<string, string> = {
  "/": "Relais: the webhook relay you can break",
  "/console": "Console | Relais",
  "/reliability": "How often the diagnosis is right | Relais",
};

export function App() {
  const path = usePath();
  const workspace = useWorkspace();
  useEffect(() => { document.title = TITLES[path] ?? "Page not found | Relais"; }, [path]);

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-10 border-b border-line bg-ground/90 backdrop-blur">
        <div className="shell flex h-16 items-center gap-6">
          <Link href="/" className="flex items-center gap-2.5 text-lg font-medium tracking-tight">
            <img src="/icon.svg" alt="" className="size-7" />Relais
          </Link>
          <nav aria-label="Main" className="ml-auto flex gap-5 text-sm">
            {NAV.map(([href, name]) => (
              <Link key={href} href={href} aria-current={path === href ? "page" : undefined}
                className="py-2 text-soft transition-colors hover:text-ink aria-[current=page]:text-ink">{name}</Link>
            ))}
          </nav>
        </div>
      </header>
      <main className="flex-1 overflow-x-clip">
        {path === "/" ? <Home {...workspace} /> : path === "/console" ? <Console {...workspace} />
          : path === "/reliability" ? <Reliability /> : (
            <div className="shell py-32">
              <h1 className="text-5xl">This page doesn't exist.</h1>
              <p className="mt-5"><Link href="/" className="underline underline-offset-4">Go to the home page</Link></p>
            </div>
          )}
      </main>
      <footer className="border-t border-line">
        <div className="shell flex flex-wrap justify-between gap-x-8 gap-y-2 py-8 text-sm text-faint">
          <p>A portfolio project. The shop, its events and its failures are simulated.</p>
          <p>Workspaces are deleted after 24 hours.</p>
        </div>
      </footer>
    </div>
  );
}
