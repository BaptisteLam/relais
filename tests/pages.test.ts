import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { head } from "../scripts/pages.ts";
import { PAGES, tabTitle } from "../src/lib/pages.ts";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

it("gives every public page its own title, text and address", () => {
  const pages = PAGES.filter((p) => p.group !== "Account").map((p) => ({ p, out: head(html, p.href, tabTitle(p.href), p.text, true) }));
  for (const { p, out } of pages) {
    expect(out).toContain(`<link rel="canonical" href="https://relaishooks.com${p.href}" />`);
    expect(out.match(/<title>/g)).toHaveLength(1);
    if (p.href !== "/") expect(out).toContain(`<meta name="description" content="${p.text}" />`);
  }
  expect(new Set(pages.map(({ out }) => out.match(/<title>(.*?)</)![1])).size).toBe(pages.length);
});

it("keeps private and missing pages out of search engines", () => {
  const out = head(html, "/404", tabTitle("/404"), undefined, false);
  expect(out).toContain(`content="noindex"`);
  expect(out).not.toContain("canonical");
});
