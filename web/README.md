# Web (Next.js) frontend

Follow [Local Development](../README.md#local-development) from the repository root.
Keep the Supabase service role key on the server.

## Supabase clients
- Browser: `lib/supabase/browserClient.ts`
- Server (App Router): `lib/supabase/serverClient.ts` (uses Next.js cookies)

## First report and saved history

- Start at `/` or open `/workspace` directly. Visitors can run their first report signed out.
- `/sample-report` opens the sample. Use a generated report to test saving.
- `/auth` handles email codes. `/signin` redirects there.
- Saving to account history requires sign-in. Reopen saved reports at `/reports`.

Run `npm run launch:redteam` from the repository root for the local browser checks.
For a preview with real sign-in and storage, follow [the first report and history rehearsal](../docs/launch-readiness/95-launch-rehearsal.md#2-anonymous-first-report).
