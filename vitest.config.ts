import { defineConfig } from "vitest/config";

// The core is plain TypeScript, so its tests don't need the Cloudflare or React plugins.
export default defineConfig({ test: { include: ["tests/**/*.test.ts"] } });
