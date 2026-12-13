# Recruiter in Your Pocket

See what a recruiter notices on your resume, where they pause, and what you can clarify in your own words.

## Monorepo layout

- [Web](web/README.md) contains the Next.js 16 App Router site, React 19 components and API routes. The UI uses Tailwind CSS, Framer Motion and Radix. Supabase handles auth and data, Redis handles rate limits, and Stripe handles payments.
- [Extension](extension/AGENTS.md) is the separate React 18, Vite and CRXJS package for LinkedIn and Indeed captures.
- [Root scripts](scripts/) and [tests](tests/) cover contracts, launch checks, migrations and fixtures. The [evaluation runner](web/lib/evals/runner.ts) lives in the web package.
- [Project guidance](AGENTS.md) points to the design, copy and review instructions.

## Local development

Use Node 24 and npm. Run commands here from the repository root.

1. Run `npm ci` in a fresh checkout. Its postinstall runs `npm ci --prefix web`. Install the extension separately when needed.
2. Start from [web/env.example](web/env.example) in `web/.env.local`. Preserve existing settings. Configure the local app URL, a private session secret and the development Supabase URL and publishable key for sign-in. Keep server keys out of browser code. [The root template](.env.example) is for root tooling.
3. For saved reports, follow [the saved-answer migration order](docs/design-system.md#saved-answer-compatibility) before running either web build against an existing database.
4. Run `npm run dev` for the default Highlighter build or `npm run dev:cadence` for the opt-in Cadence preview. Open [localhost](http://localhost:3000). See [switching and verification](docs/design-system.md#cadence-web-preview) for build flags and [web routes and data](web/README.md) for the sample and signed-out flow.

### Extension development

Run `npm ci --prefix extension`, then `npm run dev --prefix extension`. Load `extension/dist` unpacked in Chrome Developer Mode at `chrome://extensions`. Development targets `http://localhost:3000` by default. For a different local origin set `VITE_WEBAPP_URL` when starting the watcher.

For browser tests, install Chromium once with `npx playwright install chromium` from `web/`. Both packages use that Playwright installation.

## Useful scripts

- `npm run lint` and `npm run build` forward to the web package.
- `npm test` runs root contracts and smoke checks. `npm run launch:redteam` covers local browser journeys.
- `npm run test:release-evidence` checks how root tooling identifies a release candidate.
- `npm run test:guidance` checks local links and npm script names in the setup guides, plus duplicate settings in environment templates.
- `npm run eval:dry-run` checks golden fixture paths offline and updates the dry-run summary.
- `npm test --prefix extension` runs extension contracts. See [popup checks](extension/AGENTS.md) for the browser suite.

### Models and release checks

The candidate defaults to `gpt-6.1-terra` for resume reports, with medium reasoning, a bounded high-reasoning repair, and an 8,000-token production output ceiling per call. `OPENAI_RESUME_MODEL` overrides the resume model. `OPENAI_MODEL` applies to other modes. See [model selection and production limits](web/lib/llm/model-config.ts). A model change requires fresh candidate evaluation before release.

Score calibration (`npm run calibrate`) and model-backed evaluations such as `npm run eval:smoke` and `npm run eval:judge` require authorized spend. The Critical Miss judge uses synthetic fixtures. Its `compare` command is the prompt-change gate. Follow the [prompt shipping gate](docs/promptops/shipping-gate.md) and [judge guide](docs/evals/critical-miss-judge.md).

Both `npm run launch:gate` and `npm run launch:gate:strict` can run paid evaluations on an unchanged clean candidate with a key and `RIYP_ALLOW_PAID_EVALS=true`. The [strict gate](scripts/launch-go-no-go.cjs) also requires the live golden evaluation. Check the [baseline requirements](tests/evals/README.md) first. The historical run export currently referenced by the launch script cannot serve as a score baseline.

## Design and research

- [Design standards](docs/agent-design-standards.md)
- [Brand system](docs/brand-system.md)
- [Design system](docs/design-system.md)
- [Voice and tone](docs/voice-and-tone.md)
- [Copy system](docs/copy-system.md)
- [Homepage story arc](docs/homepage-story-arc.md)
- [Research UI contract](docs/research-ui-contract.md)
