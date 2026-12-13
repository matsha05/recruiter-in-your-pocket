# Recruiter in Your Pocket

See what a recruiter notices on your resume, where they pause, and what you can clarify in your own words.

## Product Wedge
- Recruiter First Read: score, likely takeaway, open question, and first move
- Evidence-led bullet upgrades with honest before and after examples
- Story, Impact, Clarity, and Readability diagnostics

## Monorepo Layout
- `web/` - Next.js App Router web app and API routes
- `extension/` - Chrome extension for LinkedIn and Indeed capture
- `scripts/` - scoring, matching, calibration, eval utilities
- `tests/` - contract tests and fixtures
- `docs/` - design constitution, research, audits

## Tech Stack
- Next.js 16 App Router, React 19, TypeScript
- TailwindCSS, Framer Motion, Radix UI
- Supabase (auth and data), Upstash Redis, Inngest
- Stripe billing, Sentry, Mixpanel, Vercel Analytics
- Puppeteer or Sparticuz Chromium for PDF export and parsing
- Chrome extension: Vite + CRXJS

## Local Development
Prereqs: Node 24, npm

1) Install deps
`npm install`

2) Configure env
- Copy `web/env.example` to `web/.env.local`
- Copy `.env.example` to `.env` if you run root scripts or tests

The candidate defaults to `gpt-6.1-terra` for resume reports, with medium reasoning, a bounded high-reasoning repair, and an 8,000-token production output ceiling per call. `OPENAI_RESUME_MODEL` overrides the resume model; `OPENAI_MODEL` applies to other modes. A model change requires fresh candidate evaluation before release.

For saved reports, follow [the saved-answer migration order](docs/design-system.md#saved-answer-compatibility) before running either web build against an existing database.

3) Run the web app
`npm run dev`

### Extension Development
```bash
npm install --prefix extension
npm run dev --prefix extension
```
Load `extension/dist` in `chrome://extensions` (Developer Mode).

## Useful Scripts
- `npm run dev` - web app
- `npm run dev:cadence` - opt-in web preview ([switching and verification](docs/design-system.md#cadence-web-preview))
- `npm run build` - web build
- `npm run lint` - web lint
- `npm run test` - contract tests and smoke checks
- `npm run eval:dry-run` - offline evaluation harness sanity check
- `npm run eval:smoke` - paid smoke evaluation harness
- `npm run eval:judge` - paid Critical Miss judge on synthetic fixtures; `compare` is the prompt-change gate ([how to read it](docs/evals/critical-miss-judge.md))
- `npm run calibrate` - score calibration

## Design and Research
- `docs/brand-system.md`
- `docs/design-system.md`
- `docs/voice-and-tone.md`
- `docs/copy-system.md`
- `docs/homepage-story-arc.md`
- `docs/research-ui-contract.md`
