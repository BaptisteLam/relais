# Relais

**A webhook relay you can break on purpose.** It keeps every message it accepts, then explains what went wrong, with a published score for how often the explanation is right.

A webhook is the automatic message one site sends another when something happens, such as a payment. If the receiving site is down at that moment, the message can vanish. Relais sits in between, stores the message first, and keeps trying.

**[Open the live demo](https://relais.baptiste-trinitystudio.workers.dev)**. No account needed.

## Try it

Use the [console](https://relais.baptiste-trinitystudio.workers.dev/console), or run it yourself:

```bash
npm install
npm run dev
```

In the console, send 100 messages, choose one of nine failures, and ask for the cause. You can also kill the relay in the middle of a delivery.

The diagnosis uses Claude when a key is present. Without one, a rule engine answers and the interface says so. The live demo has no key yet.

On real projects the diagnosis reads delivery attempts only, never the body of an event. An AI agent can investigate through the MCP server at `/mcp`: six tools to read, diagnose and suggest. None of them applies a change; a signed-in person does that on the project page. `npm run smoke:mcp` checks it against a local server.

```bash
cp .dev.vars.example .dev.vars   # then add your ANTHROPIC_API_KEY
```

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
| Claude | not measured yet | not measured yet |

Until the second row is filled in, nothing here shows that the model beats the rules. To measure it:

```bash
npm run eval -- --engine claude --split dev    # tune on these
npm run eval -- --engine claude --split test   # then publish this one
```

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
- The rules and the cases were written by the same author, which can favour the rules.
- Retry delays are shortened for the demo, from one to eight seconds.

## Checks

```bash
npm test              # relay, crashes, faults and fixes, evaluation cases
npm run build         # type check and production build
npm run smoke         # every fault end to end, against a running dev server or a URL
npm run smoke:platform  # accounts, projects and real deliveries, against a running dev server
npm run smoke:billing   # plans, limits, invoices and teams, against a simulated Stripe
```

## Built with

TypeScript, React, Tailwind CSS, Cloudflare Workers and Durable Objects, the Claude API. The button is adapted from [shadcn/ui](https://ui.shadcn.com) (MIT). Fonts: Geist and Geist Mono (OFL).

## En français

Relais livre des webhooks sans jamais perdre un message accepté, même si on le coupe en pleine livraison. Quand une livraison échoue, un diagnostic propose une cause, cite ses preuves et attend votre accord avant de corriger. Son taux de réussite est mesuré sur 40 pannes jamais vues pendant la mise au point, et comparé à de simples règles sans IA.

## License

MIT
