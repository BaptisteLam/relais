import { Facts, Heading, Part } from "@/components/doc.tsx";
import { REPO } from "@/lib/pages.ts";
import { Link } from "@/lib/router.tsx";

export function Security() {
  return (
    <div className="shell py-16 sm:py-24">
      <Heading lead="A relay holds other people's messages and sends requests on their behalf. Both can go wrong. This page says what protects you, and what doesn't exist yet.">What we protect, and what's missing.</Heading>
      <div className="mt-16">
        <Part id="messages" title="Your messages">
          <Facts wide rows={[
            ["Stored before the answer", "“Received” is only sent once the event is on disk."],
            ["Kept apart", "Each project has its own database. A project you can't access answers exactly like one that doesn't exist."],
            ["Signed", "Every delivery carries an HMAC-SHA256 signature and a time, in the Standard Webhooks format. When you replace the secret, both work for 24 hours."],
            ["Never read by the AI", "A diagnosis sees each try's type, size, time, status and the start of your endpoint's reply. Not the event's body."],
          ]} />
        </Part>
        <Part id="abuse" title="Attacks through Relais">
          <Facts wide rows={[
            ["Your endpoint must agree", "It has to return a random code before the first delivery, so Relais can't be pointed at someone else's server."],
            ["Public addresses only", "HTTPS on port 443. IP addresses, local names and Relais itself are refused. Redirects are never followed."],
            ["Limited replies", "Relais reads 2 KB of an answer at most, then hangs up."],
            ["Orders hidden in replies", "An endpoint's error text can try to give the AI instructions. The model can only pick one cause from a fixed list and cite tries that exist. A person applies the fix."],
          ]} />
        </Part>
        <Part id="access" title="Access">
          <Facts wide rows={[
            ["Sign-in", "Through GitHub, asking only for your profile and email address. We never see a password."],
            ["Keys and tokens", "Shown once. Only a SHA-256 fingerprint is kept."],
            ["Signing secrets and event bodies", "Stored in a form Relais can read, because it has to sign and send them. Anyone with access to the project can show its secret."],
            ["AI agents", <>Their token opens the <Link href="/docs/mcp" className="link text-ink">MCP server</Link> only, and no tool there applies a change.</>],
            ["Addresses for other services", "The address you paste in Stripe or GitHub contains a key. Whoever has it can send events to your project, and nothing else. It can also appear in our technical logs for a few days. Use one key per service, so you can revoke it alone."],
          ]} />
        </Part>
        <Part id="missing" title="What's missing">
          <Facts wide rows={[
            ["Certification", "No SOC 2, ISO 27001 or HIPAA."],
            ["Independent audit", "Nobody outside the project has tested its security."],
            ["Uptime guarantee", <>None. The <Link href="/status" className="link text-ink">status page</Link> shows what was measured.</>],
            ["Choice of region", "Data sits on Cloudflare's network. You can't yet choose the country."],
            ["Signatures from other services", "Relais doesn't check Stripe's or GitHub's own signature. The secret address is what protects you."],
            ["Second person", "Relais is made by one person. There is no team on call."],
          ]} />
        </Part>
        <Part id="report" title="Report a problem">
          <p className="text-soft">Please report a vulnerability privately with <a href={`${REPO}/security`} className="link text-ink">GitHub's security tab</a>, not in a public issue. The <a href={REPO} className="link text-ink">code is open</a>, tests included.</p>
        </Part>
      </div>
    </div>
  );
}
