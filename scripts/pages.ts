import type { Plugin } from "vite";
import { SITE } from "../src/core/site.ts";
import { PAGES, tabTitle, UNLISTED } from "../src/lib/pages.ts";

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/** Fills the page head for one address, so a shared link shows that page's own title and text. */
export function head(html: string, path: string, title: string, text: string | undefined, listed: boolean): string {
  const swap = (from: RegExp, to: string) => {
    if (!from.test(html)) throw new Error(`index.html has no ${from}`);
    html = html.replace(from, () => to);
  };
  swap(/<title>.*?<\/title>/, `<title>${escape(title)}</title>`);
  if (path !== "/") swap(/(?<=property="og:title" content=")[^"]*/, escape(title));
  if (text && path !== "/") {
    swap(/(?<=name="description" content=")[^"]*/, escape(text));
    swap(/(?<=property="og:description" content=")[^"]*/, escape(text));
  }
  const address = SITE + (path === "/" ? "/" : path);
  swap(/(?=\s*<\/head>)/, listed
    ? `\n    <link rel="canonical" href="${address}" />\n    <meta property="og:url" content="${address}" />`
    : `\n    <meta name="robots" content="noindex" />`);
  return html;
}

/** Writes one HTML file per page, the 404 page and the sitemap. */
export function pages(): Plugin {
  return {
    name: "relais-pages",
    apply: "build",
    enforce: "post",
    applyToEnvironment: (environment) => environment.name === "client",
    generateBundle(_, bundle) {
      const index = bundle["index.html"];
      if (index?.type !== "asset") return;
      const html = String(index.source);
      const emit = (fileName: string, source: string) => this.emitFile({ type: "asset", fileName, source });
      const listed = PAGES.filter((p) => p.group !== "Account");
      for (const p of listed) {
        const page = head(html, p.href, tabTitle(p.href), p.text, true);
        if (p.href === "/") index.source = page;
        else emit(`${p.href.slice(1)}.html`, page);
      }
      for (const path of ["/app", ...Object.keys(UNLISTED)]) emit(`${path.slice(1)}.html`, head(html, path, tabTitle(path), undefined, false));
      emit("404.html", head(html, "/404", tabTitle("/404"), undefined, false));
      emit("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${
        listed.map((p) => `  <url><loc>${SITE}${p.href}</loc></url>`).join("\n")}\n</urlset>\n`);
    },
  };
}
