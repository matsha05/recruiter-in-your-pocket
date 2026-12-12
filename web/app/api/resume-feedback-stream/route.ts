import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { maybeCreateSupabaseServerClient } from "@/lib/supabase/serverClient";
import {
    ANONYMOUS_ID_COOKIE,
    FREE_COOKIE,
    ensureAnonymousIdentity,
    getCurrentMonthKey,
    parseAnonymousIdentityCookie,
    parseFreeCookie
} from "@/lib/backend/freeCookie";
import {
    anonymousNetworkHashFromRequest,
    attachAnonymousIdentityCookie,
    hashAnonymousIdentity,
} from "@/lib/billing/anonymousIdentity";
import { streamJson } from "@/lib/llm/orchestrator";
import {
    increaseReasoningEffort,
    resolveReasoningEffortForMode,
} from "@/lib/llm/model-config";
import { prepareResumeStreamPrompt } from "@/lib/llm/resumeStreamPrompt";
import { validateResumeStreamOutput } from "@/lib/llm/validateResumeStreamOutput";
import { validateResumeFeedbackRequest } from "@/lib/backend/validation";
import type { GenerationStage } from "@/lib/generation-stage";
import { reportPreview } from "@/lib/reports/report-preview";
import { hashForLogs, logError, logInfo, logWarn } from "@/lib/observability/logger";
import { getRequestId, routeLabel } from "@/lib/observability/requestContext";
import { captureOperationalError } from "@/lib/observability/operations";
import { classifyReportFailure, latencyBucketFor, recordLaunchSignal, stageStopwatch } from "@/lib/observability/launchSignals";
import { createSupabaseAdminClient } from "@/lib/supabase/adminClient";
import { rateLimitAsync } from "@/lib/security/rateLimit";
import { readJsonWithLimit } from "@/lib/security/requestBody";
import { resolveEffectiveJobDescription } from "@/lib/security/effectiveJobDescription";
import { isDevelopmentPaywallBypassEnabled } from "@/lib/billing/access";
import { generationOperationDigest, requireAuthenticatedGenerationOperationId } from "@/lib/billing/generationOperation";
import { withGenerationAccessOutcome } from "@/lib/billing/generationFailureCopy";
import {
    generationStreamHeaders,
    singleGenerationStreamEvent,
} from "@/lib/billing/generationRouteResponse";
import {
    ACCESS_UNAVAILABLE_MESSAGE,
    assertGenerationAccessDependencies,
    assertGenerationAuthLookup,
    commitGenerationAccess,
    markGenerationProviderCallStarted,
    releaseGenerationAccess,
    releaseReasonForError,
    reserveGenerationAccess,
    type GenerationAccessReservation,
    type GenerationAccessRpcClient,
} from "@/lib/billing/generationAccess";
import { linkReportRevision, loadOwnedTrustedReport, persistGeneratedReport, resolveUserSavedJobId } from "@/lib/reports/generated-report-store";
import { makeValidatedReportReceipt } from "@/lib/reports/report-receipt";
import { finalizeAuthenticatedGeneratedReport } from "@/lib/reports/finalize-generated-report";
import { finalizeAnonymousGeneratedReport } from "@/lib/reports/finalize-anonymous-generated-report";
import { requireAnonymousReportRecoveryId } from "@/lib/reports/anonymous-report-recovery-requirement";
import { severityCheckReport } from "@/lib/reports/severity-check-report";
import { askFirstOffered, isAskFirstEnabled } from "@/lib/reports/ask-first";
import { reserveRebuild } from "@/lib/reports/ask-first-rebuild";
import { reservePostingRead, withSavedScore } from "@/lib/reports/posting-read";
import { resumePromptVersion, resumeSchemaVersion } from "@/lib/reports/report-shape";
import { withReportContext } from "@/lib/reports/report-context";
import { withScreenerText } from "@/lib/reports/screener-text";
import { LINKEDIN_REPORT_RESPONSE_FORMAT } from "@/lib/llm/worklist-schema";
import { looksLikeLinkedInExport, NOT_A_LINKEDIN_EXPORT_MESSAGE, withReportDocument } from "@/lib/reports/report-document";
import { isLaunchFlagEnabled } from "@/lib/launch/flags";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Worst case: main call 90 s, one incomplete retry, a repair call, the severity check and persistence.
export const maxDuration = 300;
export async function POST(request: Request) {
    const request_id = getRequestId(request);
    const { method, path } = routeLabel(request);
    const route = `${method} ${path}`;
    const startedAt = Date.now();
    // Where the wait goes, per stage, as Sentry distributions (monitoring.md, "The wait").
    const stages = stageStopwatch({ endpoint: "stream", viewer: () => (user ? "signed_in" : "anonymous") }, () => Date.now());
    logInfo({ msg: "http.request.started", request_id, route, method, path });
    const cookieStore = await cookies();
    const anonymousIdentityCookie = cookieStore.get(ANONYMOUS_ID_COOKIE)?.value;
    const hadAnonymousIdentity = Boolean(parseAnonymousIdentityCookie(anonymousIdentityCookie));
    const anonymousIdentity = ensureAnonymousIdentity(anonymousIdentityCookie);
    const respond = <T extends NextResponse>(response: T) =>
        attachAnonymousIdentityCookie(response, anonymousIdentity.cookieValue);
    const anonymousShadowHash = anonymousNetworkHashFromRequest(request);
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || `request:${request_id}`;
    const rl = await rateLimitAsync(`ip:${hashForLogs(ip)}:${path}`, 20, 60_000);
    if (!rl.ok) {
        const res = NextResponse.json(
            { ok: false, errorCode: "RATE_LIMITED", message: "Too many requests. Try again shortly." },
            { status: 429 }
        );
        res.headers.set("x-request-id", request_id);
        res.headers.set("retry-after", String(Math.ceil(rl.resetMs / 1000)));
        logWarn({
            msg: "http.request.completed",
            request_id,
            route,
            method,
            path,
            status: 429,
            latency_ms: Date.now() - startedAt,
            outcome: "rate_limited"
        });
        return respond(res);
    }
    let body: any = null;
    try {
        body = await readJsonWithLimit<any>(request, 128 * 1024);
    } catch (err: any) {
        const status = err?.httpStatus || 400;
        const res = NextResponse.json({ ok: false, errorCode: err?.code || "INVALID_REQUEST", message: err?.message || "Invalid request" }, { status });
        res.headers.set("x-request-id", request_id);
        logInfo({
            msg: "http.request.completed",
            request_id,
            route,
            method,
            path,
            status,
            latency_ms: Date.now() - startedAt,
            outcome: status === 413 ? "validation_error" : "validation_error"
        });
        return respond(res);
    }
    const validation = validateResumeFeedbackRequest(body);
    if (!validation.ok || !validation.value) {
        logInfo({
            msg: "http.request.completed",
            request_id,
            route,
            method,
            path,
            status: 400,
            latency_ms: Date.now() - startedAt,
            outcome: "validation_error"
        });
        return respond(singleGenerationStreamEvent(request_id, {
            type: "error",
            errorCode: "VALIDATION_ERROR",
            message: withGenerationAccessOutcome(
                validation.message || "We couldn't read that request. Check the resume text and try again.",
                false,
            ),
            access_consumed: false,
        }));
    }
    const { text, mode, rebuild, document, postingRead } = validation.value;
    // A rebuild and a posting read on the pass both run without a reservation and spend nothing.
    const unmetered = Boolean(rebuild) || Boolean(postingRead);
    // A LinkedIn profile review is the resume report's pipeline with its own prompt (Nov 10, 2026). It has no
    // rebuild, and is refused before any report is set aside when the flag is off or the text isn't LinkedIn's
    // own PDF export. It takes a posting like a resume does (Nov 11, 2026): the review then lists that job's
    // search words the profile lacks.
    const jobDescription = validation.value.jobDescription;
    const responseFormat = document ? LINKEDIN_REPORT_RESPONSE_FORMAT : undefined;
    if (document) {
        const refusal = !isLaunchFlagEnabled("linkedInReview")
            ? { errorCode: "FEATURE_DISABLED", message: "LinkedIn profile reviews aren't available right now." }
            : rebuild
                ? { errorCode: "VALIDATION_ERROR", message: "A LinkedIn profile review can't be rewritten from answers." }
                : !looksLikeLinkedInExport(text)
                    ? { errorCode: "VALIDATION_ERROR", message: NOT_A_LINKEDIN_EXPORT_MESSAGE }
                    : null;
        if (refusal) {
            return respond(singleGenerationStreamEvent(request_id, {
                type: "error",
                errorCode: refusal.errorCode,
                message: withGenerationAccessOutcome(refusal.message, false),
                access_consumed: false,
            }));
        }
    }
    const effectiveJobDescription = resolveEffectiveJobDescription(jobDescription);
    if (rebuild && mode !== "resume") {
        return respond(singleGenerationStreamEvent(request_id, {
            type: "error",
            errorCode: "VALIDATION_ERROR",
            message: withGenerationAccessOutcome("A report can only be written from answers in resume mode.", false),
            access_consumed: false,
        }));
    }
    const reportSignal = (viewerSignedIn: boolean) => ({
        mode,
        viewer: viewerSignedIn ? "signed_in" as const : "anonymous" as const,
        has_jd: effectiveJobDescription.hasValue ? "yes" as const : "no" as const,
        endpoint: "stream" as const,
    });
    // A first attempt is one whose signed cookie records no free report this month.
    let firstAttempt: "yes" | "no" | "unknown" = "unknown";
    const requestedSavedJobId = typeof body?.savedJobId === "string" ? body.savedJobId : null;
    const requestedOperationId = typeof body?.operation_id === "string" ? body.operation_id : null;
    let authenticatedOperationId: string | null = null;
    let supabase: Awaited<ReturnType<typeof maybeCreateSupabaseServerClient>> = null;
    let user: any = null;
    let savedJobId: string | null = null;
    let accessReservation: GenerationAccessReservation | null = null;
    let reservationAdmin: GenerationAccessRpcClient | null = null;
    let bypass = false;
    let requestedRecoveryId: string | null = null;
    let user_id: string | undefined;
    try {
        supabase = await maybeCreateSupabaseServerClient();
        const admin = createSupabaseAdminClient();
        reservationAdmin = admin;
        assertGenerationAccessDependencies({
            authClientAvailable: Boolean(supabase),
            adminClientAvailable: Boolean(admin),
        });

        const userData = supabase
            ? await supabase.auth.getUser()
            : { data: { user: null }, error: null };
        assertGenerationAuthLookup("error" in userData ? userData.error : null);
        user = userData.data.user || null;
        user_id = user?.id ? hashForLogs(user.id) : undefined;
        savedJobId = user && supabase
            ? await resolveUserSavedJobId(supabase, user.id, requestedSavedJobId)
            : null;

        const freeParsed = parseFreeCookie(cookieStore.get(FREE_COOKIE)?.value);
        const freeMeta = freeParsed || {
            used: 0,
            last_free_ts: null,
            reset_month: getCurrentMonthKey(),
            needs_reset: true,
        };

        bypass = isDevelopmentPaywallBypassEnabled();
        if (!user) firstAttempt = freeMeta.used === 0 ? "yes" : "no";
        // A rebuild (ask-first) is bound to the first report instead of a recovery or operation of its own.
        requestedRecoveryId = requireAnonymousReportRecoveryId({
            mode, userId: user?.id || null, bypass: bypass || unmetered, recoveryId: body?.recovery_id,
        });
        if (mode === "resume" && !user && !bypass && !hadAnonymousIdentity) {
            recordLaunchSignal("riyp.free_gate.check", {
                result: "identity_retry", reason: "none", first_attempt: firstAttempt, viewer: "anonymous",
            });
            return respond(singleGenerationStreamEvent(request_id, {
                type: "error",
                errorCode: "ANONYMOUS_IDENTITY_REQUIRED",
                message: "Your browser is ready. Try creating your report again.",
                access_consumed: false,
                attempt_consumed: false,
                attempt_disposition: "restored",
            }, 409));
        }
        authenticatedOperationId = requireAuthenticatedGenerationOperationId({
            mode, userId: user?.id, bypass: bypass || unmetered, operationId: requestedOperationId,
        });
        accessReservation = rebuild ? await reserveRebuild({
            rebuild,
            text,
            userId: user?.id || null,
            admin,
            anonymousIdentityHash: user ? null : hashAnonymousIdentity(anonymousIdentity.identity),
        }) : postingRead ? await reservePostingRead({
            reportId: postingRead.reportId,
            text,
            hasPosting: effectiveJobDescription.hasValue,
            userId: user?.id || null,
            admin,
        }) : await reserveGenerationAccess({
            userId: user?.id || null,
            admin,
            reportKind: mode === "resume_ideas" ? "resume_ideas" : "resume_feedback",
            bypass,
            freeMeta,
            anonymousIdentityHash: user
                ? null
                : hashAnonymousIdentity(anonymousIdentity.identity),
            anonymousShadowHash: user ? null : anonymousShadowHash,
            operationId: authenticatedOperationId,
            requestDigest: user && mode === "resume" ? generationOperationDigest({
                mode, text, jobDescription, savedJobId: requestedSavedJobId,
            }) : null,
        });

        if (accessReservation.access === "preview") {
            recordLaunchSignal("riyp.free_gate.check", {
                result: "blocked",
                reason: accessReservation.freeGate ?? "unknown",
                first_attempt: firstAttempt,
                viewer: user ? "signed_in" : "anonymous",
            });
            logInfo({
                msg: "http.request.completed",
                request_id,
                route,
                method,
                path,
                status: 402,
                latency_ms: Date.now() - startedAt,
                outcome: "provider_error",
                user_id,
            });
            return respond(singleGenerationStreamEvent(request_id, {
                type: "error",
                errorCode: "PAYWALL_REQUIRED",
                message: "You've used your free report. The Job Search Pass is five more reports, good for 90 days.",
                access_consumed: false,
                attempt_consumed: false,
                attempt_disposition: "not_started",
                operation_id: authenticatedOperationId || requestedRecoveryId,
            }, 402));
        }
    } catch (err: any) {
        const code = err?.code || "ACCESS_DEPENDENCY_UNAVAILABLE";
        // A pending operation is a retry still in flight, not an outcome.
        if (code !== "GENERATION_OPERATION_PENDING") {
            recordLaunchSignal("riyp.report.outcome", {
                ...reportSignal(Boolean(user)),
                outcome: "failed",
                failure: classifyReportFailure({ code, name: err?.name }),
                error_code: String(code),
                latency_bucket: latencyBucketFor(startedAt),
            });
        }
        const message = withGenerationAccessOutcome(
            err?.message || ACCESS_UNAVAILABLE_MESSAGE,
            false,
        );
        logError({
            msg: "http.request.completed",
            request_id,
            route,
            method,
            path,
            status: err?.httpStatus || 503,
            latency_ms: Date.now() - startedAt,
            outcome: "internal_error",
            err: { name: err?.name || "GenerationAccessError", message, code: String(code) },
        });
        return respond(singleGenerationStreamEvent(request_id, {
            type: "error",
            errorCode: code,
            message,
            access_consumed: false,
            operation_id: code === "GENERATION_OPERATION_TERMINAL" ? requestedOperationId : null,
        }, err?.httpStatus || 503));
    }
    if (!accessReservation) {
        return respond(singleGenerationStreamEvent(request_id, {
            type: "error",
            errorCode: "ACCESS_RESERVATION_FAILED",
            message: withGenerationAccessOutcome(
                "We couldn't set aside a report for you just now. Nothing was used. Try again in a minute.",
                false,
            ),
            access_consumed: false,
        }));
    }

    const grantedReservation = accessReservation;
    if (!bypass && !unmetered) {
        recordLaunchSignal("riyp.free_gate.check", {
            result: "allowed", reason: "none", first_attempt: firstAttempt, viewer: user ? "signed_in" : "anonymous",
        });
    }
    const access = grantedReservation.access;
    const accessTier = grantedReservation.accessTier;
    const activePass = grantedReservation.activePass;
    const freeUsesRemaining = grantedReservation.freeUsesRemaining;
    const anonymousRecoveryId = mode === "resume"
        && grantedReservation.entitlementKind === "anonymous_free"
        ? requestedRecoveryId
        : null;
    authenticatedOperationId = grantedReservation.operationId === authenticatedOperationId
        ? authenticatedOperationId
        : null;
    if (user && grantedReservation.recoveredReportId) {
        try {
            const recoveredReport = await loadOwnedTrustedReport(
                reservationAdmin, user.id, grantedReservation.recoveredReportId,
            );
            return respond(singleGenerationStreamEvent(request_id, {
                type: "complete",
                ok: true,
                data: recoveredReport,
                report_id: grantedReservation.recoveredReportId,
                report_receipt: null,
                recovery_id: null,
                operation_id: authenticatedOperationId,
            }));
        } catch {
            return respond(singleGenerationStreamEvent(request_id, {
                type: "error",
                errorCode: "REPORT_PERSISTENCE_FAILED",
                message: withGenerationAccessOutcome(
                    "The completed report could not be recovered safely.", true,
                ),
                access_consumed: true,
                attempt_consumed: true,
                attempt_disposition: "consumed",
            }));
        }
    }

    // Access is fully resolved before ReadableStream.start. The shared ledger
    // holds concurrent anonymous attempts; /api/free-status syncs the signed
    // cookie only after a successful commit.
    const encoder = new TextEncoder();
    let accumulatedJson = "";
    let reservationCommitted = false;
    let reportId: string | null = null;
    const generationController = new AbortController();
    const abortFromRequest = () => generationController.abort(request.signal.reason);
    if (request.signal.aborted) abortFromRequest();
    else request.signal.addEventListener("abort", abortFromRequest, { once: true });
    const throwIfClientDisconnected = () => {
        if (!generationController.signal.aborted) return;
        const error = new Error("Report generation was canceled.");
        error.name = "AbortError";
        throw error;
    };

    const stream = new ReadableStream({
        async start(controller) {
            // Progress is informational; a closed stream must not fail the report.
            const sendStage = (stage: GenerationStage) => {
                try {
                    controller.enqueue(encoder.encode(JSON.stringify({ type: "stage", stage }) + "\n"));
                } catch { /* the client is gone; cancellation is handled below */ }
            };
            const sendPreview = (payload: unknown) => {
                const preview = reportPreview(payload);
                if (!preview) return;
                try {
                    controller.enqueue(encoder.encode(JSON.stringify({ type: "preview", ...preview }) + "\n"));
                } catch { /* the client is gone; cancellation is handled below */ }
            };
            try {
                controller.enqueue(encoder.encode(JSON.stringify({
                    type: "meta",
                    request_id,
                    access,
                    access_tier: accessTier,
                    user: user ? { email: user.email } : null,
                    has_job_description: effectiveJobDescription.hasValue,
                    bypass,
                    attempt_consumed: reservationCommitted,
                    attempt_disposition: reservationCommitted ? "consumed" : "pending",
                    recovery_id: anonymousRecoveryId,
                }) + "\n"));

                stages.lap("gates");
                const { messages, model, canonicalResumeText } = await prepareResumeStreamPrompt({
                    text,
                    mode,
                    jobDescription,
                    document,
                    requestId: request_id,
                    route,
                    userIdForLogs: user_id,
                });
                await markGenerationProviderCallStarted(grantedReservation);
                stages.lap("prompt");
                sendStage("reading");
                const maxIncompleteRetries = 1;
                for (let streamAttempt = 0; streamAttempt <= maxIncompleteRetries; streamAttempt++) {
                    let writing = false;
                    try {
                        for await (const ev of streamJson({
                            ctx: { request_id, user_id, route },
                            task: mode === "resume_ideas" ? "resume_ideas" : "resume_feedback",
                            mode,
                            model,
                            prompt_version: mode === "resume_ideas" ? "resume_ideas_v1" : document ? "linkedin_v3" : resumePromptVersion(),
                            schema_version: mode === "resume_ideas" ? "ideas_v1" : resumeSchemaVersion(),
                            messages,
                            signal: generationController.signal,
                            response_format: responseFormat,
                            reasoning_effort: streamAttempt > 0
                                ? increaseReasoningEffort(resolveReasoningEffortForMode(mode, model))
                                : undefined,
                        })) {
                            throwIfClientDisconnected();
                            if (ev.type === "chunk") {
                                accumulatedJson += ev.content;
                                if (!writing) {
                                    writing = true;
                                    sendStage("writing");
                                }
                            }
                        }
                        break;
                    } catch (streamError: any) {
                        if (streamError?.code !== "OPENAI_RESPONSE_INCOMPLETE" || streamAttempt >= maxIncompleteRetries) {
                            throw streamError;
                        }
                        accumulatedJson = "";
                        sendStage("retrying");
                        logWarn({
                            msg: "llm.stream.incomplete_retry",
                            request_id,
                            route,
                            user_id,
                            llm: { model },
                        });
                    }
                }
                throwIfClientDisconnected();
                stages.lap("model");

                sendStage("checking");
                const validated = await validateResumeStreamOutput({
                    raw: accumulatedJson,
                    text: canonicalResumeText,
                    mode,
                    model,
                    messages,
                    requestId: request_id,
                    route,
                    userIdForLogs: user_id,
                    validationOptions: effectiveJobDescription.validationOptions,
                    signal: generationController.signal,
                    responseFormat,
                });
                if (validated.repairMs) stages.record("repair", validated.repairMs);
                stages.lap("validation");
                let anonymousRecovery: Awaited<ReturnType<typeof finalizeAnonymousGeneratedReport>> | null = null;
                if (validated.replacementRaw) {
                    accumulatedJson = validated.replacementRaw;
                }
                throwIfClientDisconnected();
                // What is final once the report has validated: the Verdict, the band and the first Critical Miss.
                // The severity check adds Critical Misses after the first and never changes it, so the wait
                // screen may show these now. Informational, like a stage: only "complete" is the report.
                // A posting read is the same resume read again: it keeps the saved report's score (withSavedScore).
                const read = postingRead ? withSavedScore(validated.payload, grantedReservation.savedReportScore) : validated.payload;
                sendPreview(read);
                // Further Critical Misses, when RIYP_SEVERITY_CHECK is on. Any failure keeps the report as validated.
                // A profile review skips the severity check, which reads a resume report for what it missed.
                const { payload: checkedPayload, outcome: severity } = document ? { payload: read, outcome: null } : await severityCheckReport({
                    payload: read,
                    mode,
                    resumeText: canonicalResumeText,
                    validationOptions: effectiveJobDescription.validationOptions,
                    signal: generationController.signal,
                    endpoint: "stream",
                    ctx: { request_id, route, user_id },
                    onStage: sendStage,
                });
                // Lines written to screening software, found in the text as the person sent it (before the
                // sanitizer redacts them), so the report can tell them first. Kept with the report and its PDF.
                const payload = withReportContext(withReportDocument(withScreenerText(checkedPayload, text, jobDescription), document), text, Date.now() - startedAt);
                if (severity) {
                    const call = severity.call_latency_ms ?? severity.latency_ms;
                    stages.record("severity_call", call, severity.outcome === "error" ? "failed" : "ok");
                    stages.record("severity_merge", Math.max(0, severity.latency_ms - call));
                }
                stages.skip();
                throwIfClientDisconnected();
                const unreserved = grantedReservation.entitlementKind === "bypass" || grantedReservation.entitlementKind === "rebuild" || grantedReservation.entitlementKind === "posting_read";
                if (user && mode === "resume" && !unreserved) {
                    if (!reservationAdmin) throw new Error("Report finalization is unavailable.");
                    const finalized = await finalizeAuthenticatedGeneratedReport({
                        admin: reservationAdmin,
                        reservation: grantedReservation,
                        userId: user.id,
                        payload,
                        resumeText: canonicalResumeText,
                        savedJobId,
                        jobDescriptionText: effectiveJobDescription.persistenceText,
                    });
                    reportId = finalized.reportId;
                    reservationCommitted = true;
                } else if (anonymousRecoveryId) {
                    anonymousRecovery = await finalizeAnonymousGeneratedReport({
                        reservation: grantedReservation,
                        payload,
                        resumeText: canonicalResumeText,
                        recoveryId: anonymousRecoveryId,
                    });
                    reservationCommitted = true;
                } else {
                    // A rebuild is kept as a report of its own; the first report stays as it was.
                    if (user && mode === "resume" && unreserved) {
                        reportId = await persistGeneratedReport({
                            supabase: reservationAdmin,
                            userId: user.id,
                            payload,
                            resumeText: canonicalResumeText,
                            savedJobId,
                            jobDescriptionText: effectiveJobDescription.persistenceText,
                            context: { request_id, route, user_id },
                        });
                    }
                    await commitGenerationAccess(grantedReservation, reservationAdmin);
                    reservationCommitted = true;
                }
                // A re-check of a saved report, or a report written again from its answers, is a version of that report.
                if (user && reportId) {
                    await linkReportRevision({
                        admin: reservationAdmin,
                        userId: user.id,
                        reportId,
                        revisesReportId: rebuild?.reportId ?? (typeof body?.revises_report_id === "string" ? body.revises_report_id : null),
                        context: { request_id, route, user_id },
                    });
                }
                stages.lap("finalize");
                const newFreeUsed = grantedReservation.anonymousCookieMeta?.used
                    ?? (accessTier === "free_full" || (user && freeUsesRemaining === 0) ? 1 : 0);
                const newFreeRemaining = freeUsesRemaining;

                // The page isn't ready: the client shows the questions a recruiter would ask before this
                // report, and may write it again from the answers (ask-first, Nov 5, 2026). Never on a rebuild.
                const askFirst = mode === "resume" && !unmetered && !document && isAskFirstEnabled() && askFirstOffered(payload as Parameters<typeof askFirstOffered>[0]);
                controller.enqueue(encoder.encode(JSON.stringify({
                    type: "complete",
                    ok: true,
                    data: anonymousRecovery?.report ?? payload,
                    report_id: reportId,
                    report_receipt: anonymousRecovery
                        ? null
                        : (reportId ? null : makeValidatedReportReceipt(payload)),
                    recovery_id: anonymousRecovery?.recovery_id ?? null,
                    operation_id: authenticatedOperationId,
                    ask_first: askFirst,
                    rebuilt: Boolean(rebuild),
                    // A posting read on the pass: the client says so, and leaves the report count alone.
                    posting_read: Boolean(postingRead),
                    // A rebuild spends nothing, so it says nothing about what's left.
                    ...(unmetered ? {} : {
                        free_run_index: newFreeUsed,
                        free_uses_remaining: bypass || activePass ? freeUsesRemaining : newFreeRemaining,
                    }),
                }) + "\n"));

                // Recorded before close so the flush is scheduled while the request is still open.
                recordLaunchSignal("riyp.report.outcome", {
                    ...reportSignal(Boolean(user)),
                    outcome: "completed",
                    failure: "none",
                    latency_bucket: latencyBucketFor(startedAt),
                });
                stages.total("ok");
                controller.close();
                logInfo({
                    msg: "http.request.completed",
                    request_id,
                    route,
                    method,
                    path,
                    status: 200,
                    latency_ms: Date.now() - startedAt,
                    outcome: "success",
                    user_id
                });
            } catch (err: any) {
                let accessConsumed: boolean | null = reservationCommitted;
                if (!reservationCommitted) {
                    try {
                        const release = await releaseGenerationAccess(
                            grantedReservation,
                            reservationAdmin,
                            releaseReasonForError(err)
                        );
                        accessConsumed = release.accessConsumed;
                    } catch (releaseErr: any) {
                        accessConsumed = null;
                        logError({
                            msg: "billing.access_release_failed",
                            request_id,
                            route,
                            user_id,
                            outcome: "internal_error",
                            err: {
                                name: releaseErr?.name || "GenerationAccessError",
                                message: releaseErr?.message || "Access release failed",
                                code: String(releaseErr?.code || "ACCESS_RELEASE_FAILED"),
                            },
                        });
                    }
                }
                const code = err?.code || "INTERNAL_SERVER_ERROR";
                recordLaunchSignal("riyp.report.outcome", {
                    ...reportSignal(Boolean(user)),
                    outcome: "failed",
                    failure: classifyReportFailure(err),
                    error_code: String(code),
                    latency_bucket: latencyBucketFor(startedAt),
                });
                stages.total("failed");
                if (code !== "GENERATION_PAUSED" && code !== "GENERATION_BUDGET_EXHAUSTED") {
                    captureOperationalError(err, {
                        operation: "generation.resume_feedback_stream",
                        tags: { error_code: String(code), ...(typeof err?.reason === "string" ? { reason: err.reason } : {}) },
                    });
                }
                const message = code === "OPENAI_TIMEOUT"
                    ? "This is taking longer than usual. Try again in a moment."
                    : code === "OPENAI_NETWORK_ERROR"
                        ? "Connection hiccup. Try again in a moment."
                        : err?.message || "We couldn't finish this report. Try again in a minute.";
                const honestMessage = withGenerationAccessOutcome(message, accessConsumed);
                const attemptDisposition = accessConsumed === true
                    ? "consumed"
                    : accessConsumed === false
                        ? "restored"
                        : "unknown";

                try {
                    controller.enqueue(encoder.encode(JSON.stringify({
                        type: "error",
                        errorCode: code,
                        message: honestMessage,
                        access_consumed: accessConsumed,
                        attempt_consumed: accessConsumed === null ? undefined : accessConsumed,
                        attempt_disposition: attemptDisposition,
                    credit_restored: accessConsumed === false,
                    operation_id: grantedReservation.operationId ?? null,
                }) + "\n"));
                    controller.close();
                } catch {
                    // The client already closed the stream. The entitlement
                    // release above remains the authoritative cleanup.
                }

                logError({
                    msg: "http.request.completed",
                    request_id,
                    route,
                    method,
                    path,
                    status: 500,
                    latency_ms: Date.now() - startedAt,
                    outcome: "internal_error",
                    err: { name: err?.name || "Error", message: err?.message || message, code: String(code), stack: err?.stack }
                });
            } finally {
                request.signal.removeEventListener("abort", abortFromRequest);
            }
        },
        cancel() {
            generationController.abort();
        },
    });

    const headers = new Headers(generationStreamHeaders(request_id));
    if (anonymousRecoveryId) headers.set("x-riyp-recovery-id", anonymousRecoveryId);
    return respond(new NextResponse(stream, { headers }));
}
