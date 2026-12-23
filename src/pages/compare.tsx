import { Heading } from "@/components/doc.tsx";
import { CHECKED_ON, COLUMNS, ROWS, SOURCES } from "@/lib/competitors.ts";
import { REPO } from "@/lib/pages.ts";
import { Link } from "@/lib/router.tsx";

const CHOICES = [
  ["Choose Svix", "to send webhooks to your own customers, with a portal where they manage their endpoints."],
  ["Choose Hookdeck", "to receive a lot of webhooks and filter or transform them with code."],
  ["Choose Hook0", "if hosting in France matters, or to run it on your own servers."],
  ["Choose Convoy", "to host everything yourself, with filters and circuit breaking."],
  ["Choose Relais", "if one app has to receive its events, and you want to know why they fail."],
];

export function Compare() {
  return (
    <div className="shell py-16 sm:py-24">
      <Heading lead={<>Relais is new and small. The others have been doing this for years, and do more. Here is what each one says about itself, read on {CHECKED_ON}.</>}>An honest comparison, including where we lose.</Heading>
      <ul className="mt-16 max-w-3xl border-t border-line">
        {CHOICES.map(([name, why]) => <li key={name} className="border-b border-line py-4 text-soft"><strong className={`font-medium ${name === "Choose Relais" ? "text-ok" : "text-ink"}`}>{name}</strong> {why}</li>)}
      </ul>
      <div className="mt-20 overflow-x-auto" tabIndex={0} role="region" aria-label="Comparison, scrollable">
        <table className="w-full min-w-[66rem] table-fixed text-left text-[0.9375rem]">
          <thead><tr className="border-b border-line-strong align-bottom">
            <th className="w-44 py-4 font-normal"><span className="sr-only">Subject</span></th>
            {COLUMNS.map((c) => <th key={c} scope="col" className={`px-4 py-4 text-lg font-medium ${c === "Relais" ? "bg-panel text-ok" : ""}`}>{c}</th>)}
          </tr></thead>
          <tbody>
            {ROWS.map(([subject, ...cells]) => (
              <tr key={subject} className="border-b border-line align-top">
                <th scope="row" className="py-4 pr-4 font-normal">{subject}</th>
                {cells.map((cell, i) => <td key={i} className={`px-4 py-4 ${i === 0 ? "bg-panel text-ink" : cell.startsWith("Not stated") ? "text-faint" : "text-soft"}`}>{cell}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-5 max-w-3xl text-sm text-faint">“Not stated” means the pages below don't say it. The product may still do it. Prices are in each company's own currency.</p>
      <section className="mt-20">
        <h2 className="text-3xl">Sources</h2>
        <div className="mt-8 grid gap-10 sm:grid-cols-2 lg:grid-cols-4">
          {SOURCES.map(([name, urls]) => <div key={name}><h3>{name}</h3><ul className="mt-2 text-sm">{urls.map((u) => <li key={u}><a href={u} rel="noreferrer" className="link inline-block py-1 break-all text-soft">{u.replace(/^https:\/\/(www\.)?/, "").replace(/\/$/, "")}</a></li>)}</ul></div>)}
        </div>
        <p className="mt-10 text-soft">Something wrong or out of date? <a href={`${REPO}/issues`} className="link text-ink">Tell us on GitHub</a>. See also <Link href="/use-cases" className="link text-ink">when not to use Relais</Link>.</p>
      </section>
    </div>
  );
}
