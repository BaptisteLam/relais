export type Language = "curl" | "node" | "python";
export const LANGUAGES: [Language, string][] = [["curl", "curl"], ["node", "Node"], ["python", "Python"]];

export const sendSnippet = (origin: string, key = "YOUR_API_KEY"): Record<Language, string> => ({
  curl: `curl ${origin}/api/v1/events \\
  -H "Authorization: Bearer ${key}" \\
  -H "Idempotency-Key: order-1042" \\
  -d '{"type": "order.paid", "data": {"order": 1042}}'`,
  node: `const response = await fetch("${origin}/api/v1/events", {
  method: "POST",
  headers: {
    Authorization: \`Bearer \${process.env.RELAIS_API_KEY}\`,
    "Idempotency-Key": "order-1042",
  },
  body: JSON.stringify({ type: "order.paid", data: { order: 1042 } }),
});
if (!response.ok) throw new Error((await response.json()).error);`,
  python: `import os, requests

response = requests.post(
    "${origin}/api/v1/events",
    headers={
        "Authorization": f"Bearer {os.environ['RELAIS_API_KEY']}",
        "Idempotency-Key": "order-1042",
    },
    json={"type": "order.paid", "data": {"order": 1042}},
    timeout=10,
)
response.raise_for_status()`,
});

export const VERIFY_NODE = `import { createHmac, timingSafeEqual } from "node:crypto";

// secret: the whsec_… value from your project's settings.
// body: the raw text of the request, before JSON.parse.
export function isFromRelais(secret, headers, body) {
  const id = headers.get("webhook-id");
  const timestamp = headers.get("webhook-timestamp");
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const key = Buffer.from(secret.slice("whsec_".length), "base64");
  const expected = createHmac("sha256", key).update(\`\${id}.\${timestamp}.\${body}\`).digest();
  // Two signatures are sent for 24 hours after you replace the secret.
  return (headers.get("webhook-signature") ?? "").split(" ").some((part) => {
    const given = Buffer.from(part.slice("v1,".length), "base64");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}`;

export const HANDLER = `// Node, Cloudflare Workers, Next.js, Hono, Bun…
export async function POST(request) {
  const event = await request.json();
  if (event.type === "relais.verification") {
    return new Response(event.data.challenge);
  }
  // Verify the webhook-signature header, then handle the event.
  return new Response("ok");
}`;
