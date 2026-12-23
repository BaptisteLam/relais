import { Facts, Heading, Part } from "@/components/doc.tsx";
import { PLANS } from "@/core/plans.ts";
import { REPO } from "@/lib/pages.ts";
import { Link } from "@/lib/router.tsx";

export function Terms() {
  return (
    <div className="shell py-16 sm:py-24">
      <Heading lead="Relais is a young service made by one person. By creating an account you accept what follows. Last changed on 24 December 2026.">The rules, in plain words.</Heading>
      <div className="mt-16">
        <Part id="service" title="The service">
          <Facts wide rows={[
            ["What it does", "Relais stores the events you send, delivers them to your endpoint, tries again when that fails, and suggests a cause."],
            ["No guarantee", <>There is no uptime guarantee. Keep your own copy of anything you can't lose. <Link href="/reliability" className="link text-ink">Diagnoses can be wrong</Link>: you decide whether to apply a fix.</>],
            ["Changes", "Features can change. If the service has to stop, the site will say so first, so you have time to move your webhooks."],
          ]} />
        </Part>
        <Part id="paying" title="Paying">
          <Facts wide rows={[
            ["Test mode", "Paid plans are in test mode. No real card is charged, and nothing on this site is a sale."],
            ["Prices shown", `Pro is €${PLANS.pro.price} and Team €${PLANS.team.price} a month. Before real payments open, this page will give the terms of sale, and nobody will be moved to a paid plan without choosing it.`],
          ]} />
        </Part>
        <Part id="you" title="What we ask of you">
          <Facts wide rows={[
            ["Your endpoints only", "Send events to servers you run or are allowed to use."],
            ["Nothing harmful", "No illegal content, no spam, no attacks, no attempt to get around the limits or reach other people's data."],
            ["No sensitive data", "Don't send health data, card numbers or passwords in events. Relais isn't certified for them."],
            ["Your keys", "Keep them secret, and revoke any that leaks. What is sent with your key counts as sent by you."],
          ]} />
          <p className="mt-6 text-soft">An account that breaks these rules can be suspended or closed.</p>
        </Part>
        <Part id="yours" title="Your data">
          <p className="text-soft">Your events stay yours. They are used to run the service and nothing else. The <Link href="/privacy" className="link text-ink">privacy page</Link> lists what is kept and for how long. You can delete your account at any time.</p>
        </Part>
        <Part id="liability" title="Liability and law">
          <p className="text-soft">The service is provided as it is, free of charge while payments are in test mode. As far as the law allows, its author isn't liable for lost events or lost business. Nothing here removes the rights the law gives you as a consumer. French law applies.</p>
        </Part>
        <Part id="legal" title="Legal notice">
          <Facts wide rows={[
            ["Publisher", <>A private individual, not a company, reached through <a href={`${REPO}/issues`} className="link text-ink">GitHub</a>.</>],
            ["Host", "Cloudflare, Inc., 101 Townsend Street, San Francisco, CA 94107, United States. Phone: +1 888 993 5273."],
          ]} />
        </Part>
      </div>
    </div>
  );
}
