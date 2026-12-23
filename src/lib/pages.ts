export interface Page { href: string; name: string; about: string; title?: string; text?: string; group: "Product" | "Learn" | "Trust" | "Account" }

/** Every public page, once: the header, the footer, the search, the tab titles, the page heads and the sitemap all read this list. */
export const PAGES: Page[] = [
  { href: "/", name: "Home", about: "What Relais does", title: "Relais: the webhook relay you can break", group: "Product" },
  { href: "/console", name: "Demo", about: "Break a relay, no account needed", text: "Send 100 messages, cut the wire or break the other side, and watch nothing get lost. No account needed.", group: "Product" },
  { href: "/use-cases", name: "Use cases", about: "Six jobs it does, and three it doesn't", text: "Payments, orders, internal events: six jobs a webhook relay does well, and three where you need something else.", group: "Product" },
  { href: "/pricing", name: "Pricing", about: "Free, Pro and Team", text: "Free for 10,000 events a month. Pro at €19 and Team at €59 add volume, history and people. Retries are never billed.", group: "Product" },
  { href: "/docs", name: "Docs", about: "Send, receive and verify events", title: "Documentation", text: "Send your first event, receive it, check its signature and understand retries. With code to copy.", group: "Learn" },
  { href: "/docs/mcp", name: "MCP server", about: "Let an AI agent investigate", title: "Connect an AI agent", text: "Connect your AI agent to Relais. It can investigate failed deliveries and suggest a fix. Only a person can apply it.", group: "Learn" },
  { href: "/compare", name: "Compare", about: "Next to Svix, Hookdeck, Hook0 and Convoy", text: "Relais next to Svix, Hookdeck, Hook0 and Convoy, with sources, including when to choose one of them instead.", group: "Learn" },
  { href: "/reliability", name: "Reliability", about: "How often the diagnosis is right", title: "How often the diagnosis is right", text: "How often Relais finds the right cause of a failure, measured on cases it had never seen. Every mistake is shown.", group: "Trust" },
  { href: "/security", name: "Security", about: "Protections, and what's missing", text: "What protects your messages in Relais, how attacks through a relay are stopped, and what is still missing.", group: "Trust" },
  { href: "/privacy", name: "Privacy", about: "What is stored, where and for how long", text: "No ads, no analytics, no tracking cookies. Everything Relais stores, why, and for how long.", group: "Trust" },
  { href: "/terms", name: "Terms", about: "The rules, and the legal notice", title: "Terms and legal notice", text: "The rules for using Relais in plain words, what test mode means for payments, and the legal notice.", group: "Trust" },
  { href: "/status", name: "Status", about: "Measured every five minutes", text: "Relais checks itself every five minutes by delivering a real event. See what was measured over 30 days.", group: "Trust" },
  { href: "/app", name: "Projects", about: "Your dashboard", group: "Account" },
  { href: "/app/team", name: "Team", about: "Invite people", group: "Account" },
  { href: "/app/billing", name: "Billing", about: "Plan and invoices", group: "Account" },
  { href: "/app/account", name: "Account", about: "Profile, usage and agent tokens", group: "Account" },
];
export const REPO = "https://github.com/BaptisteLam/relais";
/** Pages that no menu lists, with their tab titles. */
export const UNLISTED: Record<string, string> = { "/login": "Sign in", "/join": "Join a team" };

export function tabTitle(path: string): string {
  const known = PAGES.find((p) => p.href === path);
  if (path === "/") return known!.title!;
  return `${known?.title ?? known?.name ?? UNLISTED[path] ?? (path.startsWith("/app/") ? "Project" : "Page not found")} | Relais`;
}
