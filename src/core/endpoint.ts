const PRIVATE_SUFFIXES = ["localhost", "local", "internal", "lan", "home", "corp", "test", "invalid", "onion", "home.arpa"];

/**
 * Refuses addresses that could turn the relay against private services.
 * Cloudflare also blocks names that resolve to private ranges, which can't be known from the text alone.
 */
export function checkEndpoint(input: string, ownHosts: readonly string[], local: boolean): { url: string } | { error: string } {
  if (input.length > 2000 || !URL.canParse(input)) return { error: "Enter a full address, such as https://api.example.com/webhooks." };
  const url = new URL(input);
  url.hash = "";
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (local && url.protocol === "http:" && host === "localhost") return { url: url.href };
  if (url.protocol !== "https:") return { error: "The address must start with https://." };
  if (url.username || url.password) return { error: "Remove the user name and password from the address." };
  if (url.port) return { error: "Use the standard HTTPS port, 443." };
  if (host.startsWith("[") || /^[\d.]+$/.test(host)) return { error: "Use a domain name, not an IP address." };
  if (!host.includes(".") || PRIVATE_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`))) {
    return { error: "This address isn't reachable from the internet." };
  }
  if (ownHosts.some((own) => host === own || host.endsWith(`.${own}`))) return { error: "Relais can't deliver to itself." };
  return { url: url.href };
}
