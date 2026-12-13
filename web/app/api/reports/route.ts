import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/serverClient";
import { readJsonWithLimit } from "@/lib/security/requestBody";
import { isLaunchFlagEnabled } from "@/lib/launch/flags";
import { logError } from "@/lib/observability/logger";
import { ResumeFeedbackResponseSchema } from "@/lib/validation/schemas";
import { validatedReportReceiptClaim } from "@/lib/reports/report-receipt";
import { persistReceiptValidatedReport } from "@/lib/reports/generated-report-store";
import { createSupabaseAdminClient } from "@/lib/supabase/adminClient";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const supabase = await createSupabaseServerClient();
    const { data: userData } = await supabase.auth.getUser();
    const user = userData.user;

    if (!user) {
      return NextResponse.json(
        { ok: false, errorCode: "AUTH_REQUIRED", message: "Sign in to view your saved reports." },
        { status: 401 }
      );
    }

    const url = new URL(request.url);
    const limit = Math.min(Number(url.searchParams.get("limit") || 20), 50);

    const { data, error } = await supabase
      .from("reports")
      .select("id, score, score_label, resume_preview, name, target_role, resume_variant, created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(limit);

    if (error) {
      return NextResponse.json(
        { ok: false, errorCode: "FETCH_REPORTS_FAILED", message: "We couldn't load your reports. Refresh and try again." },
        { status: 500 }
      );
    }

    const reports = (data || []).map((r: any) => ({
      id: r.id,
      createdAt: r.created_at,
      score: r.score,
      scoreLabel: r.score_label || undefined,
      resumeSnippet: r.resume_preview || undefined,
      name: r.name || undefined,
      targetRole: r.target_role || undefined,
      resumeVariant: r.resume_variant || undefined
    }));

    return NextResponse.json({ ok: true, reports });
  } catch (error: any) {
    logError({
      msg: "reports.list_failed",
      outcome: "internal_error",
      err: { name: error?.name || "Error", message: error?.message || "Failed to list reports", code: error?.code },
    });
    return NextResponse.json({ ok: false, reports: [] }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const supabase = await createSupabaseServerClient();
    const { data: userData } = await supabase.auth.getUser();
    const sessionUser = userData.user;

    if (!sessionUser) {
      const flagMessage = isLaunchFlagEnabled("guestReportSave")
        ? "Sign in to save this report to your account."
        : "Report saving is available after sign-in.";

      return NextResponse.json(
        { ok: false, errorCode: "AUTH_REQUIRED", message: flagMessage },
        { status: 401 }
      );
    }

    // The header can veto a stale save. Only the session determines ownership.
    const expectedUserId = request.headers.get("x-riyp-expected-user-id");
    if (expectedUserId !== null && expectedUserId !== sessionUser.id) {
      return NextResponse.json({
        ok: false,
        errorCode: "ACCOUNT_CHANGED",
        message: "You’re signed in to a different account. Switch back and try saving again.",
      }, { status: 409 });
    }

    const body = await readJsonWithLimit<any>(request, 256 * 1024);
    const submitted = body?.report;
    if (!submitted || typeof submitted !== "object") {
      return NextResponse.json({ ok: false, errorCode: "INVALID_REPORT", message: "Open the report you want to save, then try again." }, { status: 400 });
    }
    const { report_receipt: receipt, ...reportWithoutReceipt } = submitted;
    const parsed = ResumeFeedbackResponseSchema.safeParse(reportWithoutReceipt);
    const receiptClaim = parsed.success ? validatedReportReceiptClaim(parsed.data, receipt) : null;
    if (!parsed.success || !receiptClaim) {
      return NextResponse.json(
        { ok: false, errorCode: "UNTRUSTED_REPORT", message: "This report cannot be verified. Rerun it while signed in." },
        { status: 409 },
      );
    }
    const reportId = await persistReceiptValidatedReport({
      admin: createSupabaseAdminClient(),
      userId: sessionUser.id,
      payload: parsed.data,
      receiptHash: receiptClaim.receiptHash,
      receiptExpiresAt: receiptClaim.expiresAt,
    });
    return NextResponse.json({ ok: true, reportId });
  } catch (error: any) {
    logError({
      msg: "reports.save_failed",
      outcome: "internal_error",
      err: { name: error?.name || "Error", message: "We couldn’t save this report. Check My reports before you try again.", code: error?.code },
    });
    const status = Number(error?.httpStatus || 0) || 500;
    return NextResponse.json({
      ok: false,
      errorCode: error?.code || "SAVE_REPORT_FAILED",
      message: "We couldn’t save this report. Check My reports before you try again.",
    }, { status });
  }
}
