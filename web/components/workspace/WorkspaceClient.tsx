"use client";

import { useReportPdfExport } from "@/components/reports/useReportPdfExport";
import { hasPdfExportAccess } from "@/lib/billing/entitlements";

import { Activity, useState, useCallback, useEffect, useLayoutEffect, useRef, type SetStateAction } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/components/providers/AuthProvider";
import { useReportExitGuard } from "@/components/reports/report-exit-guard";
import WorkspaceOverlays, { type WorkspaceDialog } from "@/components/workspace/WorkspaceOverlays";
import { toast } from "sonner";
import { Analytics } from "@/lib/analytics";
import { useWorkspaceCommands } from "./hooks/useWorkspaceCommands";
import { useReportExit } from "@/components/reports/ReportExit";
import { useAnswerSaveNotice } from "@/components/reports/AnswerSaveHelp";
import { useWorklistSaves, WorklistSaves } from "./report/worklist/useWorklistSaves";
import { useReportCompletion } from "./hooks/useReportCompletion";
import { useSavedReportRevision } from "./hooks/useSavedReportRevision";
import SavedRevisionNotice from "./SavedRevisionNotice";
import { keepOfferFor, resumeOnFileStateFor, useResumeOnFile } from "./hooks/useResumeOnFile";
import { POSTING_READ_NEEDS_POSTING_HINT, RESUME_ON_FILE_NAME } from "@/lib/reports/posting-read-terms";
import { canonicalizeUserSourceText } from "@/lib/security/inputSanitization";
import { WorkspaceResumePicker, type WorkspaceResumePickerHandle } from "./WorkspaceResumePicker";
import { ModeSwitcher, type ReviewMode } from "@/components/workspace/ModeSwitcher";
import ResumeModeSection from "@/components/workspace/ResumeModeSection";
import { useWorkspaceInit } from "@/components/workspace/hooks/useWorkspaceInit";
import { useJobContextFromExtension, type LoadedJobContext } from "@/components/workspace/hooks/useJobContextFromExtension";
import { useSampleReport } from "@/components/workspace/hooks/useSampleReport";
import { useFreeStatus } from "@/components/workspace/hooks/useFreeStatus";
import { isLinkedInReport, reportDocumentKind } from "@/lib/reports/report-document";
import { useResumeReview } from "@/components/workspace/hooks/useResumeReview";
import { cancelOwnedAnalysisRun, finishOwnedAnalysisRun, ownsAnalysisRun } from "@/lib/analysis-run-ownership";
import { useCheckoutReportRestoration } from "@/components/workspace/hooks/useCheckoutReportRestoration";
import { useAnonymousReportRecovery } from "@/components/workspace/hooks/useAnonymousReportRecovery";
import { forgetCompletedGuestReport, readAnonymousReportRecoveryMarker } from "@/lib/reports/anonymous-report-recovery-client";
import { getUnlockContext, clearUnlockContext, type UnlockSection } from "@/lib/unlock/unlockContext";
import { cadenceEnabled, isLaunchFlagEnabled } from "@/lib/launch/flags";
import { Button } from "@/components/ui/button";
import { buildPdfExportRequest } from "@/lib/reports/pdf-export";
import { needsReceiptValidatedSave, saveReceiptValidatedReport } from "@/lib/reports/client-report-save";
import { fetchSampleReport } from "@/lib/reports/sample-report";
import type { GenerationStage } from "@/lib/generation-stage";
import type { ReportData } from "@/components/workspace/report/ReportTypes";
import { scrollToReportSection } from "@/components/workspace/report/useReportNavigation";
import { buildAskFirstQuestions, composeAskFirstResume, type AskFirstAnswers, type AskFirstQuestion } from "@/lib/reports/ask-first";

const SAVED_JOB_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function getPersistedSavedJobId(jobContext: LoadedJobContext | null) { return jobContext?.id && SAVED_JOB_ID_PATTERN.test(jobContext.id) ? jobContext.id : null; }

type WorkspaceClientProps = {
    initialReport?: ReportData | null;
};

export default function WorkspaceClient(props: WorkspaceClientProps) {
    const { user, isLoading } = useAuth();
    const account = user?.id ?? null;
    const [session, setSession] = useState({ account, version: 0 });
    const resolving = session.account !== null && !account && isLoading;

    // A guest can sign in to keep their draft. Leaving a signed-in account discards its
    // entire workspace, including file inputs, posting text and pending lookup callbacks.
    // Change the key during render so the next account never renders the old form.
    if (!resolving && account !== session.account) {
        setSession({ account, version: session.account ? session.version + 1 : session.version });
    }
    return (
        <Activity mode={resolving ? "hidden" : "visible"}>
            <WorkspaceSession key={session.version} {...props} changedAccount={session.version > 0} />
        </Activity>
    );
}

