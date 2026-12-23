/** Read on each company's own pages on this date. "Not stated" means the pages listed in `sources` don't say it. */
export const CHECKED_ON = "23 December 2026";
export const COLUMNS = ["Relais", "Svix", "Hookdeck", "Hook0", "Convoy"] as const;
export const ROWS: [string, ...string[]][] = [
  ["Free plan", "10,000 events a month, 3 days of history", "50,000 messages a month, 7 days", "10,000 events, 3 days", "100 events a day, 7 days", "Self-hosted: one user, two projects"],
  ["First paid plan", "€19 a month, 100,000 events, 30 days", "From $20 a month, 50,000 messages, 30 days", "From $39 a month, 10,000 events, 7 days", "€59 a month before tax, 30,000 events a day, 14 days", "$999 a month, self-hosted"],
  ["Automatic retries", "10 over about 24 hours", "7 over about 28 hours", "Up to 50, set per connection", "From 3 seconds to 10 hours apart", "Constant or exponential"],
  ["Names the cause of a failure", "Yes, with the tries that show it", "Not stated", "Issues and alerts. No diagnosis stated", "Guided prompt for an agent", "Not stated"],
  ["Accuracy of the diagnosis", "Published, with every mistake", "Not stated", "Not stated", "Not stated", "Not stated"],
  ["MCP server for AI agents", "Yes. It can suggest a change, never apply one", "Not stated", "Yes. Read-only by default, writing is optional", "Yes. 13 tools read, 10 write. Read-only mode available", "Not stated"],
  ["Many endpoints, portal for your customers", "No", "Yes", "Yes, with Outpost", "Yes", "Yes"],
  ["Transform events with code", "No", "Yes", "Yes", "Not stated", "Yes"],
  ["Uptime guarantee", "None", "99.9% from the first paid plan", "99.999% from $499 a month", "99.9% on its home page. Plans list a custom one for Enterprise", "99.999% on its home page"],
  ["SOC 2", "No", "Report from the Professional plan", "Type 2, on all plans", "Not stated for Hook0 itself", "Stated on its home page"],
  ["Source code", "MIT", "Server under MIT", "Outpost under Apache 2.0", "SSPL", "Elastic License 2.0"],
];
export const SOURCES: [string, string[]][] = [
  ["Svix", ["https://www.svix.com/pricing/", "https://docs.svix.com/retries", "https://github.com/svix/svix-webhooks"]],
  ["Hookdeck", ["https://hookdeck.com/pricing", "https://hookdeck.com/docs/retries", "https://hookdeck.com/docs/mcp", "https://github.com/hookdeck/outpost"]],
  ["Hook0", ["https://www.hook0.com/", "https://www.hook0.com/pricing", "https://documentation.hook0.com/concepts/request-attempts", "https://documentation.hook0.com/reference/mcp"]],
  ["Convoy", ["https://www.getconvoy.io/", "https://www.getconvoy.io/pricing", "https://github.com/frain-dev/convoy"]],
];
