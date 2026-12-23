import { Facts, Heading, Part } from "@/components/doc.tsx";
import { REPO } from "@/lib/pages.ts";

export function Privacy() {
  return (
    <div className="shell py-16 sm:py-24">
      <Heading lead="No advertising, no analytics and no tracking cookies. This is everything Relais keeps, and why.">What we know about you.</Heading>
      <div className="mt-16">
        <Part id="stored" title="What is stored">
          <Facts wide rows={[
            ["Your GitHub profile", "Name, user name, picture and email address. Kept until you delete your account."],
            ["Your events", "Their content and their delivery tries, for as long as your plan's history: 3, 30 or 90 days. An event still being retried is kept until it's settled."],
            ["Your usage", "The number of events and diagnoses each month, to apply your plan."],
            ["Your address for alerts", "The Slack or Discord address you add, until you remove it."],
            ["The demo", "Simulated messages in a workspace deleted after 24 hours. Your browser remembers its number."],
            ["Request logs", "Cloudflare keeps technical logs of requests for a few days, to find faults."],
          ]} />
        </Part>
        <Part id="cookies" title="Cookies">
          <p className="text-soft">Two, both needed to sign in: one for ten minutes while GitHub confirms who you are, one that keeps you signed in for 30 days.</p>
        </Part>
        <Part id="others" title="Who else sees data">
          <Facts wide rows={[
            ["Cloudflare", "Hosts everything: the site, the databases and the open AI model. Its documentation says prompts aren't kept or used for training, apart from legal and safety exceptions."],
            ["GitHub", "Confirms your identity."],
            ["Stripe", "Handles payments. Relais never sees a card number."],
            ["Slack or Discord", "Receives your project's name and counts, if you turn alerts on. Never an event's content."],
          ]} />
        </Part>
        <Part id="delete" title="Delete it">
          <p className="text-soft">Deleting a project removes its events and keys at once. Deleting your account removes everything above. Cloudflare's recovery copies can keep it for up to 30 more days, and Stripe keeps past invoices.</p>
          <p className="mt-4 text-soft">A question? <a href={`${REPO}/issues`} className="link text-ink">Ask on GitHub</a>, without personal details: issues are public.</p>
        </Part>
      </div>
    </div>
  );
}
