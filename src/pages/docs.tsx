import { useEffect } from "react";
import { Facts, Heading } from "@/components/doc.tsx";
import { CodeTabs } from "@/components/tabs.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Code } from "@/components/ui/copy.tsx";
import { Link } from "@/lib/router.tsx";
import { HANDLER, sendSnippet, VERIFY_NODE } from "@/lib/snippets.ts";

const SECTIONS = [["start", "Quick start"], ["send", "Send an event"], ["receive", "Receive an event"], ["verify", "Verify the signature"], ["services", "Stripe, GitHub, Shopify"],
  ["delivery", "Retries and delivery"], ["alerts", "Alerts"], ["diagnosis", "Diagnosis"], ["errors", "Errors and limits"]] as const;
const C = ({ children }: { children: string }) => <code className="rounded bg-raised px-1.5 py-0.5 font-mono text-[0.85em] text-ink">{children}</code>;

function Block({ id, children }: { id: (typeof SECTIONS)[number][0]; children: React.ReactNode }) {
  return <section id={id} className="scroll-mt-20 border-t border-line py-14 first:border-0 first:pt-0"><h2 className="text-3xl">{SECTIONS.find(([s]) => s === id)![1]}</h2><div className="mt-6 grid min-w-0 gap-5 text-soft [&_strong]:font-medium [&_strong]:text-ink">{children}</div></section>;
}

