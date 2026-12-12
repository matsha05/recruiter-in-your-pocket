import { isWorklistReport, QUOTED_KINDS, type WorklistReport } from "../llm/worklist-schema";
import { redactText } from "../redaction";
import { candidateNameOf } from "./report-opening";

export type LineContext = { above?: string; below?: string };

function sourceLines(text: string) {
  return text.split(/\r\n?|\n/u).map((line) => line.trim().replace(/^[-•*]\s+/u, "")).filter(Boolean);
}

/** Don't attach a different job's dates to a quote that appears in two places. */
function around(lines: string[], line: string): LineContext {
  const normalize = (s: string) => s.trim().replace(/^[-•*]\s+/u, "").replace(/\s+/gu, " ").toLowerCase();
  const key = normalize(line);
  if (!key) return {};
  const matches = lines.flatMap((value, i) => normalize(value).includes(key) ? [i] : []);
  if (matches.length !== 1) return {};
  const i = matches[0];
  const context: LineContext = {};
  if (i > 0) context.above = lines[i - 1];
  if (i + 1 < lines.length) context.below = lines[i + 1];
  return context;
}

export function neighbours(text: string | undefined, line: string) {
  return text ? around(sourceLines(text), line) : {};
}

// Only carry short, displayed excerpts alongside their card, never a copy of the input.
// Exclude the contact block and ambiguous matches. Shared views omit this entire field.
function safeExcerpt(value: string | undefined): string | undefined {
  if (!value || value.length > 200 || redactText(value) !== value) return;
  if (/@|https?:|www\.|\b(?:phone|email|address|contact|linkedin|github)\b|\d{3}[-. ]\d{2}[-. ]\d{4}|\b\d+\s+.*\b(?:street|st|road|rd|ave|avenue|drive|dr|lane|ln|blvd)\b/iu.test(value)) return;
  return value;
}

export function withReportContext<T>(payload: T, text: string, elapsedMs: number): T {
  if (!isWorklistReport(payload) || payload.document === "linkedin") return payload;
  const lines = sourceLines(text);
  const name = candidateNameOf(text);
  const clips = payload.cards.map((card) => {
    if (!QUOTED_KINDS.has(card.kind)) return {};
    const { above, below } = around(lines, card.line);
    const result: LineContext = {};
    const previous = safeExcerpt(above);
    const next = safeExcerpt(below);
    if (previous && previous !== lines[0]) result.above = previous;
    if (next) result.below = next;
    return result;
  });
  const context: WorklistReport["display_context"] = {
    ...(name ? { name } : {}),
    elapsed_ms: Math.max(0, Math.round(elapsedMs)),
    clips,
  };
  return { ...payload, display_context: context };
}
