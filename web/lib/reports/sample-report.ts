import type { ReportData } from "@/components/workspace/report/ReportTypes";
import { isWorklistReport, WorklistReportSchema, type WorklistReport } from "../llm/worklist-schema";
import { JORDAN_REVIEWS_LINE } from "../marketing/jordan-example";

// Jordan's question about "those reviews" draws on the previous bullet. The sample
// contract test checks this pair against the resume without shipping the fixture.
export function withJordanSampleContext<T>(report: T): T {
  if (!isWorklistReport(report) || report.document === "linkedin" || report.display_context) return report;
  const above = JORDAN_REVIEWS_LINE;
  const matches = report.cards.filter((card) => card.line === "Team player with excellent communication skills");
  const [target] = matches;
  if (matches.length !== 1 || target.kind !== "line" || !target.example.startsWith(`${above} `)) return report;

  const display_context: WorklistReport["display_context"] = {
    elapsed_ms: 0, // A sample has no live read time.
    clips: report.cards.map((card) => card === target ? { above } : {}),
  };
  return { ...report, display_context };
}

export function assertSampleReportResponseOk(response: Pick<Response, "ok" | "status">) {
  if (!response.ok) {
    throw new Error(`Sample report request failed with status ${response.status}.`);
  }
}

export async function fetchSampleReport(fetcher: typeof fetch = fetch): Promise<ReportData> {
  const response = await fetcher("/sample-report.json");
  assertSampleReportResponseOk(response);

  const data: unknown = await response.json();
  if (isWorklistReport(data) && WorklistReportSchema.safeParse(data).success) {
    return withJordanSampleContext(data);
  }
  if (
    !data
    || typeof data !== "object"
    || typeof (data as { score?: unknown }).score !== "number"
    || !Array.isArray((data as { top_fixes?: unknown }).top_fixes)
    || !Array.isArray((data as { rewrites?: unknown }).rewrites)
  ) {
    throw new Error("Sample report response did not match the report contract.");
  }

  return data as ReportData;
}
