import { expect, type Request, type Route } from "@playwright/test";
import {
  isAnswerVersion, mergeLineAnswers, parseAnswerVersions, parseLineAnswersPatch,
  type LineAnswersPatch, type StoredLineAnswersByFix,
} from "../../lib/reports/line-answers";

type AnswerWrite = { patch: LineAnswersPatch; previous: string | null; operation: string };

// Check the on-the-wire shape independently from the server's envelope parser.
// An old API could ignore custom headers and accept an unguarded top-level patch.
export function answerWrite(request: Request): AnswerWrite {
  expect(request.method()).toBe("PATCH");
  expect(Object.keys(request.headers()).filter(name => /^x-riyp-answer-/i.test(name))).toEqual([]);
  const body = request.postDataJSON();
  expect(body).toEqual({
    patch: expect.any(Object),
    previous: body.previous === null ? null : expect.any(String),
    operation: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i),
  });
  expect(body.previous === null || isAnswerVersion(body.previous)).toBe(true);
  return body;
}

// Each successful write advances just that card's version, even after the
// answer itself has been cleared. GET and PATCH share the same fixture.
export function answerStore(initial: StoredLineAnswersByFix = {}) {
  let lineAnswers = initial;
  const answerVersions = parseAnswerVersions(initial);
  const writes: LineAnswersPatch[] = [];
  async function save(route: Route) {
    const { patch, previous } = answerWrite(route.request());
    writes.push(patch);
    const parsed = parseLineAnswersPatch(patch);
    if (!parsed) return route.fulfill({ status: 400, json: { ok: false } });
    const key = String(parsed.fix_index);
    expect(previous).toBe(answerVersions[key] ?? null);
    const now = new Date(Date.parse(previous ?? "2026-12-13T01:00:00.000Z") + 1000);
    const version = now.toISOString();
    lineAnswers = mergeLineAnswers(lineAnswers, parsed, now);
    answerVersions[key] = version;
    await route.fulfill({ json: { ok: true, version } });
  }

  return { save, writes, answerVersions, get lineAnswers() { return lineAnswers; } };
}
