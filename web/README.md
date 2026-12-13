# Web app and API routes

Start with [local development](../README.md#local-development) at the repository root. Run web-only checks from `web/` as described in [package guidance](AGENTS.md).

If local disk space is tight, run `RIYP_WEBPACK_CACHE=off npm run build` from `web/`. This skips Webpack’s reusable cache for that run. It still builds the full app and runs the normal checks. Subsequent builds may take longer.

## First report and account history

- [Home](app/%28marketing%29/page.tsx) renders [Highlighter](components/landing/LandingMineral.tsx) by default and [Cadence](components/landing/LandingCadence.tsx) when [the preview flag](../docs/design-system.md#cadence-web-preview) is enabled. Visitors can open [the workspace](app/%28app%29/workspace/page.tsx) and start their first report signed out.
- [The public sample](app/%28marketing%29/sample-report/page.tsx) at `/sample-report` opens Jordan's report. Use [the sample registry](lib/reports/sample-reports.ts) and `samplePath()` for all five fictional examples. In the workspace, `/workspace?sample=1` opens Jordan's sample.
- To test generation and saving, start at `/workspace` without that parameter. Trace [WorkspaceClient](components/workspace/WorkspaceClient.tsx) through the [API client](lib/api.ts) to the [streaming route](app/api/resume-feedback-stream/route.ts).
- [Sign-in](app/%28public%29/signin/page.tsx) redirects to [email code authentication](app/auth/page.tsx) at `/auth`. Saving to account history requires sign-in. [My reports](app/%28app%29/reports/page.tsx) at `/reports` shows the current user's saved reports.
- Both designs use the same [saved-answer API](app/api/reports/%5Bid%5D/answers/route.ts). Follow [the migration order and rollback instructions](../docs/design-system.md#saved-answer-compatibility) before using an existing database.
- Use the [browser client](lib/supabase/browserClient.ts) in client code and the [server client](lib/supabase/serverClient.ts) for cookie-based reads. Keep secret and service role keys server-only.

Run `npm run test:redteam-journeys` from `web/` for the local browser checks.
For a preview with real sign-in and storage, follow [the first report and history rehearsal](../docs/launch-readiness/95-launch-rehearsal.md#2-anonymous-first-report).

## Saved jobs

[The jobs page](app/%28app%29/jobs/page.tsx) returns a 404 when extension sync is off. The [launch flags](lib/launch/flags.ts) require `NEXT_PUBLIC_ENABLE_EXTENSION_SYNC` and configured `RIYP_EXTENSION_ORIGINS`. The [browser tests](tests/ui/jobs-pagination.spec.ts) exercise the real list and detail components with intercepted requests, without enabling sync or reading a live account.
