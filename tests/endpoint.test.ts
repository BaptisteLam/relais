import { expect, it } from "vitest";
import { checkEndpoint } from "../src/core/endpoint.ts";

const check = (url: string, local = false) => checkEndpoint(url, ["relais.example.dev", "relais.example.com"], local);

it.each([
  "", "api.example.com", "ftp://api.example.com", "http://api.example.com/", "https://api.example.com:8443/", "https://user:pw@api.example.com/",
  "https://127.0.0.1/", "https://2130706433/", "https://0x7f.1/", "https://[::1]/", "https://[::ffff:10.0.0.1]/", "https://169.254.169.254/latest",
  "https://localhost/", "https://localhost./", "https://a.localhost/", "https://db.internal/", "https://printer.local/", "https://intranet/",
  "https://relais.example.dev/api/v1/events", "https://RELAIS.example.dev./", "https://www.relais.example.com/", "http://localhost:4000/hook",
])("refuses %s", (url) => expect(check(url)).toHaveProperty("error"));

it("accepts a public address and keeps its query", () => {
  expect(check("https://api.example.com/hook?x=1#top")).toEqual({ url: "https://api.example.com/hook?x=1" });
  expect(check("https://api.example.com:443/hook")).toEqual({ url: "https://api.example.com/hook" });
});

it("allows plain localhost only in local mode", () => {
  expect(check("http://localhost:4000/hook", true)).toEqual({ url: "http://localhost:4000/hook" });
  expect(check("http://10.0.0.1/", true)).toHaveProperty("error");
});
