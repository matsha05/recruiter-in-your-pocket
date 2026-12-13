# Web

Follow the [root instructions](../AGENTS.md). Run the commands below in `web/` after [root setup](../README.md#local-development). The Next.js App Router app targets Vercel. Use the [route map](README.md) to distinguish account data, samples and generated reports.

## Focused checks

- For a shared control, start with the [Button](components/ui/button.tsx), [base styles](app/globals.css), [Cadence roles](app/cadence.css) and [Tailwind aliases](tailwind.config.js). `npm run qa:design-system` checks the source. Follow [the measurement instructions](../docs/design-system.md#verify-both-builds) to inspect both running builds.
- For a report, trace [report selection](lib/reports/report-shape.ts) and [prompt selection](lib/backend/prompts.ts). `npm run test:backend-contracts` and `npm run test:worklist` cover report behavior. `npm run test:sample-report` checks the fictional examples separately. For edits to saved answers, see [compatibility and recovery](../docs/design-system.md#saved-answer-compatibility).
- For a public page, see [Help](app/%28marketing%29/help/page.tsx) and [metadata](lib/seo/metadata.ts). Only indexable pages belong in the [sitemap source](lib/seo/public-pages.ts). `npm run test:search-foundation` checks the search contracts.
- For saved jobs, trace [JobsClient](components/jobs/JobsClient.tsx) to the [saved-jobs route](app/api/extension/saved-jobs/route.ts). Search and status filter loaded rows. Preserve the opaque cursor, account boundary and ability to load more with zero visible matches. `npm run test:saved-jobs-pagination` checks the contract. With extension dependencies and Chromium installed, `PLAYWRIGHT_SKIP_WEB_SERVER=1 npm run test:ui -- tests/ui/jobs-pagination.spec.ts --workers=1` runs the intercepted browser flow. Company 21 appears only after loading the next page. Clearing filters brings back all 23 jobs.
