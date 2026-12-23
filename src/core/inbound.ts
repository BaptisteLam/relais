const TYPE = /^[\w.-]{1,100}$/;
const text = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);

/**
 * Turns a webhook from another service into a Relais event. The type and the id come from where each service puts them,
 * so a webhook the service sends twice is stored once.
 */
export function readInbound(headers: Headers, body: Record<string, unknown>): { type: string; key: string | null } {
  const github = headers.get("x-github-event");
  const shopify = headers.get("x-shopify-topic");
  let type = "webhook.received";
  let key: string | null = null;
  if (github) {
    const action = text(body["action"]);
    type = `github.${github}${action ? `.${action}` : ""}`;
    key = headers.get("x-github-delivery");
  } else if (shopify) {
    type = `shopify.${shopify.replaceAll("/", ".")}`;
    key = headers.get("x-shopify-webhook-id");
  } else {
    // Stripe puts its id in the body. Services that follow Standard Webhooks send a header.
    type = text(body["type"]) ?? text(body["event"]) ?? type;
    key = headers.get("webhook-id") ?? headers.get("svix-id") ?? (body["object"] === "event" ? text(body["id"]) : null);
  }
  return { type: TYPE.test(type) ? type : "webhook.received", key: key && key.length <= 180 ? `in:${key}` : null };
}
