# Relais

**Webhook delivery you can break on purpose.** It keeps every message it accepts, explains why deliveries fail, and publishes how often that explanation is right.

![A black cube with one slice stuck half-turned. Its lit cells draw the Relais logo, with an amber centre because the wire is cut](docs/hero.jpg)

A webhook is the automatic message one app sends another when something happens, such as a payment. If the other app is down at that moment, the message can vanish. Relais sits in between, stores it first, and keeps trying for about a day.

**[Open the live demo](https://relais.baptiste-trinitystudio.workers.dev)**, no account needed. Send 100 messages, cut the wire, and watch them wait. The cube jams with the wire, and turns again when you reconnect it.

## What's inside

- **A relay.** Stored before it's acknowledged, signed with [Standard Webhooks](https://www.standardwebhooks.com), retried ten times, then set aside for a person.
- **A diagnosis.** It reads the delivery log, names one of nine causes or says "undetermined", and cites its evidence. A person approves every fix.
- **A published score.** 40 failures kept apart from tuning, with every mistake shown.
- **An MCP server.** An AI agent can investigate and suggest. No tool applies a change.
- **A service around it.** Accounts, projects, teams, plans, Slack and Discord alerts, webhooks from Stripe, GitHub or Shopify, and a status page that measures itself.

## Run it

```bash
npm install
npx cf d1 migrations apply 2874ed92-3f48-4dd3-81a0-3d5174a37fa2 --local
npm run dev
```

Locally, simple rules give the diagnosis, so tests cost nothing and always answer the same. To try the open model on your own Cloudflare account:

```bash
DIAGNOSIS_MODEL=@cf/openai/gpt-oss-120b npm run dev
```

It uses Cloudflare's free daily allowance. Relais stops below it, and the rules answer until midnight UTC.

## Payments

Subscriptions run on Stripe, in test mode only: the server refuses live keys. To set up your own test account, put its test key in `.dev.vars`, then:

```bash
npm run stripe:setup -- https://your-site.example
```

A plan changes only after a webhook with a valid signature, and Relais then reads the subscription back from Stripe instead of trusting the message.

## Results

40 delivery logs, kept apart from the 80 used for tuning. The true cause is known because the relay injected it.

| Engine | Correct | Wrong cause stated as fact |
|---|---|---|
| Simple rules, no AI | 36 / 40 | 4 |
| gpt-oss-120b, open model on Workers AI | not measured yet | not measured yet |

Until the second row is filled in, nothing here shows that the model beats the rules. To measure a model:

```bash
npm run eval -- --engine workers-ai --split dev    # tune on these
npm run eval -- --engine workers-ai --split test   # then publish this one
```

`--engine claude` does the same with Claude and needs an `ANTHROPIC_API_KEY`.

## How it works

```
sender -> [ store ] -> [ sign and send ] -> destination
              ^               |
              +--- retry -----+--- after ten attempts: set aside for a person
```

- **Nothing is acknowledged before it is stored.** Each visitor gets one Cloudflare Durable Object with its own SQLite storage.
- **A crash loses nothing.** A message being sent holds a five-second lease. If the relay dies, the lease expires and the message is sent again.
- **Delivery is at least once.** Duplicates can happen after a crash or a timeout. The unique id lets the destination ignore them.
- **"Lost" is measured, not declared.** The destination is a separate object with its own list of received ids, and the counter compares the two.
- **The model names a cause, never an action.** Fixes are a closed list in [`faults.ts`](src/core/faults.ts), and a person approves each one.
- **The model must cite its evidence.** An answer that cites an attempt absent from the log is rejected.

## Choices and what they cost

| Choice | Why | Cost |
|---|---|---|
| "Undetermined" is a valid answer | A confident wrong cause prolongs an incident | Some answers are less satisfying |
| A rule engine as baseline | Without it, a good score means nothing | The model may turn out not to be worth it |
| Error wordings differ between tuning and scoring | Otherwise the prompt could memorise them | Scores are lower |
| Misleading status codes and planted instructions in some logs | Real destinations do this | These cases count against the rules |
| No separate database | Each workspace is isolated and disposable | No statistics across visitors |

## Limits

- Failures are simulated, one at a time. Real incidents are messier.
- Forty cases is a small sample: one or two cases of difference mean little.
- One author wrote the failures, the rules and the model's instructions, which can favour both engines.
- One endpoint per project, no choice of region, no SOC 2, no uptime guarantee. The [comparison](https://relais.baptiste-trinitystudio.workers.dev/compare) says when to choose Svix, Hookdeck, Hook0 or Convoy instead.
- Retry delays are shortened for the demo, from one to eight seconds.

## Checks

```bash
npm test              # relay, crashes, faults and fixes, evaluation cases
npm run build         # type check and production build
npm run smoke         # every fault end to end, against a running dev server or a URL
npm run smoke:platform  # accounts, projects and real deliveries, against a running dev server
npm run smoke:mcp       # the MCP server, with the official client
npm run smoke:billing   # plans, limits, invoices and teams, against a simulated Stripe
```

## Built with

TypeScript, React, Tailwind CSS, Cloudflare Workers, Durable Objects, D1 and Workers AI, the Claude API, Stripe. The cube is plain WebGL 2, without a 3D library. The button is adapted from [shadcn/ui](https://ui.shadcn.com) (MIT). Fonts: Geist, Geist Mono and Doto (OFL).

## En français

Relais livre des webhooks sans jamais perdre un message accepté, même si on le coupe en pleine livraison. Quand une livraison échoue, un diagnostic propose une cause, cite ses preuves et attend votre accord avant de corriger. Son taux de réussite est mesuré sur 40 pannes jamais vues pendant la mise au point, et comparé à de simples règles sans IA.

## License

MIT
