import { NextRequest, NextResponse } from "next/server";
import { hashForLogs, logWarn } from "@/lib/observability/logger";
import { rateLimitAsync } from "@/lib/security/rateLimit";
import { readJsonWithLimit } from "@/lib/security/requestBody";
import { isAnswerVersion, isReportId, LINE_ANSWER_LIMITS, lineAnswerEntry, parseLineAnswersPatch, parseStoredLineAnswers } from "@/lib/reports/line-answers";
import { createSupabaseAdminClient } from "@/lib/supabase/adminClient";
import { createSupabaseServerClient } from "@/lib/supabase/serverClient";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(body: unknown, status: number) {
  const response = NextResponse.json(body, { status });
  response.headers.set("Cache-Control", "private, no-store, max-age=0");
  return response;
}

/**
 * Keeps the answers under one Critical Miss, and the revised line, with the reader's saved report
 * (W3). Owner only: the reader's session proves the report is theirs; the service role does the write
 * because the reports table has no owner update policy, on purpose. The body never carries the resume.
 */
export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id: reportId } = await context.params;
  if (!isReportId(reportId)) return json({ ok: false, errorCode: "INVALID_REPORT_ID", message: "Open the report again and try once more." }, 400);

  let body: unknown;
  try {
    body = await readJsonWithLimit(request, LINE_ANSWER_LIMITS.body);
  } catch {
    return json({ ok: false, errorCode: "INVALID_REQUEST", message: "That answer couldn't be read. Try again." }, 400);
  }
  const patch = parseLineAnswersPatch(body);
  if (!patch) return json({ ok: false, errorCode: "INVALID_REQUEST", message: "That answer couldn't be read. Try again." }, 400);

  const supabase = await createSupabaseServerClient();
  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;
  if (!user) return json({ ok: false, errorCode: "AUTH_REQUIRED", message: "Sign in to keep your answers with this report." }, 401);

  const limit = await rateLimitAsync(`user:${hashForLogs(user.id)}:line-answers`, 120, 60 * 60 * 1000);
  if (!limit.ok) {
    const response = json({ ok: false, errorCode: "RATE_LIMITED", message: "Too many changes in a row. Try again in a minute." }, 429);
    response.headers.set("retry-after", String(Math.ceil(limit.resetMs / 1000)));
    return response;
  }

  // Ownership through the reader's own session (the owner-only select policy), then the write.
  const { data: owned, error: ownError } = await supabase
    .from("reports")
    .select("id")
    .eq("id", reportId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (ownError) {
    logWarn({ msg: "line_answers.ownership_failed", supabase: { table: "reports", op: "select", error_code: String(ownError.code || "unknown") } });
    return json({ ok: false, errorCode: "SAVE_FAILED", message: "We couldn't keep that answer. Try again." }, 500);
  }
  if (!owned) return json({ ok: false, errorCode: "REPORT_NOT_FOUND", message: "This report isn't in your account." }, 404);

  const admin = createSupabaseAdminClient();
  if (!admin) return json({ ok: false, errorCode: "SAVE_UNAVAILABLE", message: "Answers can't be kept right now. Your line still works here." }, 503);
  // The precondition belongs to one card, including when it was cleared.
  // Older open tabs have to reload before they can safely edit the report.
  const version = request.headers.get("X-RIYP-Answer-Version");
  const operation = request.headers.get("X-RIYP-Answer-Operation");
  if (!version || !operation) {
    return json({ ok: false, errorCode: "RELOAD_REQUIRED", message: "Copy your answer, then reload to see the latest version." }, 428);
  }
  if ((version !== "empty" && !isAnswerVersion(version)) || !isReportId(operation)) {
    return json({ ok: false, errorCode: "INVALID_REQUEST", message: "Reopen the report to check the latest wording." }, 400);
  }
  const { data: result, error } = await admin.rpc("set_report_line_answer_if_current", {
    p_report_id: reportId,
    p_user_id: user.id,
    p_fix_index: String(patch.fix_index),
    p_entry: patch.clear ? null : lineAnswerEntry(patch),
    p_previous: version === "empty" ? null : version,
    p_operation: operation,
  });
  if (error) {
    logWarn({ msg: "line_answers.store_failed", supabase: { table: "reports", op: "rpc", error_code: String(error.code || "unknown") } });
    return json({ ok: false, errorCode: "SAVE_FAILED", message: "We couldn't keep that answer. Try again." }, 500);
  }
  if (result?.conflict) {
    return json({ ok: false, errorCode: "ANSWER_CHANGED", message: "This line has changed since you opened the report." }, 409);
  }
  if (!result) return json({ ok: false, errorCode: "REPORT_NOT_FOUND", message: "This report isn't in your account." }, 404);
  const updated = result.answers?.[String(patch.fix_index)]?.updated_at;
  if (!isAnswerVersion(updated)) return json({ ok: false, errorCode: "SAVE_FAILED", message: "We couldn’t confirm that save. Try again." }, 500);
  return json({ ok: true, version: updated, lineAnswers: parseStoredLineAnswers(result.answers) || {} }, 200);
}
