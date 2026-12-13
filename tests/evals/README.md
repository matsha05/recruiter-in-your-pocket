# Resume evaluation harness

Run the commands below from `web/` after [root setup](../../README.md#local-development). The root shortcut `npm run eval:dry-run` runs the default tier. Use the web package for additional flags.

## Check fixtures offline

```sh
npm run eval -- --help
npm run eval:dry-run -- --tier smoke --output-label smoke_paths
npm run eval:dry-run -- --tier golden --output-label golden_paths
npm run test:eval-report
```

The [runner](../../web/lib/evals/runner.ts) reads [calibration.json](../fixtures/calibration.json), filters by tier and optional ID or tag, and checks that each path exists under [tests/resumes](../resumes/). To add a fixture, use synthetic data, record its relative path, ID, tier, expected range and tags, then dry-run that tier. Check the selected count. Dry runs make no model calls and give no evidence about the quality of a report.

[Results](../fixtures/results/) include an ignored per-run JSON file and a Markdown summary. Use a unique `--output-label` to write `summary_<label>.md` instead of replacing `summary_latest_dry_run.md` or `summary_latest_live.md`. Keep scratch output out of the diff.

## Check a comparison before spending

Set `BASELINE` to the path of an approved [baseline JSON file](../../web/lib/evals/types.ts), absolute or relative to `web/`. Check the same tier, filters, limit and repeats you plan to use. For example, to check the golden tier offline, run `npm run eval:dry-run -- --tier golden --baseline "$BASELINE" --require-full-baseline --output-label baseline_check`.

The runner needs a numeric `fixtures[id].score` from 0 through 100 for each matched fixture. Optional subscores must be finite numbers. Missing files, malformed JSON, an empty selection, zero matching IDs and invalid matched scores stop the run before a model call. Check the coverage count. For a standalone comparison, partial coverage produces a warning and leaves unmatched fixtures on their calibration ranges only. The launch script requires every selected score. Before it can spend, it checks the smoke tier and, in strict mode, the golden tier offline. A failed evaluation check prevents later paid steps. It also checks that the code stayed unchanged before each paid command. The launch script gives each summary a unique name under `tests/fixtures/results/` and leaves the tracked summaries alone.

The historical [v2 run export](../fixtures/baselines/v2_baseline.json) contains seven failed results and no keyed scores. The [launch script](../../scripts/launch-go-no-go.cjs) still names it for paid checks. Those comparisons are blocked until a reviewed baseline covers the selected fixtures and the gate references it. Never turn failed results into baseline scores.

## Review a report change

[Report selection](../../web/lib/reports/report-shape.ts) determines which prompt and checks apply. Read [worklist checks](../../web/lib/evals/worklist-checks.ts) for v3 and [legacy checks](../../web/lib/evals/checks.ts) for v2. Both use [score comparisons](../../web/lib/evals/contract-checks.ts). Errors block shipping. Review warnings and document decisions under the [shipping gate](../../docs/promptops/shipping-gate.md).

## Legacy v2 failure taxonomy

### Errors (ship blockers)

| Code | Description |
|:-----|:------------|
| `E_SCHEMA` | Output fails Zod validation |
| `E_CONTRACT_VERSION_MISMATCH` | Missing/incorrect `contract_version` |
| `E_MISSING_REQUIRED_SECTION` | Missing required section(s) or `top_fixes.length < 3` |
| `E_EMPTY_REQUIRED_FIELD` | Any required string field is empty |
| `E_NO_EVIDENCE` | Zero evidence excerpts in top fixes |
| `E_EVIDENCE_TOO_LONG` | Evidence excerpt exceeds 140 chars |
| `E_EVIDENCE_NOT_VERBATIM` | Evidence excerpt is not a verbatim resume match |
| `E_REWRITE_ORIGINAL_NOT_VERBATIM` | Rewrite original is not a verbatim resume match |
| `E_REWRITE_INVENTED_SPECIFIC` | Rewrite adds a concrete metric not found in the resume |
| `E_BANNED_PHRASE` | Matches banned phrase list |
| `E_SCORE_EXTREME` | Absolute drift > 12 points vs baseline |

### Warnings (review recommended)

| Code | Description |
|:-----|:------------|
| `W_SCORE_DRIFT` | Absolute drift 5–12 points vs baseline |
| `W_SUBSCORE_DRIFT` | Subscores drift > ±10 vs baseline |
| `W_SUMMARY_STRUCTURE` | Missing role-level signal OR strength OR gap |
| `W_SPECIFICITY_LOW` | Top fixes lack concrete tokens |
| `W_MECHANICAL_COPY` | Repeated sentence, repeated clause, or prose ellipsis makes the report sound generated |
| `W_DISCOURAGED_PHRASE` | Matches discouraged phrase list |

## Live runs

`npm run eval:smoke`, `npm run eval:golden` and `npm run eval:bulk` send fixture content to a model. Check the selected data and obtain authorization covering disclosure and spend before enabling `RIYP_ALLOW_PAID_EVALS=true`. Respect the approved budget, call and token limits, including retries and repairs. Check the [package scripts](../../web/package.json) for tier overrides and the CLI help for defaults. The runner checks room for up to four calls per selected fixture, including each repeat. Limit the selection if it exceeds the authorized call count.

### Key flags

| Flag | Default | Description |
|:-----|:--------|:------------|
| `--tier` | golden | smoke / golden / bulk |
| `--model` | configured launch model | Explicit model for an isolated eval run |
| `--reasoning-effort` | model default | Explicit reasoning effort for model comparisons |
| `--baseline` | none | Path to the approved keyed score file |
| `--require-full-baseline` | off | Require a baseline score for every selected fixture. Launch checks use this option. |
| `--budget-usd` | 5.00 | Spend limit in USD. Check the tier script for overrides. |
| `--max-calls` | 100 | Limit provider calls, including retries and repairs |
| `--max-completion-tokens` | 24000 | Per-call completion ceiling used by the budget guard |
| `--concurrency` | 3 | Parallel requests |
| `--filter` | none | Select fixtures whose ID or tags contain the supplied text |
| `--limit` | none | Keep the first N selected fixtures |
| `--repeat` | 1 | Repeat each selection, increasing potential spend |
| `--dry-run` | false | Check fixture paths and any requested baseline without model calls |
| `--output-label` | latest live/dry-run | Choose a fresh label using letters, numbers, underscores or hyphens |
