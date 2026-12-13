import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { generateMarkdownReport } from "../lib/evals/report";
import type { EvalRunOutput } from "../lib/evals/types";
import {
  liveEvalMatchesCandidate,
  liveEvalMeetsLaunchBar,
  parseLiveEvalEvidence,
  readLiveEvalEvidence,
} from "../lib/launch/evalEvidence";
import { BUNDLED_LIVE_EVAL_EVIDENCE } from "../lib/launch/liveEvalBaseline";
import { loadPromptForMode } from "../lib/backend/prompts";
import { checkScoreRange } from "../lib/evals/contract-checks";
import { aggregateProviderMetrics, validateBaselineScores } from "../lib/evals/runner";
import { calculateCostUsd } from "../lib/llm/cost";
import { resolveOpenAIModel } from "../lib/llm/model-config";

const selection = [{ id: "first" }, { id: "second" }];
assert.equal(validateBaselineScores({ first: { score: 0 } }, selection), 1, "partial coverage and numeric zero are valid");
assert.throws(() => validateBaselineScores({ first: { score: 0 } }, selection, true), /Incomplete baseline/);
assert.equal(validateBaselineScores({ first: { score: 0 }, second: { score: 95 } }, selection, true), 2);
assert.equal(validateBaselineScores({ first: { score: 80, subscores: { impact: 75 } }, second: { score: 95 } }, selection), 2);
for (const score of [undefined, null, "80", NaN, Infinity, -1, 101]) {
  assert.throws(() => validateBaselineScores({ first: { score } }, selection), /Invalid baseline score for first/);
}
assert.throws(() => validateBaselineScores({ first: null }, selection), /Invalid baseline score for first/);
assert.throws(() => validateBaselineScores({ first: { score: 80, subscores: { impact: "75" } } }, selection), /Invalid baseline subscores/);
assert.throws(() => validateBaselineScores({ other: { score: 80 } }, selection), /No baseline scores match/);
assert.throws(() => validateBaselineScores(undefined, selection), /run export/);

// Parse through the real npm entry point. Trailing --help exits before loading fixtures or writing a summary.
function parseOnly(...args: string[]) {
  return spawnSync(process.execPath, [
    "scripts/run-ts-script.cjs", "scripts/run-eval.ts", "--dry-run", ...args, "--help",
  ], {
    cwd: path.resolve(__dirname, ".."),
    encoding: "utf8",
    env: { ...process.env, RIYP_ALLOW_PAID_EVALS: "false", OPENAI_API_KEY: "" },
  });
}

for (const args of [
  ["--budget-usd", "--baseline", "scores.json"],
  ["--filter", "--dry-run"],
  ["--budget-usd", "1usd"],
  ["--budget-usd", "1e500"],
  ["--max-calls", "1.5"],
  ["--concurrency", "NaN"],
]) {
  const result = parseOnly(...args);
  assert.equal(result.status, 1, args.join(" "));
  assert.ok(result.stderr.includes(args[0]), result.stderr);
}
const validArgs = parseOnly("--tier", "smoke", "--budget-usd", "1", "--budget-usd", "0.25",
  "--require-full-baseline", "--baseline", "scores.json", "--output-label", "smoke_paths");
assert.equal(validArgs.status, 0, validArgs.stderr);
assert.match(validArgs.stdout, /PromptOps Eval Harness/);

function buildRun(executionMode: "dry_run" | "live"): EvalRunOutput {
  return {
    metadata: {
      run_id: `test_${executionMode}`,
      timestamp: "2026-07-09T00:00:00.000Z",
      execution_mode: executionMode,
      model: "test-model",
      temperature: 0,
      top_p: null,
      reasoning_effort: "low",
      max_completion_tokens: null,
      prompt_version_hash: "test",
      resume_prompt_sha256: "a".repeat(64),
      resume_ideas_prompt_sha256: "b".repeat(64),
      contract_version: "v2",
      tier: "golden",
      budget_usd: 0,
      actual_cost_usd: 0,
      token_usage: { prompt_tokens: 0, completion_tokens: 0 },
      pricing_basis: executionMode === "dry_run" ? "none" : "published_standard_token_rates",
      calls_made: executionMode === "dry_run" ? 0 : 1,
      max_calls: 1,
      concurrency: 1,
    },
    summary: { total: 1, passed: 1, warned: 0, failed: 0 },
    results: [
      {
        fixture_id: "fixture_1",
        status: "PASS",
        errors: [],
        warnings: [],
        actual_score: executionMode === "dry_run" ? 0 : 82,
        expected_range: [75, 90],
      },
    ],
  };
}

