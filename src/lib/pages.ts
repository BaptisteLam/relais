export interface Page { href: string; name: string; about: string; title?: string; group: "Product" | "Learn" | "Trust" | "Account" }

/** Every public page, once: the header, the footer, the search and the tab titles all read this list. */
export const PAGES: Page[] = [
  { href: "/", name: "Home", about: "What Relais does", title: "Relais: the webhook relay you can break", group: "Product" },
  { href: "/console", name: "Demo", about: "Break a relay, no account needed", group: "Product" },
  { href: "/use-cases", name: "Use cases", about: "Six jobs it does, and three it doesn't", group: "Product" },
  { href: "/pricing", name: "Pricing", about: "Free, Pro and Team", group: "Product" },
  { href: "/docs", name: "Docs", about: "Send, receive and verify events", title: "Documentation", group: "Learn" },
  { href: "/docs/mcp", name: "MCP server", about: "Let an AI agent investigate", title: "Connect an AI agent", group: "Learn" },
  { href: "/compare", name: "Compare", about: "Next to Svix, Hookdeck, Hook0 and Convoy", group: "Learn" },
  { href: "/reliability", name: "Reliability", about: "How often the diagnosis is right", title: "How often the diagnosis is right", group: "Trust" },
  { href: "/security", name: "Security", about: "Protections, and what's missing", group: "Trust" },
  { href: "/privacy", name: "Privacy", about: "What is stored, where and for how long", group: "Trust" },
  { href: "/status", name: "Status", about: "Measured every five minutes", group: "Trust" },
  { href: "/app", name: "Projects", about: "Your dashboard", group: "Account" },
  { href: "/app/team", name: "Team", about: "Invite people", group: "Account" },
  { href: "/app/billing", name: "Billing", about: "Plan and invoices", group: "Account" },
  { href: "/app/account", name: "Account", about: "Profile, usage and agent tokens", group: "Account" },
];
export const REPO = "https://github.com/BaptisteLam/relais";
