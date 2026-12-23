/** How the setup script names things in Stripe, and how the server finds them again. */
export const APP = "relais";
export const priceKey = (plan: "pro" | "team") => `relais_${plan}_monthly`;
/** Real money needs a registered business, terms of sale and legal notices. Until then, live keys are refused. */
export const isTestKey = (key: string | undefined): key is string => /^(sk|rk)_test_\w+$/.test(key ?? "");
/** Stand-ins used by `npm run smoke:billing` when no key is set. The server only accepts them in local mode. */
export const LOCAL_STRIPE = { key: "sk_test_local", webhookSecret: "whsec_local", port: 4012 };