const dryRunReport = generateMarkdownReport(buildRun("dry_run"));
assert.match(dryRunReport, /^# PromptOps Fixture Validation Report/m);
assert.match(dryRunReport, /not evidence of model output quality/i);
assert.match(dryRunReport, /Fixture Validation Rate/);
assert.doesNotMatch(dryRunReport, /fixture_1 \(score:/);
assert.doesNotMatch(dryRunReport, /Run ID:|Timestamp:/);
assert.equal(
  generateMarkdownReport({
    ...buildRun("dry_run"),
    metadata: {
      ...buildRun("dry_run").metadata,
      run_id: "a_different_run",
      timestamp: "2099-12-31T23:59:59.999Z",
    },
  }),
  dryRunReport,
  "fixture-validation evidence must be deterministic across run times",
);

const liveReport = generateMarkdownReport(buildRun("live"));
assert.match(liveReport, /^# PromptOps Live Eval Report/m);
assert.match(liveReport, /Live model evaluation/);
assert.match(liveReport, /Run ID:\*\* test_live/);
assert.match(liveReport, /Timestamp:\*\* 2026-07-09T00:00:00\.000Z/);
assert.match(liveReport, /Reasoning effort:\*\* low/);
assert.match(liveReport, /fixture_1 \(score: 82\)/);
assert.match(liveReport, /Resume prompt SHA-256:\*\* a{64}/);
assert.match(liveReport, /Resume ideas prompt SHA-256:\*\* b{64}/);

const passingEvidence = parseLiveEvalEvidence(generateMarkdownReport({
  ...buildRun("live"),
  summary: { total: 8, passed: 8, warned: 0, failed: 0 },
  results: Array.from({ length: 8 }, (_, index) => ({
    fixture_id: `fixture_${index + 1}`,
    status: "PASS" as const,
    errors: [],
    warnings: [],
    actual_score: 82,
    expected_range: [75, 90] as [number, number],
  })),
}));
assert.equal(passingEvidence?.total, 8);
assert.equal(liveEvalMeetsLaunchBar(passingEvidence), true);

const replayEvidence = parseLiveEvalEvidence(generateMarkdownReport({
  ...buildRun("live"),
  metadata: {
    ...buildRun("live").metadata,
    validation_mode: "saved_output_replay",
    validation_timestamp: "2026-08-08T23:30:00.000Z",
    source_run_sha256: "c".repeat(64),
  },
  summary: { total: 8, passed: 8, warned: 0, failed: 0 },
  results: [],
}));
assert.equal(replayEvidence?.validationMode, "saved_output_replay");
assert.equal(replayEvidence?.sourceRunSha256, "c".repeat(64));
assert.equal(liveEvalMeetsLaunchBar(replayEvidence), true);
assert.equal(liveEvalMeetsLaunchBar({ ...replayEvidence!, sourceRunSha256: undefined }), false);

const failingEvidence = parseLiveEvalEvidence(generateMarkdownReport({
  ...buildRun("live"),
  summary: { total: 8, passed: 7, warned: 0, failed: 1 },
  results: [],
}));
assert.equal(liveEvalMeetsLaunchBar(failingEvidence), false);
assert.equal(parseLiveEvalEvidence(dryRunReport), null);
assert.equal(
  checkScoreRange(68, { min: 74, max: 88 }).some((result) => result.code === "E_SCORE_EXTREME"),
  false,
  "score severity must use distance to the nearest range boundary, not the midpoint",
);
assert.equal(
  checkScoreRange(61, { min: 74, max: 88 }).some((result) => result.code === "E_SCORE_EXTREME"),
  true,
  "a score more than twelve points outside the range must still fail",
);

async function runCandidateBindingTests() {
  const resumePrompt = await loadPromptForMode("resume");
  const resumeIdeasPrompt = await loadPromptForMode("resume_ideas");
  assert.deepEqual(
    readLiveEvalEvidence(path.resolve(__dirname, "../..")),
    BUNDLED_LIVE_EVAL_EVIDENCE,
    "tracked latest-live summary and hosted bundled evidence must identify the same evaluated cohort",
  );
  const configuredModel = process.env.OPENAI_RESUME_MODEL;
  try {
    delete process.env.OPENAI_RESUME_MODEL;
    assert.equal(BUNDLED_LIVE_EVAL_EVIDENCE.model, resolveOpenAIModel("resume"),
      "bundled evidence must approve the actual default launch model");
  } finally {
    if (configuredModel === undefined) delete process.env.OPENAI_RESUME_MODEL;
    else process.env.OPENAI_RESUME_MODEL = configuredModel;
  }
  const recordedModel = BUNDLED_LIVE_EVAL_EVIDENCE.model;
  assert.ok(recordedModel, "bundled evidence must identify the model actually evaluated");
  assert.equal(liveEvalMatchesCandidate(BUNDLED_LIVE_EVAL_EVIDENCE, {
    model: recordedModel,
    reasoningEffort: "medium",
    resumePrompt,
    resumeIdeasPrompt,
  }), true);
  assert.equal(liveEvalMatchesCandidate({ ...BUNDLED_LIVE_EVAL_EVIDENCE, model: "gpt-5.6-terra" }, {
    model: "gpt-6.1-terra",
    reasoningEffort: "medium",
    resumePrompt,
    resumeIdeasPrompt,
  }), false, "a passing historical Terra 5.6 run must not approve the Terra 6.1 candidate");
  assert.equal(liveEvalMatchesCandidate(BUNDLED_LIVE_EVAL_EVIDENCE, {
    model: "gpt-4o-mini",
    reasoningEffort: "low",
    resumePrompt,
    resumeIdeasPrompt,
  }), false);
  assert.equal(liveEvalMatchesCandidate(BUNDLED_LIVE_EVAL_EVIDENCE, {
    model: recordedModel,
    reasoningEffort: "low",
    resumePrompt,
    resumeIdeasPrompt,
  }), false);
  assert.equal(liveEvalMatchesCandidate(BUNDLED_LIVE_EVAL_EVIDENCE, {
    model: recordedModel,
    reasoningEffort: "medium",
    resumePrompt: `${resumePrompt}\nchanged`,
    resumeIdeasPrompt,
  }), false);
}

const firstUsage = {
  prompt_tokens: 200_000, completion_tokens: 1_000,
  cached_prompt_tokens: 40_000, cache_write_prompt_tokens: 150_000,
};
const retryUsage = {
  prompt_tokens: 100_000, completion_tokens: 2_000,
  cached_prompt_tokens: 80_000, cache_write_prompt_tokens: 10_000,
};
const aggregatedCalls = aggregateProviderMetrics([
  { usage: firstUsage, costUsd: calculateCostUsd("gpt-6.1-terra", firstUsage)!, latencyMs: 200, responseModel: "gpt-6.1-terra" },
  { usage: retryUsage, costUsd: calculateCostUsd("gpt-6.1-terra", retryUsage)!, latencyMs: 300, responseModel: "gpt-6.1-terra" },
  { latencyMs: 50 },
]);
assert.equal(aggregatedCalls.usage?.cache_write_prompt_tokens, 160_000,
  "fixture usage must retain writes from every priced attempt, including a retry");
assert.equal(aggregatedCalls.usage?.cached_prompt_tokens, 120_000);
assert.equal(aggregatedCalls.provider_calls, 3, "unpriced failed attempts still count toward the call budget");
assert.equal(aggregatedCalls.latency_ms, 550);
assert.equal(aggregatedCalls.cost_usd, 0.241,
  "sum per-call prices; combining short requests must not spuriously trigger long-context repricing");

runCandidateBindingTests()
  .then(() => console.log("eval-report tests passed"))
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
