import { Search } from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import { Palette } from "@/components/palette.tsx";
import { Wordmark } from "@/components/wordmark.tsx";
import { PAGES, REPO } from "@/lib/pages.ts";
import { Link, usePath } from "@/lib/router.tsx";
import { useWorkspace } from "@/lib/use-workspace.ts";
import { Login } from "@/pages/app/login.tsx";
import { Compare } from "@/pages/compare.tsx";
import { Console } from "@/pages/console.tsx";
import { McpDocs } from "@/pages/docs-mcp.tsx";
import { Docs } from "@/pages/docs.tsx";
import { Home } from "@/pages/home.tsx";
import { Join } from "@/pages/join.tsx";
import { Pricing } from "@/pages/pricing.tsx";
import { Privacy } from "@/pages/privacy.tsx";
import { Reliability } from "@/pages/reliability.tsx";
import { Security } from "@/pages/security.tsx";
import { Status } from "@/pages/status.tsx";
import { UseCases } from "@/pages/use-cases.tsx";

// Visitors who only read the site don't download the dashboard.
const PlatformApp = lazy(() => import("@/pages/app/index.tsx").then((m) => ({ default: m.PlatformApp })));

const HEADER = ["/console", "/use-cases", "/docs", "/reliability", "/pricing"];
const page = (href: string) => PAGES.find((p) => p.href === href);
const PUBLIC = () => HEADER.map((href) => page(href)!);
const TITLES: Record<string, string> = { "/login": "Sign in", "/join": "Join a team" };

export function App() {
  const path = usePath().replace(/(.)\/$/, "$1");
  const inApp = path === "/app" || path.startsWith("/app/");
  const workspace = useWorkspace(!inApp);
  const [going, setGoing] = useState(false);
  const bare = inApp || path === "/login" || path === "/join";
  useEffect(() => {
    const known = page(path);
    const title = known?.title ?? known?.name ?? TITLES[path] ?? (inApp ? "Project" : "Page not found");
    document.title = path === "/" ? title : `${title} | Relais`;
  }, [path, inApp]);

  const PAGE: Record<string, () => React.ReactNode> = {
    "/": () => <Home {...workspace} />, "/console": () => <Console {...workspace} />,
    "/use-cases": () => <UseCases />, "/pricing": () => <Pricing />, "/docs": () => <Docs />, "/docs/mcp": () => <McpDocs />,
    "/compare": () => <Compare />, "/reliability": () => <Reliability />, "/security": () => <Security />, "/privacy": () => <Privacy />,
    "/status": () => <Status />, "/login": () => <Login />, "/join": () => <Join />,
  };
  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" className="fixed top-2 left-2 z-50 -translate-y-20 rounded-full bg-ink px-5 py-2 text-black focus:translate-y-0">Skip to the content</a>
      <header className="sticky top-0 z-10 border-b border-line bg-ground/80 backdrop-blur-md">
        <div className="shell flex h-16 items-center gap-6">
          <Link href="/" className="flex shrink-0 items-center gap-2.5 text-lg font-medium tracking-tight">
            <img src="/icon.svg" alt="" className="size-7" />Relais
          </Link>
          <nav aria-label="Main" className="ml-2 flex gap-5 text-sm max-md:hidden">
            {(inApp ? PAGES.filter((p) => p.group === "Account") : PUBLIC()).map(({ href, name }) => (
              <Link key={href} href={href} aria-current={path === href ? "page" : undefined}
                className="py-2 text-soft transition-colors hover:text-ink aria-[current=page]:text-ink">{name}</Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2 text-sm">
            <button type="button" onClick={() => setGoing(true)} className="flex h-10 items-center gap-2 rounded-full px-3 text-soft transition-colors hover:bg-raised hover:text-ink">
              <Search aria-hidden="true" className="size-4" /><span className="md:hidden">Menu</span><kbd className="font-mono text-xs text-faint max-md:hidden">{/Mac|iPhone/.test(navigator.userAgent) ? "⌘K" : "Ctrl K"}</kbd><span className="sr-only max-md:hidden">Search pages</span>
            </button>
            {inApp ? <Link href="/docs" className="px-2 py-2 text-soft hover:text-ink">Docs</Link>
              : <Link href="/app" className="rounded-full border border-line-strong px-4 py-2 transition-colors hover:bg-raised">Dashboard</Link>}
          </div>
        </div>
      </header>
      <Palette open={going} onOpenChange={setGoing} signedIn={inApp} />
      <main id="main" tabIndex={-1} className="flex-1 overflow-x-clip outline-none">
        {inApp ? <Suspense><PlatformApp path={path} NotFound={NotFound} /></Suspense> : PAGE[path]?.() ?? <NotFound />}
      </main>
      {!bare && <Footer />}
    </div>
  );
}

function Footer() {
  return (
    <footer className="overflow-hidden border-t border-line">
      <div className="shell pt-16">
        <div className="grid grid-cols-2 gap-10 text-sm md:grid-cols-4">
          {(["Product", "Learn", "Trust"] as const).map((group) => (
            <nav key={group} aria-label={group}>
              <h2 className="text-sm font-medium tracking-normal">{group}</h2>
              <ul className="mt-3">{PAGES.filter((p) => p.group === group).map((p) => (
                <li key={p.href}><Link href={p.href} className="inline-block py-1.5 text-soft hover:text-ink">{p.name}</Link></li>
              ))}
              {group === "Learn" && <li><a href={REPO} className="inline-block py-1.5 text-soft hover:text-ink">Source code</a></li>}</ul>
            </nav>
          ))}
          <p className="max-w-52 text-faint max-md:col-span-2 max-md:max-w-none">In the demo, the shop, its messages and its failures are simulated. Demo workspaces are deleted after 24 hours.</p>
        </div>
        <Wordmark className="mx-auto mt-16 w-full max-w-4xl" />
      </div>
    </footer>
  );
}

function NotFound() {
  return (
    <div className="shell py-32">
      <h1 className="text-5xl">This page doesn't exist.</h1>
      <p className="mt-5 max-w-md text-soft">The address may be mistyped, or the page was moved.</p>
      <p className="mt-6"><Link href="/" className="link">Go to the home page</Link></p>
    </div>
  );
}