function WorkspaceSession({ initialReport = null, changedAccount }: WorkspaceClientProps & { changedAccount: boolean }) {
    const { push, replace } = useRouter();
    const searchParams = useSearchParams();
    const getSearchParam = searchParams.get.bind(searchParams);
    const savedRevisionRequested = getSearchParam("revision") !== null && getSearchParam("revision") !== "1";
    const { user, refreshUser, signOut, isLoading: isAuthLoading, identityUnavailable } = useAuth();
    const [resumeText, setResumeText] = useState("");
    const [jobDescription, setJobDescription] = useState("");
    const [isLoading, setIsLoading] = useState(false);
    const [isStreaming, setIsStreaming] = useState(false);
    const [report, setReport] = useState<any>(initialReport);
    // "New report" means a fresh input: don't reopen the last anonymous report on top of it.
    const newReportRequested = searchParams.get("new") === "1";
    const [recoveryDismissed, setRecoveryDismissed] = useState(newReportRequested);
    const [hasRecoverableReport, setHasRecoverableReport] = useState(false);
    const [activeSampleReport, setActiveSampleReport] = useState<ReportData | null>(initialReport);
    useEffect(() => {
        setReport(initialReport);
        setActiveSampleReport(initialReport);
    }, [initialReport]);
    const showSampleReport = useCallback((sample: ReportData) => {
        setReport(sample);
        setActiveSampleReport(sample);
    }, []);
    const { announcement, prepareReportCompletion, resetReportCompletion } = useReportCompletion(report);
    useEffect(() => {
        if (!report || runStartedAtRef.current === null) return;
        setReadDurationMs(Date.now() - runStartedAtRef.current);
        runStartedAtRef.current = null;
    }, [report]);
    const resumePickerRef = useRef<WorkspaceResumePickerHandle>(null);
    const [commandUploadName, setCommandUploadName] = useState<string | null>(null);
    const [comparisonBaseline, setComparisonBaseline] = useState<ReportData | null>(null);
    // Opening the posting field on an ordinary review does not opt into a posting check.
    // A saved report has an id but no original text here. The server verifies the uploaded resume.
    const [postingSource, setPostingSource] = useState<{ reportId: string | null; text: string | null; included?: boolean } | null>(null);
    const postingParam = searchParams.get("posting");
    const previousAccountPosting = useRef(changedAccount ? postingParam : null);
    useEffect(() => {
        // A saved report link already open in this tab belonged to the departing account.
        if (postingParam && postingParam === previousAccountPosting.current) {
            const query = new URLSearchParams(searchParams.toString());
            query.delete("posting");
            replace(query.size ? "/workspace?" + query.toString() : "/workspace", { scroll: false });
            return;
        }
        previousAccountPosting.current = null;
        if (!postingParam || !/^[0-9a-f-]{36}$/iu.test(postingParam)) return;
        const reportId = postingParam.toLowerCase();
        setPostingSource((current) => current?.reportId === reportId ? current : { reportId, text: null });
    }, [postingParam, searchParams, replace]);
    const leavePosting = useCallback(() => {
        setPostingSource(null);
        if (postingParam) replace("/workspace", { scroll: false });
    }, [postingParam, replace]);
    // Ask-first (Nov 5, 2026): a page the server read as not ready shows its questions before the report;
    // the report is then written again from the resume with the answers in it, and the first stays put
    // until the second arrives. `rebuiltAnswers` is how many answers the shown report was written from.
    const [askFirst, setAskFirst] = useState<{ report: ReportData; questions: AskFirstQuestion[] } | null>(null);
    const [rebuilding, setRebuilding] = useState(false);
    const [rebuiltAnswers, setRebuiltAnswers] = useState(0);
    // A rewrite has its own receipt, but the original is still recoverable.
    // Keep that association separate from the report we might save.
    const [rebuiltGuest, setRebuiltGuest] = useState<{ report: ReportData; recoveryId: string } | null>(null);
    const [skipSample, setSkipSample] = useState(false);
    const [freeUsesRemaining, setFreeUsesRemaining] = useState(1);
    // Until the server says what's left, a signed-in person isn't told they have a free report (audit, Nov 5, 2026).
    const [freeStatusKnown, setFreeStatusKnown] = useState(false);
    const setKnownFreeUses = useCallback((value: SetStateAction<number>) => {
        setFreeStatusKnown(true);
        setFreeUsesRemaining(value);
    }, []);
    // A signed-in person's newest saved report, so the workspace can offer it back.
    const [lastSavedReportId, setLastSavedReportId] = useState<string | null>(null);
    const [analysisStartedAt, setAnalysisStartedAt] = useState<number | null>(null);
    const [analysisStage, setAnalysisStage] = useState<GenerationStage | null>(null);
    // How long the report took, for its header row: from the run's start to the report's arrival. The
    // start is mirrored in a ref because ending the run clears it in the same commit the report lands.
    const runStartedAtRef = useRef<number | null>(null);
    const [readDurationMs, setReadDurationMs] = useState<number | null>(null);
    useLayoutEffect(() => {
        if (analysisStartedAt === null) return;
        runStartedAtRef.current = analysisStartedAt;
        setReadDurationMs(null);
    }, [analysisStartedAt]);
    const [analysisMode, setAnalysisMode] = useState<"resume" | "linkedin">("resume");
    const linkedInReviewEnabled = isLaunchFlagEnabled("linkedInReview");

    // Resume or LinkedIn profile. A profile review is the same report, written from LinkedIn's PDF export
    // (Nov 10, 2026): one input screen, one run, one report component; the mode only names the document.
    const [reviewMode, setReviewMode] = useState<ReviewMode>('resume');
    const reportDocument = linkedInReviewEnabled && reviewMode === "linkedin" ? "linkedin" as const : null;

    // History sidebar, paywall modal, auth modal, and save prompt state
    const [isHistoryOpen, setIsHistoryOpen] = useState(false);
    const [isPaywallOpen, setIsPaywallOpen] = useState(false);
    const [workspaceDialog, setWorkspaceDialog] = useState<WorkspaceDialog | null>(null);
    const { setGuestSave } = useReportExitGuard();
    const [justUnlocked, setJustUnlocked] = useState(false);
    const [highlightSection, setHighlightSection] = useState<string | null>(null);

    // Job context from extension capture (when accessing via ?job=id)
    const [loadedJobContext, setLoadedJobContext] = useState<LoadedJobContext | null>(null);

    // Ref to track pending auto-run from landing page
    const pendingAutoRunRef = useRef(false);
    const abortControllerRef = useRef<AbortController | null>(null);
    const latestAnalysisControllerRef = useRef<AbortController | null>(null);
    const currentReportRef = useRef(report);
    useLayoutEffect(() => {
        currentReportRef.current = report;
    }, [report]);
    const captureRecoveryOwner = useCallback(
        () => latestAnalysisControllerRef.current,
        [],
    );
    const isRecoveryOwnerCurrent = useCallback(
        (_recoveryId: string, owner: unknown) => (
            latestAnalysisControllerRef.current === owner
            && currentReportRef.current === null
        ),
        [],
    );

    useWorkspaceInit({
        searchParams,
        setResumeText,
        setSkipSample,
        setReviewMode,
        pendingAutoRunRef
    });

    const { clearJobContext } = useJobContextFromExtension({
        searchParams,
        setResumeText,
        setJobDescription,
        setLoadedJobContext,
        setSkipSample,
        shouldHydrateDefaultResume: Boolean(user)
    });

    // Ref to store latest handleRun (avoids circular dependency with resumeText)
    const handleRunRef = useRef<() => void>(() => { });

    // Auto-run when resumeText is set from landing page
    useEffect(() => {
        if (pendingAutoRunRef.current && resumeText.trim()) {
            pendingAutoRunRef.current = false;
            // Small delay to ensure component is fully mounted
            const timer = setTimeout(() => {
                handleRunRef.current();
            }, 100);
            return () => clearTimeout(timer);
        }
    }, [resumeText]);

    useSampleReport({
        searchParams,
        report,
        skipSample,
        setReport: showSampleReport
    });

    const checkout = useCheckoutReportRestoration({
        userId: user?.id ?? null, isAuthLoading, identityUnavailable, report, replace,
        allowRestore: !savedRevisionRequested && !newReportRequested && !recoveryDismissed,
        setResumeText, setJobDescription, setReport, setSkipSample,
    });

    useAnonymousReportRecovery({
        enabled: !isLoading && !isStreaming && report === null && !recoveryDismissed && !savedRevisionRequested && !checkout.restoring,
        setReport, setSkipSample, setReviewMode,
        captureRestoreOwner: captureRecoveryOwner,
        isRestoreCurrent: isRecoveryOwnerCurrent,
    });

    const hasPaidAccess = Boolean(user?.membership && user.membership !== "free");
    const identityKnown = !isAuthLoading && !identityUnavailable;
    const canExportPdf = identityKnown && hasPdfExportAccess({ userId: user?.id });
    const { refreshFreeStatus } = useFreeStatus({ accountId: user?.id ?? null, refreshUser, setFreeUsesRemaining: setKnownFreeUses, hasPaidAccess });
    const signedInId = user?.id ?? null;
    useEffect(() => {
        setFreeStatusKnown(false);
        setLastSavedReportId(null);
        if (!signedInId) return;
        const controller = new AbortController();
        fetch("/api/reports?limit=1", { signal: controller.signal })
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => {
                const id = data?.reports?.[0]?.id;
                if (!controller.signal.aborted) setLastSavedReportId(typeof id === "string" ? id : null);
            })
            .catch(() => undefined);
        return () => controller.abort();
    }, [signedInId]);

    const beginAnalysis = useCallback((mode: "resume" | "linkedin") => {
        resetReportCompletion();
        setJustUnlocked(false);
        if (abortControllerRef.current) {
            abortControllerRef.current.abort();
        }
        const controller = new AbortController();
        abortControllerRef.current = controller;
        latestAnalysisControllerRef.current = controller;
        setAnalysisMode(mode);
        setAnalysisStartedAt(Date.now());
        setAnalysisStage(null);
        return controller;
    }, [resetReportCompletion]);

    const isAnalysisCurrent = useCallback((controller: AbortController) => (
        ownsAnalysisRun(latestAnalysisControllerRef, controller)
    ), []);

    const endAnalysis = useCallback((controller: AbortController) => {
        if (!finishOwnedAnalysisRun(abortControllerRef, controller)) return false;
        setAnalysisStartedAt(null);
        setAnalysisStage(null);
        return true;
    }, []);

    const handleCancelAnalysis = useCallback((silent?: boolean, invalidate = false) => {
        cancelOwnedAnalysisRun(abortControllerRef, latestAnalysisControllerRef, invalidate);
        setIsLoading(false);
        setIsStreaming(false);
        setAnalysisStartedAt(null);
        setAnalysisStage(null);
        if (!silent) {
            toast.info("Report stopped");
        }
    }, []);

    const resetWorkspaceInput = useCallback(() => {
        handleCancelAnalysis(true, true);
        clearJobContext();
        resetReportCompletion();
        setSkipSample(true);
        setResumeText("");
        setJobDescription("");
        setPostingSource(null);
        setWorkspaceDialog(null);
        setReport(null);
        setJustUnlocked(false);
        setComparisonBaseline(null);
        setAskFirst(null);
        setRebuilding(false);
        setRebuiltAnswers(0);
        setRebuiltGuest(null);
        setCommandUploadName(null);
        setReviewMode('resume');
    }, [handleCancelAnalysis, clearJobContext, resetReportCompletion]);
    const savedRevision = useSavedReportRevision({
        searchParams, userId: user?.id ?? null, isAuthLoading, onBeginRevision: resetWorkspaceInput,
    });
    const { clearSavedRevision } = savedRevision;
    const revisionBlocked = savedRevision.active && savedRevision.state !== "ready";

    const persistedSavedJobId = getPersistedSavedJobId(loadedJobContext);
    const postingRequested = Boolean(postingSource && !reportDocument && !comparisonBaseline && !savedRevision.active);
    const postingReadReportId = postingRequested && user?.postingReads && postingSource?.reportId &&
        (postingSource.text === null || postingSource.text === resumeText) ? postingSource.reportId : null;

    // Once this screen offers an included check, remember that choice even if the
    // balance changes before the first click. Only an explicit switch starts a report.
    useEffect(() => {
        if (!postingRequested || !user?.postingReads || postingSource?.included) return;
        setPostingSource((source) => source && { ...source, included: true });
    }, [postingRequested, user?.postingReads, postingSource?.included]);

    // A free-status response alone does not tell us whether a paid pass would be used.
    const accountCheck = isAuthLoading ? { message: "Checking your account…" }
        : identityUnavailable ? { message: "We couldn’t check whether you’re signed in.", retry: refreshUser }
        : user && !user.membership ? { message: "We couldn’t check your balance.", retry: refreshUser }
        : undefined;

    // The button, shortcuts and Retry all honor the same choice. An included check must
    // never turn into a new report because a resume changed or access was refreshed.
    const postingIssue = (() => {
        if (!postingRequested) return null;
        if (isAuthLoading) return "Checking your account…";
        if ((postingSource?.reportId && user && user.postingReads === undefined) || (postingSource?.included && !user?.postingReads)) {
            return "We couldn’t confirm your pass. Check Billing before trying again.";
        }
        if (user?.postingReads && !postingReadReportId && resumeText.trim()) {
            return postingSource?.reportId
                ? "Use the original resume for this check. A revised resume needs a new report."
                : "For an included check, open the saved resume report in My reports.";
        }
        // Match the stream's raw length limit and its handling of invisible formatting characters.
        if (jobDescription.length > 8_000) return "Shorten the posting to 8,000 characters or fewer.";
        if (!canonicalizeUserSourceText(jobDescription).trim()) {
            return postingReadReportId ? POSTING_READ_NEEDS_POSTING_HINT : "Paste the job posting to compare it with this resume.";
        }
        return null;
    })();
    // A resume kept on file fills in a posting read that came from a saved report (useResumeOnFile).
    const handleResumeOnFileLoaded = useCallback((text: string, filename: string | null) => {
        setResumeText((current) => current.trim() ? current : text);
        // Shown as a file in the card, so the screen doesn't ask for a resume it has just filled in. A resume kept
        // without a name (pasted, or kept before names were stored) gets the card's own.
        setCommandUploadName((current) => current ?? filename ?? RESUME_ON_FILE_NAME);
    }, []);
    const resumeOnFile = useResumeOnFile({
        reportId: postingSource && postingSource.text === null && !resumeText.trim() ? postingSource.reportId : null,
        enabled: postingRequested && Boolean(user?.postingReads),
        onLoaded: handleResumeOnFileLoaded,
        // The keep offer shows with a resume in the field on a posting read; it needs to know what is on file first.
        offering: Boolean(postingReadReportId) && resumeText.trim().length > 0,
    });
    // A re-check, from a saved report or from the report just on screen, makes a version of that report when it was saved.
    const revisionBaseline = (savedRevision.active ? savedRevision.baseline : comparisonBaseline) as (ReportData & { report_id?: string | null }) | null;
    const revisesReportId = revisionBaseline?.report_id || revisionBaseline?.id || null;
    const { handleFileSelect, handleRun, saveReportForCurrentUser, reportSaveState } = useResumeReview({
        resumeText, jobDescription, persistedSavedJobId, freeUsesRemaining, user, document: reportDocument, postingReadReportId, revisesReportId,
        postingIssue: accountCheck?.message ?? postingIssue,
        refreshFreeStatus, beginAnalysis, isAnalysisCurrent, endAnalysis, setResumeText, setReport, setIsLoading,
        setIsStreaming, setAnalysisStage, setIsPaywallOpen,
        onReportReady: prepareReportCompletion, canRun: !revisionBlocked && !checkout.restoring,
        onReportComplete: (completed, meta) => {
            setRebuilding(false);
            if (meta.rebuilt) {
                const source = askFirst?.report as { recovery_id?: string } | undefined;
                if (source?.recovery_id) setRebuiltGuest({ report: completed, recoveryId: source.recovery_id });
                setAskFirst(null);
                return;
            }
            setRebuiltAnswers(0);
            // A re-check compares reads; it never asks first.
            if (!meta.askFirst || comparisonBaseline || savedRevision.active) {
                setAskFirst(null);
                return;
            }
            const questions = buildAskFirstQuestions(completed);
            setAskFirst(questions.length > 0 ? { report: completed, questions } : null);
        },
        captureUploadOwner: captureRecoveryOwner,
        isUploadOwnerCurrent: (owner) => latestAnalysisControllerRef.current === owner,
    });

    // The person answered: the resume gets their answers, word for word, and the report is written again.
    const handleAskFirstWrite = useCallback((answers: AskFirstAnswers) => {
        if (!askFirst) return;
        const composed = composeAskFirstResume(resumeText, askFirst.questions, answers);
        // Nothing answered is the same as skipping: the first read as it is.
        if (composed.answered === 0) {
            Analytics.track("ask_first_skipped", { questions: askFirst.questions.length });
            setAskFirst(null);
            return;
        }
        const source = askFirst.report as ReportData & { report_id?: string; recovery_id?: string };
        Analytics.track("ask_first_written", { answers: composed.answered, questions: askFirst.questions.length });
        setRebuiltAnswers(composed.answered);
        setRebuilding(true);
        setResumeText(composed.text);
        void handleRun({ rebuild: { reportId: source.report_id || null, recoveryId: source.recovery_id || null }, text: composed.text });
    }, [askFirst, handleRun, resumeText]);

    const handleAskFirstSkip = useCallback(() => {
        if (askFirst) Analytics.track("ask_first_skipped", { questions: askFirst.questions.length });
        setAskFirst(null);
    }, [askFirst]);

    // Update before auto-run effects and callbacks observe the committed render.
    useLayoutEffect(() => {
        handleRunRef.current = handleRun;
    }, [handleRun]);

    const handleNewReport = useCallback(() => {
        setRecoveryDismissed(true);
        resetWorkspaceInput();
        clearSavedRevision();
        replace("/workspace", { scroll: false });
    }, [resetWorkspaceInput, clearSavedRevision, replace]);

    // The header's "New report" link lands here with ?new=1, including while a report is open.
    useEffect(() => {
        if (!newReportRequested) return;
        if (report || postingSource) {
            handleNewReport();
        } else {
            setRecoveryDismissed(true);
            replace("/workspace", { scroll: false });
        }
    }, [newReportRequested, report, postingSource, handleNewReport, replace]);

    useEffect(() => {
        setHasRecoverableReport(recoveryDismissed && !user && readAnonymousReportRecoveryMarker() !== null);
    }, [recoveryDismissed, user, report]);

    // The first pass's "Read it against a posting" (Nov 7, 2026): a new read of the same resume with a posting.
    // The resume stays in the field and the posting field opens with the cursor in it; nothing else carries over.
    const handleReadAgainstPosting = useCallback(() => {
        if (!report) return;
        const kept = resumeText;
        const sourceId = typeof (report as { report_id?: unknown }).report_id === "string" ? (report as { report_id: string }).report_id : null;
        const fromResume = !isLinkedInReport(report);
        resetWorkspaceInput();
        setResumeText(kept);
        setPostingSource({ reportId: fromResume ? sourceId : null, text: kept.trim() ? kept : null });
        replace("/workspace", { scroll: false });
    }, [report, resumeText, resetWorkspaceInput, replace]);

    const handleStartRevision = useCallback(() => {
        if (!report) return;
        resetWorkspaceInput();
        clearSavedRevision();
        setComparisonBaseline(report as ReportData);
        // A profile is re-checked against a profile: the next upload is read as a LinkedIn PDF again.
        if (isLinkedInReport(report)) setReviewMode("linkedin");
        replace("/workspace?revision=1", { scroll: false });
    }, [resetWorkspaceInput, clearSavedRevision, replace, report]);

    const handleKeepReport = useCallback(async () => {
        if (!report) return;
        if (user) {
            try {
                await saveReportForCurrentUser(report);
            } catch {
                // The report stays visible with its persistent save error and retry.
            }
            return;
        }
        if (!needsReceiptValidatedSave(report)) return;
        Analytics.track("save_prompt_viewed", { score: report?.score || 0 });
        setWorkspaceDialog({ kind: "prompt", report, trigger: document.activeElement instanceof HTMLElement ? document.activeElement : null });
    }, [report, user, saveReportForCurrentUser]);

    const handleResumeSample = useCallback(async () => {
        try {
            const data = await fetchSampleReport();
            showSampleReport(data);
            setJustUnlocked(false);
            setReviewMode('resume');
        } catch (err) {
            console.error("Failed to load sample report:", err);
            toast.error("The sample report didn't load", {
                description: "Refresh to try again, or start with your own resume.",
            });
        }
    }, [showSampleReport]);

    const handleRetryAnalysis = useCallback(() => {
        handleCancelAnalysis(true);
        handleRunRef.current();
    }, [handleCancelAnalysis]);

    const isSampleReport = report !== null && report === activeSampleReport;
    const answerSaves = useWorklistSaves(isSampleReport ? null : report, checkout.lineAnswers, checkout.answerVersions);

    const checkoutReportId = buildPdfExportRequest(report)?.report_id;
    const guestRecoveryId = report?.recovery_id ?? (rebuiltGuest && rebuiltGuest.report === report ? rebuiltGuest.recoveryId : null);
    const canForget = !isSampleReport && !user && !isAuthLoading && !isLoading && !isStreaming && !rebuilding
        && !checkoutReportId && typeof guestRecoveryId === "string";
    const { beforeExit, beforeDownload, leave, dialog, confirmForget } = useReportExit(answerSaves, checkoutReportId, user?.id, canForget ? () => {
        if (currentReportRef.current !== report) return false;
        const result = forgetCompletedGuestReport(guestRecoveryId);
        if (result !== "forgotten") {
            toast.error(result === "changed"
                ? "Another report is linked to this browser. We’ve left it alone."
                : "We couldn’t forget this report. Check your browser’s site data settings.");
            return false;
        }
        handleNewReport();
        toast.success("This browser won’t reopen that report.");
        return true;
    } : undefined);
    const showAnswerIssues = useAnswerSaveNotice(answerSaves);
    const canKeepReport = !isSampleReport && needsReceiptValidatedSave(report) && (Boolean(user) || !isLaunchFlagEnabled("guestReportSave"));
    const signInToSave = useCallback((trigger: HTMLElement | null) => {
        if (currentReportRef.current !== report || !needsReceiptValidatedSave(report)) return;
        setWorkspaceDialog({ kind: "save", context: "report", report, trigger });
    }, [report]);
    const offerGuestSave = !user && !isAuthLoading && canKeepReport
        && !isStreaming && !isLoading && !askFirst && !checkout.restoring && !checkout.answerRecovery
        && !(isLaunchFlagEnabled("publicShareLinks") && searchParams.get("share") === "1");
    useLayoutEffect(() => {
        if (!offerGuestSave || !setGuestSave) return;
        setGuestSave({ start: signInToSave });
        return () => setGuestSave(null);
    }, [offerGuestSave, setGuestSave, signInToSave]);

    const saveBeforeLeaving = () => {
        if (isAuthLoading || currentReportRef.current !== report) return;
        if (user) {
            void handleKeepReport();
            return;
        }
        // Sign in here so the same report and its answers stay mounted.
        signInToSave(document.querySelector<HTMLElement>('[data-testid="workspace-keep-report"]'));
    };
    const unsavedAnswers = isPaywallOpen && answerSaves && (answerSaves.hasDraft() || (!checkoutReportId && answerSaves.hasUnattachedAnswers()))
        ? {
            hasDraft: answerSaves.hasDraft(),
            onSave: !answerSaves.hasDraft() && !isAuthLoading && canKeepReport ? saveBeforeLeaving : undefined,
            onDiscard: () => { if (answerSaves.hasDraft() || answerSaves.hasUnattachedAnswers()) answerSaves.abandon(); },
        }
        : undefined;
    const beforeCheckout = useCallback(async () => {
        if (!checkoutReportId) return true;
        if (isAuthLoading || !user?.id || currentReportRef.current !== report) return false;
        return answerSaves ? answerSaves.flush(checkoutReportId) : true;
    }, [answerSaves, checkoutReportId, isAuthLoading, report, user?.id]);

    const { isExporting, exportPdf } = useReportPdfExport({
        ownerId: signedInId, report, answerSaves, beforeDownload, showAnswerIssues,
    });
    // The receipt is visible before its saved answers arrive. Exporting that
    // copy would claim it again and replace the report being restored.
    const reportReady = Boolean(report) && !checkout.restoring && !checkout.answerRecovery;
    const exportAvailable = reportReady && !isSampleReport && !isExporting && identityKnown;

    const handleExportPdf = useCallback(async (overrideReport?: any) => {
        if (!exportAvailable) return;
        if (!canExportPdf || !signedInId) {
            setWorkspaceDialog({ kind: "sign-in", context: "report" });
            return;
        }
        let payload = overrideReport || report;
        if (!payload) return;

        await exportPdf(async signal => {
            if (needsReceiptValidatedSave(payload)) {
                const original = payload;
                payload = await saveReceiptValidatedReport(payload, fetch, signedInId);
                if (!signal.aborted) setReport((current: any) => current === original ? payload : current);
            }
            return payload;
        });
    }, [report, exportAvailable, canExportPdf, signedInId, exportPdf]);

    useWorkspaceCommands({
        exportAvailable, onExport: handleExportPdf,
        onRun: () => leave(() => void handleRun()),
        onUpload: () => resumePickerRef.current?.open(),
    });

    const effectiveUsesRemaining = hasPaidAccess ? Math.max(freeUsesRemaining, 1) : freeUsesRemaining;

    useEffect(() => {
        window.dispatchEvent(new CustomEvent("riyp-report-visibility", {
            detail: { visible: reportReady, exportAvailable }
        }));
        return () => {
            window.dispatchEvent(new CustomEvent("riyp-report-visibility", { detail: { visible: false, exportAvailable: false } }));
        };
    }, [reportReady, exportAvailable]);

    useEffect(() => {
        if (!linkedInReviewEnabled && reviewMode !== "resume") {
            setReviewMode("resume");
        }
    }, [linkedInReviewEnabled, reviewMode]);

    // A saved profile review opened for a re-check: the next upload is a LinkedIn PDF.
    const savedBaselineIsProfile = savedRevision.active && isLinkedInReport(savedRevision.baseline);
    useEffect(() => {
        if (linkedInReviewEnabled && savedBaselineIsProfile) setReviewMode("linkedin");
    }, [linkedInReviewEnabled, savedBaselineIsProfile]);

    // Switching documents starts the input over: a resume is never sent as a profile, or the other way round.
    const handleModeChange = useCallback((mode: ReviewMode) => {
        if (mode === reviewMode) return;
        setResumeText("");
        setJobDescription("");
        leavePosting();
        setCommandUploadName(null);
        setReviewMode(mode);
    }, [reviewMode, leavePosting]);
    const activeDocument = report ? reportDocumentKind(report) : reportDocument ?? "resume";

    useEffect(() => {
        if (!hasPaidAccess) return;
        if (!report) return;

        const context = getUnlockContext();
        if (!context?.section) return;

        if (!justUnlocked) {
            // Commit the confirmation notice before measuring the destination.
            // Its height is part of the restored report's final layout.
            setJustUnlocked(true);
            setHighlightSection(context.section);
            return;
        }

        const sectionMap: Record<UnlockSection, string | null> = {
            evidence_ledger: "section-first-impression",
            bullet_upgrades: "section-fixes",
            missing_wins: "section-fixes",
            job_alignment: "section-role",
            export_pdf: null
        };

        const targetId = sectionMap[context.section];
        const scrollFrame = requestAnimationFrame(() => {
            const navigation = document.querySelector<HTMLElement>('[aria-label="Resume report sections"]');
            // Back from checkout, the reader lands on the section they unlocked rather than watching the page scroll there.
            if (targetId && !scrollToReportSection(targetId, navigation, { instant: true })) return;

            // A save may replace the restored report before this frame. Cleanup
            // cancels that attempt; keep its context for the next committed report.
            clearUnlockContext();
            Analytics.unlockUiRevealed(context.section, Date.now() - context.timestamp);
        });
        return () => cancelAnimationFrame(scrollFrame);
    }, [hasPaidAccess, report, justUnlocked]);

    useEffect(() => {
        if (!highlightSection) return;
        const timer = setTimeout(() => setHighlightSection(null), 3500);
        return () => clearTimeout(timer);
    }, [highlightSection]);

    const checkoutFocus = useRef<HTMLElement | null>(null);
    const choosingAccount = Boolean(checkout.accountChoice);
    const checkingAnswers = Boolean(checkout.answerRecovery);
    useLayoutEffect(() => {
        const owner = checkoutFocus.current;
        if (!owner || choosingAccount || checkout.restoring) return;
        checkoutFocus.current = null;
        // Only replace focus lost with the choice or its retry. The report
        // itself is inert until the saved answers have been checked.
        if (document.activeElement !== document.body && document.activeElement !== owner) return;
        const target = checkingAnswers
            ? document.getElementById("checkout-answers-status")
            : document.querySelector<HTMLElement>('[data-visual-anchor="workspace-shell"] h1');
        if (!target) return;
        target.tabIndex = -1;
        target.focus({ preventScroll: true });
        if (checkingAnswers) checkoutFocus.current = target;
    }, [choosingAccount, checkout.restoring, checkingAnswers, checkout.answerRecovery?.error]);

    if (checkout.accountChoice) {
        const { open, dismiss, wrongAccount, canSave } = checkout.accountChoice;
        return (
            <section aria-labelledby="checkout-report-choice" className="mx-auto flex max-w-xl flex-col gap-5 px-5 py-12">
                <h1 id="checkout-report-choice" className={cadenceEnabled ? "riyp-type-title" : "app-page-title"}>
                    {identityUnavailable ? "Let’s check your account." : wrongAccount ? "This report belongs to another account." : canSave ? "Save your report here?" : "Open your earlier report?"}
                </h1>
                <p id="checkout-choice-detail" className={cadenceEnabled ? "riyp-type-explanation" : "text-muted-foreground"}>
                    {identityUnavailable ? "We couldn’t check who’s signed in. Your report is still in this tab."
                        : wrongAccount ? "To open it, sign in with the account you used before checkout and return to your workspace."
                        : !canSave ? "You can open the report from before checkout in this tab. This version can’t be saved to an account."
                        : <>You&rsquo;re signed in as <strong className="break-all">{user?.email}</strong>. We can add the report you opened before checkout to My reports. This won&rsquo;t use a report from your pass.</>}
                </p>
                <div className="flex flex-wrap items-center gap-3">
                    {identityUnavailable ? <Button onClick={() => void refreshUser()}>Check my account again</Button>
                        : wrongAccount ? <Button onClick={() => user ? void signOut() : push("/auth?next=/workspace")}>{user ? "Sign out" : "Sign in"}</Button>
                        : <Button aria-describedby="checkout-choice-detail" onClick={event => {
                            checkoutFocus.current = event.currentTarget;
                            open();
                        }}>{canSave ? "Save to this account" : "Open in this tab"}</Button>}
                    <Button variant="secondary" aria-describedby="checkout-choice-fresh" onClick={event => {
                        checkoutFocus.current = event.currentTarget;
                        dismiss();
                        clearUnlockContext();
                        handleNewReport();
                    }}>Start fresh</Button>
                </div>
                <p id="checkout-choice-fresh" className="text-sm text-muted-foreground">Starting fresh closes the earlier report in this tab.</p>
            </section>
        );
    }

    if (checkout.restoring) {
        return <p role="status" className="mx-auto py-12 text-sm text-muted-foreground">Opening your saved report…</p>;
    }

    return (
        <WorklistSaves value={answerSaves}>
            {dialog}
            <WorkspaceResumePicker
                ref={resumePickerRef}
                onFileSelect={(file, options) => handleFileSelect(file, { ...options, beforeReplace: beforeExit })}
                onStartFresh={report ? handleNewReport : undefined}
                onUploaded={setCommandUploadName}
                onOpen={() => setCommandUploadName(null)}
                isBusy={isLoading || isStreaming || revisionBlocked}
            />
            <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">{announcement}</p>
            <section
                aria-label="Workspace"
                data-visual-anchor="workspace-shell"
                data-workspace-mode={reviewMode}
                data-document={report && !isLoading ? "" : undefined}
                className="workspace-product-shell flex flex-col overflow-hidden bg-body"
            >
                <div className="flex-1 flex flex-col min-h-0 relative overflow-hidden">
                    {/* Mode Switcher - show only when no report is displayed */}
                    {linkedInReviewEnabled && !report && !comparisonBaseline && !savedRevision.active && (
                        <div className="flex items-center justify-end border-b border-border bg-body px-5 py-2 md:px-8">
                            <ModeSwitcher
                                mode={reviewMode}
                                onModeChange={handleModeChange}
                                disabled={isLoading || isStreaming}
                            />
                        </div>
                    )}

                    {/* Content Area - Mode-aware */}
                    {revisionBlocked ? (
                        <SavedRevisionNotice loading={savedRevision.state === "loading" || savedRevision.state === "idle"} error={savedRevision.error} signedOut={savedRevision.state === "signed_out"} signInHref={`/auth?from=reports&next=${encodeURIComponent(`/workspace?${searchParams}`)}`} onRetry={savedRevision.retrySavedRevision} onNewReport={handleNewReport} />
                    ) : (
                        <ResumeModeSection
                            document={activeDocument}
                            report={report}
                            storedLineAnswers={checkout.lineAnswers}
                            answerRecovery={checkout.answerRecovery}
                            isLoading={isLoading}
                            isStreaming={isStreaming}
                            resumeText={resumeText}
                            jobDescription={jobDescription}
                            onResumeTextChange={setResumeText}
                            onJobDescChange={setJobDescription}
                            onFileSelect={handleFileSelect}
                            commandUploadName={commandUploadName}
                            onRun={handleRun}
                            freeUsesRemaining={effectiveUsesRemaining}
                            user={user}
                            onSampleReport={handleResumeSample}
                            onOpenLastReport={hasRecoverableReport
                                ? () => setRecoveryDismissed(false)
                                : lastSavedReportId && !comparisonBaseline ? () => push(`/reports/${lastSavedReportId}`) : undefined}
                            freeStatusKnown={freeStatusKnown}
                            accountCheck={accountCheck}
                            loadedJobContext={loadedJobContext}
                            onExportPdf={canExportPdf && reportReady ? handleExportPdf : undefined}
                            isExporting={isExporting}
                            isSample={isSampleReport}
                            onNewReport={() => leave(handleNewReport)}
                            onForgetReport={confirmForget}
                            onKeepReport={canKeepReport && !checkout.answerRecovery ? handleKeepReport : undefined}
                            isSavingReport={reportSaveState?.report === report && reportSaveState?.status === "saving"}
                            reportSaveError={reportSaveState?.report === report ? reportSaveState?.message : null}
                            onUpgrade={() => setIsPaywallOpen(true)}
                            justUnlocked={justUnlocked}
                            highlightSection={highlightSection}
                            hasPaidAccess={hasPaidAccess}
                            analysisStartedAt={analysisStartedAt}
                            analysisStage={analysisStage}
                            onCancelAnalysis={() => handleCancelAnalysis(true)}
                            onRetryAnalysis={handleRetryAnalysis}
                            comparisonBaseline={savedRevision.active ? savedRevision.baseline : comparisonBaseline}
                            onStartRevision={() => leave(handleStartRevision)}
                            onReadAgainstPosting={() => leave(handleReadAgainstPosting)}
                            focusPosting={postingRequested}
                            postingIssue={postingIssue}
                            onLeavePosting={leavePosting}
                            postingReadIncluded={Boolean(postingReadReportId)}
                            resumeOnFile={user?.postingReads ? { state: resumeOnFileStateFor(resumeOnFile.state, resumeText), offer: keepOfferFor(resumeOnFile.onFileText, resumeText), onKeep: (fileName: string | null) => void resumeOnFile.keep(resumeText, fileName ?? commandUploadName), onRemove: () => void resumeOnFile.remove() } : null}
                            readDurationMs={readDurationMs}
                            askFirst={askFirst}
                            onAskFirstWrite={handleAskFirstWrite}
                            onAskFirstSkip={handleAskFirstSkip}
                            rebuilding={rebuilding}
                            rebuiltAnswers={rebuiltAnswers}
                        />
                    )}
                </div>
            </section>

            <WorkspaceOverlays
                // Only an account-verified baseline can be reopened after checkout.
                // A comparison started in this tab (revision=1) has no saved destination.
                checkoutRevision={user && !report && savedRevision.state === "ready" && savedRevision.baseline?.id
                    ? { reportId: savedRevision.baseline.id, document: activeDocument }
                    : undefined}
                beforeCheckout={checkoutReportId ? beforeCheckout : undefined}
                unsavedAnswers={unsavedAnswers}
                user={user} report={report} resumeText={resumeText} jobDescription={jobDescription}
                freeUsesRemaining={freeUsesRemaining} isHistoryOpen={isHistoryOpen}
                setIsHistoryOpen={setIsHistoryOpen} isPaywallOpen={isPaywallOpen}
                setIsPaywallOpen={setIsPaywallOpen} dialog={workspaceDialog} setDialog={setWorkspaceDialog}
                refreshUser={refreshUser} saveReportForCurrentUser={saveReportForCurrentUser}
                loadReport={(reportId) => leave(() => push(`/reports/${reportId}`))}
            />
        </WorklistSaves>
    );
}
