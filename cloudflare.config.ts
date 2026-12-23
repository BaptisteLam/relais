import { bindings, defineConfig, exports } from "cf/config";
import * as entrypoint from "./worker/index.ts" with { type: "cf-worker" };

export default defineConfig(({ mode }) => ({
  worker: {
    name: "relais",
    compatibilityDate: "2026-12-01",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint,
    observability: { enabled: true },
    domains: ["relaishooks.com", "www.relaishooks.com"],
    // Stays on: webhooks already point to it.
    workersDev: true,
    // Built sites have one HTML file per page and a real 404. `vite dev` has a single page.
    assets: mode === "development"
      ? { notFoundHandling: "single-page-application", runWorkerFirst: ["/api/*", "/mcp"] }
      : { notFoundHandling: "404-page", runWorkerFirst: ["/*", "!/assets/*"] },
    env: {
      ASSETS: bindings.assets(),
      // GitHub sends people back to one address only, so every sign-in starts from it.
      SIGN_IN_ORIGIN: bindings.text("https://relais.baptiste-trinitystudio.workers.dev"),
      // A Workers AI model, a Claude model (needs ANTHROPIC_API_KEY), or empty for the rules alone.
      // Local runs use the rules unless asked, so tests cost nothing and always answer the same.
      DIAGNOSIS_MODEL: bindings.text(mode === "development" ? process.env.DIAGNOSIS_MODEL ?? "" : "@cf/openai/gpt-oss-120b"),
      AI: bindings.ai({ dev: { remote: true } }),
      // Cloudflare gives 10,000 neurons a day. Stopping below keeps the diagnosis free, on a paid plan too.
      DAILY_NEURONS: bindings.text("9500"),
      DEMO_DAILY_NEURONS: bindings.text("4000"),
      // Cloudflare's free plan writes 100,000 rows a day for everything. The demo stops here, so it can't block real deliveries.
      DEMO_DAILY_ROWS: bindings.text(mode === "development" ? "100000000" : "50000"),
      // Claude only: calls a day.
      DAILY_DIAGNOSES: bindings.text("200"),
      // Safety cap for all real projects together, on top of each plan's monthly number.
      PROJECT_DAILY_DIAGNOSES: bindings.text("500"),
      // Empty is allowed: the rules answer instead.
      ANTHROPIC_API_KEY: bindings.secret(),
      // "1" only under `vite dev`: allows test sign-in and http://localhost endpoints. Empty in every build.
      LOCAL_MODE: bindings.text(mode === "development" ? "1" : ""),
      GITHUB_CLIENT_ID: bindings.secret(),
      GITHUB_CLIENT_SECRET: bindings.secret(),
      STRIPE_SECRET_KEY: bindings.secret(),
      STRIPE_WEBHOOK_SECRET: bindings.secret(),
      DB: bindings.d1({ id: "2874ed92-3f48-4dd3-81a0-3d5174a37fa2", name: "relais" }),
      INGEST_LIMIT: bindings.rateLimit({ namespace: "1002", simple: { limit: 300, period: 10 } }),
      MCP_LIMIT: bindings.rateLimit({ namespace: "1003", simple: { limit: 60, period: 60 } }),
      CREATE_LIMIT: bindings.rateLimit({ namespace: "1001", simple: { limit: 10, period: 60 } }),
    },
    exports: {
      Workspace: exports.durableObject({ storage: "sqlite" }),
      Destination: exports.durableObject({ storage: "sqlite" }),
      Project: exports.durableObject({ storage: "sqlite" }),
      Monitor: exports.durableObject({ storage: "sqlite" }),
      Budget: exports.durableObject({ storage: "sqlite" }),
    },
  },
}));
