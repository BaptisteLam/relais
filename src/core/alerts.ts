export type AlertKind = "slack" | "discord";
export interface AlertTarget { kind: AlertKind; url: string; name: string; link: string }
export type Notice = { kind: "failing"; count: number } | { kind: "recovered"; attention: number } | { kind: "test" };

const HOSTS: Record<string, { kind: AlertKind; path: RegExp }> = {
  "hooks.slack.com": { kind: "slack", path: /^\/(services|workflows|triggers)\/.+/ },
  "discord.com": { kind: "discord", path: /^\/api\/webhooks\/\d+\/[\w-]+$/ },
  "discordapp.com": { kind: "discord", path: /^\/api\/webhooks\/\d+\/[\w-]+$/ },
};

/** Only two services are allowed, so an alert can't be turned into requests to someone else's server. */
export function checkAlertUrl(input: string, local: boolean): { kind: AlertKind; url: string } | { error: string } {
  const error = "Paste an incoming webhook address from Slack (hooks.slack.com) or Discord (discord.com/api/webhooks).";
  if (input.length > 500 || !URL.canParse(input)) return { error };
  const url = new URL(input);
  if (local && url.protocol === "http:" && url.hostname === "localhost") return { kind: "slack", url: url.href };
  const host = HOSTS[url.hostname];
  if (!host || url.protocol !== "https:" || url.port || url.username || url.password || !host.path.test(url.pathname)) return { error };
  return { kind: host.kind, url: url.href };
}

const events = (n: number) => `${n.toLocaleString("en")} event${n === 1 ? "" : "s"}`;

function words(notice: Notice): string {
  if (notice.kind === "test") return "This is a test. You'll get a message here when deliveries start failing, and another when they recover.";
  if (notice.kind === "failing") return `Deliveries are failing. ${events(notice.count)} waiting for another try. Nothing is lost.`;
  return notice.attention ? `Retries are over. ${events(notice.attention)} set aside: fix the endpoint, then send them again.` : "Deliveries have recovered. Every retry went through.";
}

/** Counts and the project's name only, never anything from an event or from the endpoint's replies. */
export function alertBody(target: AlertTarget, notice: Notice): string {
  if (target.kind === "discord") {
    return JSON.stringify({ content: `**${target.name.replace(/[*_`~|<>@\\]/g, "")}** ${words(notice)} ${target.link}`, allowed_mentions: { parse: [] } });
  }
  const name = target.name.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("*", "");
  return JSON.stringify({ text: `*${name}* ${words(notice)} <${target.link}|Open the project>` });
}
