# Copy inventory

Every user-facing string in `web/app`, `web/components`, `web/lib` and `extension/src`, by route and moment, as extracted by `web/scripts/copy-inventory.cjs`. Regenerate with `npm run copy:inventory` from `web/`; `npm run copy:inventory -- --check` fails when the committed tables are behind the source.

Not in the inventory, on purpose: the model's words (`web/prompts`, the sample report's content, `lib/marketing/jordan-example.ts`), tests and fixtures, the internal labs, and code the reader never sees (`lib/llm`, `lib/evals`, infrastructure).

## Counts

| Measure | Count |
| --- | --- |
| Files scanned | 466 |
| Files with copy | 280 |
| Strings | 3384 |
| Unique strings | 2787 |
| Routes with copy | 123 |

## By moment

| Moment | Strings |
| --- | --- |
| research | 1010 |
| account | 507 |
| marketing | 472 |
| report | 437 |
| pricing | 263 |
| upload | 176 |
| legal | 115 |
| extension | 98 |
| shared | 82 |
| rewrite | 77 |
| error | 55 |
| auth | 53 |
| analysis | 16 |
| other | 11 |
| pdf | 8 |
| email | 4 |

## Tables

| Table | Strings | Routes |
| --- | --- | --- |
| [shared](./shared.md) | 1166 | `/`, `/api/auth/send-code`, `/api/billing/confirm`, `/api/billing/restore`, `/api/checkout`, `/api/export-pdf` and 100 more |
| [research](./research.md) | 696 | `/research`, `/research/asking-for-a-referral`, `/research/ats`, `/research/ats-myths`, `/research/automation-and-bias`, `/research/career-breaks` and 19 more |
| [api](./api.md) | 271 | `/api/account/delete`, `/api/account/export`, `/api/analytics`, `/api/auth/send-code`, `/api/auth/sign-out`, `/api/auth/verify-code` and 25 more |
| [guides](./guides.md) | 264 | `/guides`, `/guides/offer-negotiation`, `/guides/tech-offer-negotiation`, `/guides/tools/comp-calculator`, `/resources`, `/resources/offer-negotiation` and 2 more |
| [extension](./extension.md) | 130 | `/extension`, `extension` |
| [home](./home.md) | 119 | `/`, `/methodology`, `/research/career-breaks` |
| [settings](./settings.md) | 118 | `/settings/account`, `/settings/billing`, `/settings/matching`, `/settings/support-reply/[emailId]` |
| [help](./help.md) | 91 | `/help`, `/privacy`, `/status`, `/terms` |
| [jobs](./jobs.md) | 71 | `/jobs` |
| [pricing](./pricing.md) | 69 | `/pricing` |
| [jobs-id](./jobs-id.md) | 56 | `/jobs/[id]` |
| [reports](./reports.md) | 53 | `/reports` |
| [purchase](./purchase.md) | 51 | `/purchase/confirmed`, `/purchase/restore` |
| [compare](./compare.md) | 48 | `/compare`, `/compare/enhancv`, `/compare/jobscan`, `/compare/kickresume`, `/compare/resume-worded`, `/compare/rezi` and 2 more |
| [methodology](./methodology.md) | 32 | `/methodology` |
| [reports-id](./reports-id.md) | 31 | `/reports/[id]` |
| [dashboard](./dashboard.md) | 29 | `/dashboard` |
| [unrouted](./unrouted.md) | 18 |  |
| [status](./status.md) | 17 | `/status` |
| [llms.txt](./llms.txt.md) | 15 | `/llms.txt` |
| [resources](./resources.md) | 10 | `/resources`, `/resources/offer-negotiation`, `/resources/tech-offer-negotiation`, `/resources/tools/comp-calculator` |
| [auth](./auth.md) | 7 | `/auth` |
| [sample-report](./sample-report.md) | 6 | `/sample-report` |
| [privacy](./privacy.md) | 5 | `/privacy`, `/status`, `/terms` |
| [og-home](./og-home.md) | 3 | `/og/home` |
| [og-research-id](./og-research-id.md) | 3 | `/og/research/[id]` |
| [workspace](./workspace.md) | 2 | `/workspace` |
| [terms](./terms.md) | 2 | `/terms` |
| [sample-report-career-break](./sample-report-career-break.md) | 1 | `/sample-report/career-break`, `/sample-report/career-change`, `/sample-report/new-graduate`, `/sample-report/staff-engineer` |

## How a string is found

- JSX text, and string literals placed directly in JSX.
- JSX attributes a reader sees: `aria-label`, `aria-description`, `aria-placeholder`, `aria-valuetext`, `aria-roledescription`, `title`, `placeholder`, `alt`, `label`, `description`, `caption`, `content` and the rest of the list in the script.
- Object properties with copy keys (`title`, `description`, `label`, `body`, `q`, `a`, `cta`, `message`, `terms`, …) and arrays under them.
- Sentence-like string constants and assignments (a space or terminal punctuation; keys, class names, ids and paths fall out).
- Messages passed to toasts, `ClientActionError`, `setError` and `NextResponse.json`.
- Template literals keep their expressions as `{name}` placeholders.

A string's routes are the pages (`app/**/page.tsx`, `layout.tsx`, `route.ts`) whose import graph reaches its file. A string reached from five or more routes is in the shared table. The moment comes from the file's path first (an email module is `email` wherever it is imported), then from the route.
