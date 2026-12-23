import { useEffect } from "react";
import { Link, usePath } from "@/lib/router.tsx";
import { useWorkspace } from "@/lib/use-workspace.ts";
import { PlatformApp } from "@/pages/app/index.tsx";
import { Login } from "@/pages/app/login.tsx";
import { Console } from "@/pages/console.tsx";
import { McpDocs } from "@/pages/docs-mcp.tsx";
import { Home } from "@/pages/home.tsx";
import { Join } from "@/pages/join.tsx";
import { Pricing } from "@/pages/pricing.tsx";
import { Reliability } from "@/pages/reliability.tsx";

const PUBLIC_NAV = [["/console", "Demo"], ["/reliability", "Reliability"], ["/docs/mcp", "MCP"], ["/pricing", "Pricing"], ["/app", "Dashboard"]] as const;
const APP_NAV = [["/app", "Projects"], ["/app/team", "Team"], ["/app/billing", "Billing"], ["/app/account", "Account"]] as const;
const TITLES: Record<string, string> = {
  "/": "Relais: the webhook relay you can break",
  "/console": "Demo | Relais",
  "/login": "Sign in | Relais",
  "/app": "Projects | Relais",
  "/app/billing": "Billing | Relais",
  "/app/team": "Team | Relais",
  "/pricing": "Pricing | Relais",
  "/docs/mcp": "Connect an AI agent | Relais",
  "/join": "Join a team | Relais",
  "/app/account": "Account | Relais",
  "/reliability": "How often the diagnosis is right | Relais",
};

export function App() {
  const path = usePath();
  const inApp = path === "/app" || path.startsWith("/app/");
  const workspace = useWorkspace(!inApp);
  useEffect(() => { document.title = TITLES[path] ?? (inApp ? "Project | Relais" : "Page not found | Relais"); }, [path, inApp]);

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-10 border-b border-line bg-ground/90 backdrop-blur">
        <div className="shell flex h-16 items-center gap-6">
          <Link href="/" className="flex shrink-0 items-center gap-2.5 text-lg font-medium tracking-tight">
            <img src="/icon.svg" alt="" className="size-7" /><span className="max-sm:sr-only">Relais</span>
          </Link>
          <nav aria-label="Main" className="ml-auto flex gap-4 text-sm sm:gap-5">
            {(inApp ? APP_NAV : PUBLIC_NAV).map(([href, name]) => (
              <Link key={href} href={href} aria-current={path === href ? "page" : undefined}
                className={`py-2 text-soft transition-colors hover:text-ink aria-[current=page]:text-ink ${href === "/docs/mcp" ? "max-sm:hidden" : ""}`}>{name}</Link>
            ))}
          </nav>
        </div>
      </header>
      <main className="flex-1 overflow-x-clip">
        {path === "/" ? <Home {...workspace} /> : path === "/console" ? <Console {...workspace} />
          : path === "/reliability" ? <Reliability /> : path === "/login" ? <Login />
          : path === "/pricing" ? <Pricing /> : path === "/docs/mcp" ? <McpDocs /> : path === "/join" ? <Join />
          : inApp ? <PlatformApp path={path} NotFound={NotFound} /> : <NotFound />}
      </main>
      {!inApp && path !== "/login" && path !== "/join" && (
        <footer className="border-t border-line">
          <div className="shell flex flex-wrap justify-between gap-x-8 gap-y-2 py-8 text-sm text-faint">
            <p>In the demo, the shop, its events and its failures are simulated.</p>
            <p>Demo workspaces are deleted after 24 hours.</p>
            <Link href="/docs/mcp" className="underline underline-offset-4 hover:text-ink sm:hidden">Connect an AI agent (MCP)</Link>
          </div>
        </footer>
      )}
    </div>
  );
}

function NotFound() {
  return (
    <div className="shell py-32">
      <h1 className="text-5xl">This page doesn't exist.</h1>
      <p className="mt-5"><Link href="/" className="underline underline-offset-4">Go to the home page</Link></p>
    </div>
  );
}