export function Docs() {
  const origin = window.location.origin;
  // The page is drawn after the browser looked for the anchor.
  useEffect(() => { document.getElementById(window.location.hash.slice(1))?.scrollIntoView(); }, []);
  return (
    <div className="shell py-16 sm:py-24">
      <Heading lead="Your app sends an event to Relais. Relais stores it, then delivers it to your endpoint until it gets through.">From nothing to a first delivery.</Heading>
      <div className="mt-16 grid gap-x-16 gap-y-10 lg:grid-cols-[13rem_minmax(0,1fr)]">
        <nav aria-label="On this page" className="self-start max-lg:border-y max-lg:border-line max-lg:py-4 lg:sticky lg:top-24">
          <ul className="text-sm max-lg:columns-2">{SECTIONS.map(([id, name]) => <li key={id}><a href={`#${id}`} className="inline-block py-1.5 text-soft hover:text-ink">{name}</a></li>)}
            <li><Link href="/docs/mcp" className="inline-block py-1.5 text-soft hover:text-ink">MCP server</Link></li></ul>
        </nav>
        <div className="min-w-0 max-w-3xl">
          <Block id="start">
            <ol className="grid gap-4">
              <li><strong>1. Create a project.</strong> Sign in with GitHub. The free plan needs no card.</li>
              <li><strong>2. Add your endpoint.</strong> The public HTTPS address of your app that will receive events.</li>
              <li><strong>3. Prove it's yours.</strong> Relais sends a code, your endpoint sends it back. The handler below does it.</li>
              <li><strong>4. Create an API key and send an event.</strong> It appears on your board within a second.</li>
            </ol>
            <div><Button asChild><Link href="/app">Create a project</Link></Button></div>
          </Block>
          <Block id="send">
            <p>One POST request. <C>type</C> names what happened, <C>data</C> is any JSON object.</p>
            <CodeTabs code={sendSnippet(origin)} label="Copy the request" />
            <p>Relais answers <C>202</C> with the event's id once it is stored:</p>
            <Code text={`{ "id": "evt_4f0c…", "duplicate": false }`} label="Copy the answer" />
            <p><strong>Idempotency-Key</strong> is optional but wise. If your app sends the same key again, even at the same moment, Relais returns the first event instead of storing a second one. Keys are remembered for as long as the event is.</p>
          </Block>
          <Block id="receive">
            <p>Relais sends a POST request with this body. Any answer from 200 to 299 means “received”.</p>
            <Code text={`{\n  "type": "order.paid",\n  "timestamp": "2026-12-23T22:10:04.512Z",\n  "data": { "order": 1042 }\n}`} label="Copy the body" />
            <Code text={HANDLER} label="Copy the handler" />
            <p><strong>Answer first, work later.</strong> Relais waits 10 seconds. If the work is long, put it in a queue and answer at once.</p>
            <p><strong>Expect a second copy now and then.</strong> If your answer is lost on the way, Relais sends the event again. The <C>webhook-id</C> header stays the same: remember the ones you've handled.</p>
          </Block>
          <Block id="verify">
            <p>Anyone can send a request to a public address. The signature proves it comes from Relais. It follows <a href="https://www.standardwebhooks.com" className="link text-ink">Standard Webhooks</a>, so its libraries work as they are. Without a library:</p>
            <Code text={VERIFY_NODE} label="Copy the function" />
            <Facts rows={[["webhook-id", "The event's id. The same on every retry."], ["webhook-timestamp", "When this try was sent, in seconds."], ["webhook-signature", "One signature, or two during the 24 hours after you replace the secret."]]} />
          </Block>
          <Block id="services">
            <p>These services can't add an API key to their requests. Give them an address that contains one:</p>
            <Code text={`${origin}/api/v1/in/YOUR_API_KEY`} label="Copy the address" />
            <Facts rows={[
              ["Stripe", <>In Stripe's webhook settings, add an endpoint. The type stays Stripe's: <C>invoice.paid</C></>],
              ["GitHub", <>In the repository's settings, Webhooks, with the content type <C>application/json</C>. The type becomes <C>github.push</C> or <C>github.pull_request.opened</C></>],
              ["Shopify", <>In the admin's settings, Notifications, Webhooks, in JSON. The type becomes <C>shopify.orders.paid</C></>],
              ["Others", <>Any JSON object is accepted. If it has no <C>type</C>, it's named <C>webhook.received</C></>],
            ]} />
            <p>The original message is in <C>data</C>, untouched. A webhook the service sends twice is stored once. Your endpoint checks Relais's signature instead of the service's.</p>
            <p><strong>Create one key per service.</strong> The address is a secret. If it leaks, someone could send you false events: revoke that key and paste a new address.</p>
          </Block>
          <Block id="delivery">
            <p>A failed event is tried again after 5 seconds, 30 seconds, 2, 10 and 30 minutes, then 1, 2, 4, 8 and 8 hours. Each wait varies by 10%, so an outage doesn't end in a stampede. After the last try, the event is set aside. You can send it again from the project page.</p>
            <Facts rows={[
              ["Failure", "Any answer outside 200 to 299, a redirect, or no answer in time."],
              ["Order", "Not guaranteed. A retried event arrives after newer ones. Use the timestamp if order matters."],
              ["Copies", "At least one delivery, rarely two."],
              ["History", "Delivered and set-aside events are deleted after 3, 30 or 90 days, depending on your plan. Send set-aside ones again before then."],
              ["New address", "Changing the endpoint holds everything until the new one is verified."],
            ]} />
          </Block>
          <Block id="alerts">
            <p>In your project's settings, paste an incoming webhook address from Slack or Discord. You get one message when an event has failed three times, about three minutes in, and one when nothing is being retried any more.</p>
            <p>The message holds your project's name and counts. It is sent once: if Slack itself is down, it's lost, and the settings page says so.</p>
          </Block>
          <Block id="diagnosis">
            <p>After three failed tries in 24 hours, <strong>Find the cause</strong> reads the delivery log and names one of nine causes, or “undetermined”. It cites the tries it relied on, and may suggest one change. You apply it, and can undo it.</p>
            <p>It never sees the body of your events. It does see the start of what your endpoint replies. It can be wrong: <Link href="/reliability" className="link text-ink">here is how often</Link>.</p>
          </Block>
          <Block id="errors">
            <Facts rows={[
              [<C>400</C>, "The JSON is invalid, or type or data is missing. The message says which."],
              [<C>401</C>, "The key is missing, wrong or revoked."],
              [<C>413</C>, "The event is larger than 256 KB."],
              [<C>429</C>, "More than 300 events in ten seconds for one project, or your plan's month is used up. With Retry-After, wait that long. Without it, the month is over."],
              [<C>503</C>, "The server is restarting. The event may not be stored: send it again with the same idempotency key."],
              [<C>507</C>, "The project holds 1 GB of events."],
            ]} />
            <p>Retry 429 with Retry-After, 503 and lost connections. The others need a change on your side.</p>
          </Block>
        </div>
      </div>
    </div>
  );
}
