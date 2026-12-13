import assert from "node:assert/strict";
import { streamResumeFeedback } from "../lib/api";
import { schemaValidReport } from "./helpers/report-fidelity-fixture";

type StreamEvent = Record<string, unknown>;

function responseFor(events: StreamEvent[]) {
  return new Response(`${events.map((event) => JSON.stringify(event)).join("\n")}\n`, {
    status: 200,
    headers: { "Content-Type": "application/x-ndjson" },
  });
}

async function capturePartials<T extends { ok: boolean; report?: { score?: number } }>(
  expectedPartials: unknown[],
  run: (partials: unknown[]) => Promise<T>,
  expectedScore = 77,
): Promise<T> {
  const partials: unknown[] = [];
  const result = await run(partials);
  assert.deepEqual(partials, expectedPartials, "only explicitly supported streams may expose raw progress callbacks");
  assert.ok(result.ok && result.report, "the complete event must return a report");
  assert.equal(result.report.score, expectedScore, "only the complete event may become authoritative report data");
  return result;
}

async function run() {
  const originalFetch = globalThis.fetch;
  try {
    for (const body of ["<html>Unavailable</html>", JSON.stringify({ message: "   " })]) {
      globalThis.fetch = async () => new Response(body, { status: 503 });
      const lost = await streamResumeFeedback("Resume source", undefined, () => undefined);
      assert.equal(lost.ok, false);
      assert.equal(lost.attemptConsumed, undefined);
      assert.match(lost.message ?? "", /^Your report didn’t come through\..+Check My reports before running it again\.$/);
      assert.doesNotMatch(lost.message ?? "", /503|try again/i);
    }

    globalThis.fetch = async () => responseFor([
      { type: "chunk", content: '{"score":91,"summary":"partial and unvalidated"}' },
      {
        type: "complete",
        ok: true,
        data: { ...structuredClone(schemaValidReport), unknown_terminal_field: "must not escape" },
      },
    ]);
    const canonical = await capturePartials([], (partials) => streamResumeFeedback(
      "Resume source",
      undefined,
      (_text, partial) => partials.push(partial),
    ), schemaValidReport.score);
    assert.equal(canonical.report?.score_label, "Mostly clear", "the client must return canonical schema output");

    // The wait screen shows only phases the server reports, in order; unknown ones are ignored.
    globalThis.fetch = async () => responseFor([
      { type: "meta", attempt_consumed: false },
      { type: "stage", stage: "reading" },
      { type: "stage", stage: "writing" },
      { type: "stage", stage: "almost-done" },
      { type: "stage", stage: "checking" },
      // What is final after validation; informational, never the report.
      { type: "preview", first_impression: "Early verdict", score: 12, score_label: "Hard to read", critical_miss: { fix: "x", why: "y", evidence: { excerpt: "z", section: "Experience" } } },
      { type: "stage", stage: "severity" },
      { type: "complete", ok: true, data: structuredClone(schemaValidReport) },
    ]);
    const stages: string[] = [];
    const staged = await streamResumeFeedback("Resume source", undefined, () => undefined, "resume", {
      onStage: (stage) => stages.push(stage),
    });
    assert.ok(staged.ok, "stage and preview events must not interfere with completion");
    assert.equal(staged.report?.score, schemaValidReport.score, "a preview never becomes the report");
    assert.deepEqual(stages, ["sending", "reading", "writing", "checking", "severity"],
      "the severity check is a stage of its own, after the report has validated");
    assert.equal(
      (canonical.report as unknown as Record<string, unknown>).unknown_terminal_field,
      undefined,
      "unvalidated report fields must not cross the client boundary",
    );

    for (const malformedComplete of [
      { type: "complete", ok: true, data: { contract_version: "v2", score: 77, summary: "partial" } },
      { type: "complete", ok: true, data: { ...structuredClone(schemaValidReport), contract_version: "v1" } },
      { type: "complete", data: structuredClone(schemaValidReport) },
      { type: "complete", ok: false, data: structuredClone(schemaValidReport) },
    ]) {
      globalThis.fetch = async () => responseFor([malformedComplete]);
      const malformed = await streamResumeFeedback("Resume source", undefined, () => undefined);
      assert.equal(malformed.ok, false, "an invalid complete event must not expose a report");
      assert.equal(malformed.report, undefined);
      assert.equal(malformed.errorCode, "STREAM_COMPLETION_INVALID");
      assert.equal(malformed.attemptConsumed, true, "a terminal completion follows the committed attempt boundary");
      assert.match(malformed.message || "", /completed safely/i);
    }

    const legacyIdeasReport = {
      questions: ["What scope can you verify?"],
      notes: ["Keep the answer source-bound."],
      how_to_use: "Use the prompt to find missing context.",
    };
    globalThis.fetch = async () => responseFor([{
      type: "complete",
      data: legacyIdeasReport,
    }]);
    const legacyIdeas = await streamResumeFeedback(
      "Resume source",
      undefined,
      () => undefined,
      "resume_ideas",
    );
    assert.equal(legacyIdeas.ok, true, "strict v2 validation must not break legacy non-resume modes");
    assert.deepEqual(legacyIdeas.report, legacyIdeasReport);

    const eofComplete = JSON.stringify({
      type: "complete",
      ok: true,
      data: structuredClone(schemaValidReport),
    });
    let eofPull = 0;
    globalThis.fetch = async () => new Response(new ReadableStream<Uint8Array>({
      pull(controller) {
        eofPull += 1;
        if (eofPull === 1) {
          controller.enqueue(new TextEncoder().encode(eofComplete.slice(0, 47)));
          return;
        }
        if (eofPull === 2) {
          controller.enqueue(new TextEncoder().encode(eofComplete.slice(47)));
          return;
        }
        controller.close();
      },
    }), { status: 200 });
    const completedAtEof = await streamResumeFeedback("Resume source", undefined, () => undefined);
    assert.equal(completedAtEof.ok, true, "a canonical complete event may end at EOF without a trailing newline");
    assert.equal(completedAtEof.report?.score, schemaValidReport.score);

    const completedThenStopped = new AbortController();
    let terminalStreamCanceled = false;
    globalThis.fetch = async () => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(`${JSON.stringify({
          type: "complete",
          ok: true,
          data: structuredClone(schemaValidReport),
          report_id: "report-terminal",
        })}\n`));
        completedThenStopped.abort();
      },
      cancel() {
        terminalStreamCanceled = true;
      },
    }), { status: 200 });
    const terminal = await Promise.race([
      streamResumeFeedback(
        "Resume source", undefined, () => undefined, "resume", { signal: completedThenStopped.signal },
      ),
      new Promise<never>((_resolve, reject) => setTimeout(() => reject(new Error("complete event did not terminate")), 100)),
    ]);
    assert.equal(terminal.ok, true, "an authoritative complete event must beat a later caller abort");
    assert.equal(terminal.aborted, undefined);
    assert.equal(terminal.reportId, "report-terminal");
    assert.equal(terminal.report?.report_id, "report-terminal", "existing report metadata must stay on the report object");
    await Promise.resolve();
    assert.equal(terminalStreamCanceled, true, "the reader should be released without waiting for EOF");

    // A LinkedIn profile review is the resume stream with its document named: the same canonical report,
    // no raw partials.
    let profileBody: any = null;
    globalThis.fetch = async (_input: any, init?: any) => {
      profileBody = JSON.parse(String(init?.body || "{}"));
      return responseFor([
        { type: "chunk", content: '{"score":92,"summary":"partial and unvalidated"}' },
        { type: "complete", ok: true, data: structuredClone(schemaValidReport) },
      ]);
    };
    await capturePartials([], (partials) => streamResumeFeedback(
      "Profile source",
      undefined,
      (_text, partial) => partials.push(partial),
      "resume",
      { document: "linkedin" },
    ), schemaValidReport.score);
    assert.equal(profileBody?.document, "linkedin", "a profile review must name its document in the request");

    const failedPartials: unknown[] = [];
    globalThis.fetch = async () => responseFor([
      { type: "chunk", content: '{"score":99,"summary":"must stay private"}' },
      {
        type: "error",
        errorCode: "VALIDATION_FAILED",
        message: "Evidence validation failed",
        attempt_consumed: true,
      },
    ]);
    const failed = await streamResumeFeedback(
      "Resume source",
      undefined,
      (_text, partial) => failedPartials.push(partial),
    );
    assert.equal(failed.ok, false);
    assert.equal(failed.attemptConsumed, true, "post-provider failures must disclose that the attempt was consumed");
    assert.deepEqual(failedPartials, [], "resume failure paths must invoke no raw callbacks");

    globalThis.fetch = async () => responseFor([
      { type: "meta", attempt_consumed: true },
      { type: "chunk", content: '{"score":99}' },
    ]);
    const ended = await streamResumeFeedback("Resume source", undefined, () => undefined);
    assert.equal(ended.ok, false);
    assert.equal(ended.errorCode, "STREAM_TRANSPORT_ERROR");
    assert.equal(ended.attemptConsumed, true, "EOF after consumed metadata must retain attempt state");
    assert.match(ended.message || "", /connection dropped/i);

    const pendingEnded = await (async () => {
      globalThis.fetch = async () => responseFor([{ type: "meta", attempt_consumed: false }]);
      return streamResumeFeedback("Resume source", undefined, () => undefined);
    })();
    assert.equal(pendingEnded.errorCode, "STREAM_TRANSPORT_ERROR");
    assert.equal(pendingEnded.attemptConsumed, undefined, "initial pending metadata must not be mistaken for a restored attempt");

    let reads = 0;
    globalThis.fetch = async () => new Response(new ReadableStream<Uint8Array>({
      pull(controller) {
        reads += 1;
        if (reads === 1) {
          controller.enqueue(new TextEncoder().encode('{"type":"meta","attempt_consumed":true}\n'));
          return;
        }
        controller.error(new DOMException("Canceled", "AbortError"));
      },
    }), {
      status: 200,
      headers: { "x-riyp-attempt-consumed": "1" },
    });
    const transportAbort = await streamResumeFeedback("Resume source", undefined, () => undefined);
    assert.equal(transportAbort.aborted, undefined, "a transport AbortError is not a user cancellation without an aborted client signal");
    assert.equal(transportAbort.errorCode, "STREAM_TRANSPORT_ERROR");
    assert.equal(transportAbort.attemptConsumed, true, "transport failure after consumed metadata must retain attempt state");

    reads = 0;
    globalThis.fetch = async () => new Response(new ReadableStream<Uint8Array>({
      pull(controller) {
        reads += 1;
        if (reads === 1) {
          controller.enqueue(new TextEncoder().encode('{"type":"meta","attempt_consumed":true}\n'));
          return;
        }
        controller.error(new Error("socket reset"));
      },
    }), { status: 200 });
    const socketReset = await streamResumeFeedback("Resume source", undefined, () => undefined);
    assert.equal(socketReset.aborted, undefined);
    assert.equal(socketReset.errorCode, "STREAM_TRANSPORT_ERROR");
    assert.equal(socketReset.attemptConsumed, true, "socket reset must preserve the latest consumed disposition");

    globalThis.fetch = async () => new Response(new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.error(new Error("socket reset before metadata"));
      },
    }), { status: 200 });
    const unknownSocketReset = await streamResumeFeedback("Resume source", undefined, () => undefined);
    assert.equal(unknownSocketReset.errorCode, "STREAM_TRANSPORT_ERROR");
    assert.equal(unknownSocketReset.attemptConsumed, undefined, "socket reset without authoritative metadata must remain unknown");

    const clientController = new AbortController();
    reads = 0;
    globalThis.fetch = async () => new Response(new ReadableStream<Uint8Array>({
      pull(controller) {
        reads += 1;
        if (reads === 1) {
          controller.enqueue(new TextEncoder().encode('{"type":"meta","attempt_consumed":false}\n'));
          return;
        }
        clientController.abort();
        controller.error(new DOMException("Canceled", "AbortError"));
      },
    }), { status: 200 });
    const clientCanceled = await streamResumeFeedback(
      "Resume source", undefined, () => undefined, "resume", { signal: clientController.signal },
    );
    assert.equal(clientCanceled.aborted, true, "only the caller-owned aborted signal may mark a result canceled");
    assert.equal(clientCanceled.attemptConsumed, undefined, "pending pre-commit metadata must remain unknown after cancel");

    globalThis.fetch = async () => responseFor([{
      type: "error",
      errorCode: "CLIENT_CANCELED",
      message: "Analysis stopped. Your report credit was restored.",
      attempt_consumed: false,
      credit_restored: true,
    }]);
    const restored = await streamResumeFeedback("Resume source", undefined, () => undefined);
    assert.equal(restored.errorCode, "CLIENT_CANCELED");
    assert.equal(restored.attemptConsumed, false, "only an authoritative restored error may resolve the disposition to false");
    assert.equal(restored.creditRestored, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

run()
  .then(() => console.log("stream completion contract tests passed"))
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
