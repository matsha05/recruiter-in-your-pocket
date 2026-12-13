/**
 * PromptOps Eval Harness - CLI Entry Point
 * 
 * Usage:
 *   From web/ run npm run eval -- --help.
 *   See ../tests/evals/README.md for baseline and paid-run requirements.
 */

// Load environment variables from .env.local
import { config } from "dotenv";
config({ path: ".env.local" });

import { runEval } from "../lib/evals/runner";
import type { EvalOptions } from "../lib/evals/types";
import { parseReasoningEffort } from "../lib/llm/model-config";

// ============================================
// CLI ARGUMENT PARSING
// ============================================

function parseArgs(): EvalOptions {
    const args = process.argv.slice(2);

    const options: EvalOptions = {
        tier: "golden",
        budgetUsd: 5.0,
        maxCalls: 100,
        concurrency: 3,
        dryRun: false
    };

    const standalone = new Set(["--dry-run", "--with-judge", "--require-full-baseline", "--help", "-h"]);
    for (let i = 0; i < args.length; i++) {
        const arg = args[i];
        const next = args[i + 1];

        if (arg.startsWith("--baseline=")) throw new Error("Pass the JSON file path separately after --baseline.");
        // A missing value must never consume --dry-run or --baseline.
        if (!standalone.has(arg) && (!next?.trim() || next.startsWith("--") || next === "-h")) {
            throw new Error(`${arg} requires a value.`);
        }
        if (["--max-calls", "--max-completion-tokens", "--concurrency", "--limit", "--repeat"].includes(arg)) {
            const minimum = arg === "--max-calls" && args.includes("--dry-run") ? 0 : 1;
            if (!/^[0-9]+$/.test(next) || !Number.isSafeInteger(Number(next)) || Number(next) < minimum) {
                throw new Error(`${arg} requires an integer of at least ${minimum}.`);
            }
        }
        switch (arg) {
            case "--model":
                if (next) {
                    options.model = next;
                    i++;
                }
                break;

            case "--reasoning-effort":
                if (next) {
                    const effort = parseReasoningEffort(next);
                    if (!effort) throw new Error(`Unsupported reasoning effort: ${next}`);
                    options.reasoningEffort = effort;
                    i++;
                }
                break;

            case "--tier":
                if (next !== "smoke" && next !== "golden" && next !== "bulk") {
                    throw new Error("--tier must be smoke, golden or bulk.");
                }
                options.tier = next;
                i++;
                break;

            case "--require-full-baseline":
                options.requireFullBaseline = true;
                break;

            case "--baseline":
                if (!next?.trim() || next.startsWith("-")) throw new Error("--baseline requires a JSON file path.");
                if (options.baseline !== undefined) throw new Error("Specify --baseline only once.");
                options.baseline = next;
                i++;
                break;

            case "--budget-usd":
                if (!/^(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/.test(next)
                    || !Number.isFinite(Number(next)) || (Number(next) === 0 && !args.includes("--dry-run"))) {
                    throw new Error("--budget-usd requires a positive dollar amount (zero is allowed for dry runs).");
                }
                options.budgetUsd = Number(next);
                i++;
                break;

            case "--max-calls":
                if (next) {
                    options.maxCalls = parseInt(next);
                    i++;
                }
                break;

            case "--max-completion-tokens":
                if (next) {
                    options.maxCompletionTokens = parseInt(next, 10);
                    i++;
                }
                break;

            case "--concurrency":
                if (next) {
                    options.concurrency = parseInt(next);
                    i++;
                }
                break;

            case "--dry-run":
                options.dryRun = true;
                break;

            case "--prompt-version":
                if (next) {
                    options.promptVersion = next;
                    i++;
                }
                break;

            case "--filter":
                if (next) {
                    options.fixtureFilter = next;
                    i++;
                }
                break;

            case "--limit":
                if (next) {
                    options.limit = parseInt(next, 10);
                    i++;
                }
                break;

            case "--with-judge":
                options.withJudge = true;
                break;

            case "--repeat":
                if (next) {
                    options.repeat = parseInt(next, 10);
                    i++;
                }
                break;

            case "--output-label":
                if (next) {
                    options.outputLabel = next;
                    i++;
                }
                break;

            case "--help":
            case "-h":
                printHelp();
                process.exit(0);

            default:
                throw new Error(`Unknown eval option: ${arg}`);
        }
    }

    return options;
}

function printHelp(): void {
    console.log(`
PromptOps Eval Harness

Usage:
  npm run eval -- [options]   (from web/)

Options:
  --model <model>         Explicit model for this run; does not change production defaults
  --reasoning-effort <e> none | minimal | low | medium | high | xhigh | max
  --tier <tier>           smoke | golden | bulk (default: golden)
  --baseline <path>       JSON with fixtures[id].score, relative to web/ or absolute
  --require-full-baseline Require a score for every selected fixture
  --budget-usd <amount>   Hard cost cap in USD (default: 5.00)
  --max-calls <n>         Maximum provider calls, including incomplete-response retry and repair (default: 100)
  --max-completion-tokens Maximum completion tokens per provider call (default: 24000)
  --concurrency <n>       Parallel requests (default: 3)
  --dry-run               Check fixture paths and optional baseline scores without API calls
  --prompt-version <v>    Override prompt version hash
  --filter <term>         Filter fixtures by ID or tag
  --limit <n>             Run only the first n fixtures after filtering
  --repeat <n>            Generate each fixture n times to measure score test-retest (multiplies cost)
  --output-label <slug>   Use a fresh summary name to preserve earlier results
  --help, -h              Show this help

Offline examples:
  npm run eval:dry-run -- --tier smoke --output-label smoke_paths
  npm run eval:dry-run -- --tier golden --baseline "$BASELINE" --require-full-baseline --output-label baseline_check

Set BASELINE to a reviewed score file first. Live runs require approved inputs and spend.
See ../tests/evals/README.md.
`);
}

// ============================================
// MAIN
// ============================================

async function main(): Promise<void> {
    try {
        const result = await runEval(parseArgs());

        // Exit with error code if any failures
        if (result.summary.failed > 0) {
            process.exit(1);
        }
    } catch (err: any) {
        console.error(`\n❌ Error: ${err.message}`);
        process.exit(1);
    }
}

main();
