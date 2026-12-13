"use client";

import type { ResumeFileSelectionOptions } from "./hooks/useResumeReview";
import { accountBalanceLine } from "@/lib/billing/accountPassStatus";
import { useEffect, useRef, useState, useMemo } from "react";
import {
    ArrowRight,
    CaretDown,
    Check,
    Info,
    LockKey,
    Minus,
    Plus,
    TextAlignLeft,
    Target,
} from "@phosphor-icons/react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ResumeDropzone } from "@/components/upload/ResumeDropzone";
import { cadenceEnabled } from "@/lib/launch/flags";
import { useNewPurchases } from "@/components/providers/NewPurchases";
import { ResumeSamples } from "./ResumeSamples";
import { MIN_RESUME_CHARS } from "@/lib/resume-input";
import { POSTING_READ_ADD_RESUME, POSTING_READ_INCLUDED_HINT, RESUME_ON_FILE_USE_ANOTHER, RESUME_ON_FILE_KEEP, RESUME_ON_FILE_KEPT, RESUME_ON_FILE_LOADED, RESUME_ON_FILE_OFFER, RESUME_ON_FILE_REMOVE, RESUME_ON_FILE_REMOVED, RESUME_ON_FILE_REPLACE, RESUME_ON_FILE_REPLACE_OFFER } from "@/lib/reports/posting-read-terms";
import type { ResumeOnFileState } from "./hooks/useResumeOnFile";
import { cn } from "@/lib/utils";
import { FILE_READ_NOTE, MAX_RESUME_CHARS, experienceExcerpt, fileReadFindings, fileReadSummary, type FileReadFailure } from "@/lib/reports/file-read";
import styles from "./InputPanel.module.css";

export type ReviewAccountCheck = { message: string; retry?: () => Promise<void> };

interface InputPanelProps {
    resumeText: string;
    jobDescription: string;
    onResumeTextChange: (text: string) => void;
    onJobDescChange: (text: string) => void;
    onFileSelect: (file: File, options?: ResumeFileSelectionOptions) => void | boolean | Promise<void | boolean>;
    commandUploadName?: string | null;
    onRun: () => void;
    isLoading: boolean;
    freeUsesRemaining: number;
    /** The server has answered what's left. Signed in and unknown: no free-report promise, no hint. */
    freeStatusKnown?: boolean;
    accountCheck?: ReviewAccountCheck;
    user?: any | null;
    onSampleReport?: () => void;
    onOpenLastReport?: () => void;
    loadedJobContext?: {
        id: string;
        title: string;
        company: string;
        score?: number | null;
    } | null;
    isRevision?: boolean;
    /** Arrived from a report's "Read it against a posting": the resume is kept, so open the posting field and focus it. */
    focusPosting?: boolean;
    postingIssue: string | null;
    onLeavePosting: () => void;
    /** A LinkedIn profile review takes LinkedIn's own PDF export: no pasted text, no posting (Nov 10, 2026). */
    document?: "resume" | "linkedin";
    /** With a pass, reading an already-read resume against a posting spends no report; say so once the posting is in. */
    postingReadIncluded?: boolean;
    /** Keeping the resume on file for posting reads (components/workspace/hooks/useResumeOnFile.ts). */
    resumeOnFile?: { state: ResumeOnFileState; offer?: "keep" | "replace" | null; onKeep: (fileName: string | null) => void; onRemove: () => void } | null;
}

export default function InputPanel({
    resumeText,
    jobDescription,
    onResumeTextChange,
    onJobDescChange,
    onFileSelect,
    commandUploadName,
    onRun,
    isLoading,
    freeUsesRemaining,
    freeStatusKnown = true,
    accountCheck,
    user,
    onOpenLastReport,
    loadedJobContext,
    isRevision = false,
    focusPosting = false,
    postingIssue,
    onLeavePosting,
    document = "resume",
    postingReadIncluded = false,
    resumeOnFile = null,
}: InputPanelProps) {
    const isProfile = document === "linkedin";
    const [checking, setChecking] = useState(false);
    const [fileName, setFileName] = useState<string | null>(null);
    const [showJD, setShowJD] = useState(!!loadedJobContext || focusPosting);
    const postingRef = useRef<HTMLTextAreaElement>(null);
    // The panel remounts after a failed run; reopen pasted text instead of hiding it behind the upload view.
    const [showPaste, setShowPaste] = useState(() => !commandUploadName && resumeText.trim().length > 0);
    const [hasRejectedResume, setHasRejectedResume] = useState(false);
    const [isReadingFile, setIsReadingFile] = useState(false);
    const pasteInputRef = useRef<HTMLTextAreaElement>(null);
    const pickerRef = useRef<HTMLButtonElement>(null);
    const replaceFragment = useRef(false);
    // Learn about an operator pause before anyone uploads, not after a failed run.
    const [generationPaused, setGenerationPaused] = useState(false);

    useEffect(() => {
        const controller = new AbortController();
        fetch("/api/generation-status", { cache: "no-store", signal: controller.signal })
            .then((response) => (response.ok ? response.json() : null))
            .then((data) => setGenerationPaused(data?.paused === true))
            .catch(() => { /* Unknown means not paused; the run itself still enforces the pause. */ });
        return () => controller.abort();
    }, []);

    useEffect(() => {
        if (!commandUploadName) return;
        setFileName(commandUploadName);
        setShowPaste(false);
        setHasRejectedResume(false);
    }, [commandUploadName]);

    useEffect(() => {
        if (loadedJobContext) setShowJD(true);
    }, [loadedJobContext]);

    useEffect(() => {
        if (focusPosting) setShowJD(true);
    }, [focusPosting]);

    useEffect(() => {
        // A saved posting opens the panel after navigation. A frame scheduled
        // while the panel is closed can run before React mounts the textarea.
        if (!focusPosting || !showJD) return;
        const frame = requestAnimationFrame(() => postingRef.current?.focus());
        return () => cancelAnimationFrame(frame);
    }, [focusPosting, showJD]);

    useEffect(() => {
        if (!showPaste) return;
        pasteInputRef.current?.focus({ preventScroll: true });
        // “Paste the text instead” should replace, not duplicate, a partial extraction.
        if (replaceFragment.current) pasteInputRef.current?.select();
        replaceFragment.current = false;
    }, [showPaste]);

    // Switching to upload keeps a pasted draft available if the picker is
    // cancelled or the replacement file fails. Never run that draft unseen.
    const holdingDraft = !isProfile && !fileName && !showPaste && resumeText.trim().length > 0;

    const handleFileSelect = async (file: File, onFailure: (failure: FileReadFailure) => void) => {
        setIsReadingFile(true);
        setFileName(null);
        try {
            // The upload box says what went wrong, once (live walk, November 17, 2026).
            const accepted = await onFileSelect(file, { quiet: true, preserveExisting: holdingDraft, onFailure });
            if (accepted !== false) setFileName(file.name);
            return accepted;
        } finally {
            setIsReadingFile(false);
        }
    };

    const handleRemoveFile = () => {
        setFileName(null);
        onResumeTextChange("");
    };

    // The extracted text becomes ordinary pasted text the visitor can correct.
    const handleEditReadText = () => {
        replaceFragment.current = isTooShort;
        setFileName(null);
        setShowPaste(true);
    };

    // A saved link may still open a new review after sales pause. Keep
    // existing text available and leave included posting checks untouched.
    const purchasesEnabled = useNewPurchases();
    const noNewReviews = !accountCheck && freeStatusKnown && user?.membership === "free" && freeUsesRemaining <= 0
        && !postingReadIncluded && !purchasesEnabled;
    const showAccess = noNewReviews && !fileName && !isReadingFile && !resumeText && !jobDescription && !loadedJobContext && !showPaste;
    const accessNote = user?.postingReads
        ? "You can still check a saved resume against a job posting. Open the report you’d like to use."
        : "You can still open a saved report, edit a line or download a PDF.";

    // The line under the button says what the next report costs, only when the button can't.
    const getRunHint = () => {
        if (accountCheck) return accountCheck.message;
        if (noNewReviews) return "Another review needs a pass. New passes are paused for now.";
        // A posting read is included on the pass even with no reports left, so it never says a pass is needed.
        if (postingIssue) return postingIssue;
        if (postingReadIncluded) return POSTING_READ_INCLUDED_HINT;
        const membership = user?.membership;
        if (membership === "monthly" || membership === "lifetime") return null;
        if (membership === "credit") {
            const balance = accountBalanceLine(user);
            return user.freeUsesLeft && user.freeUsesLeft > 0
                ? `${balance}. This review uses a report from your pass first. Your free report stays available.`
                : balance;
        }
        if (user && !freeStatusKnown) return null;
        if (freeUsesRemaining > 0) return null;
        if (!user) return "Sign in to check for a free report";
        return "Another report needs a Job Search Pass";
    };

    const runHint = getRunHint();
    const postingAdded = !postingIssue && Boolean(jobDescription.trim());
    // A pass holder or a signed-in person whose status hasn't loaded yet is never promised a free report.
    const hasPass = Boolean(user?.membership && user.membership !== "free");
    const freeRun = !accountCheck && freeStatusKnown && !hasPass && freeUsesRemaining > 0;
    const runLabel = postingReadIncluded && !accountCheck ? "Check this posting"
        : isRevision
        ? "Compare my revision"
        : freeRun ? "Get your free report" : "Get my report";

    const charCount = resumeText.trim().length;
    const isTooLong = showPaste && !isProfile && resumeText.length > MAX_RESUME_CHARS;
    const isTooShort = charCount > 0 && charCount < MIN_RESUME_CHARS;
    // Spaces alone are not a resume: they enabled the run button with nothing to read (live walk, November 17, 2026).
    const hasContent = Boolean(fileName || resumeText.trim().length > 0);
    const wordCount = charCount > 0 ? resumeText.trim().split(/\s+/).length : 0;
    const showReadPreview = Boolean(fileName && !showPaste && charCount > 0);
    // What came out of the file, before a report is spent on it (lib/reports/file-read.ts). A profile export has
    // its own shape and its own check, so this is for a resume file only.
    const readFindings = useMemo(() => (showReadPreview && !isProfile && !isTooShort ? fileReadFindings(resumeText) : []), [isProfile, isTooShort, resumeText, showReadPreview]);
    const readSummary = readFindings.length > 0 ? fileReadSummary(readFindings) : null;

    const excerpt = cadenceEnabled && readSummary?.tone === "ok" ? experienceExcerpt(resumeText) : null;

    const entry = !showAccess && cadenceEnabled && !isProfile && !isRevision && !focusPosting && !loadedJobContext
        && !postingReadIncluded && !showPaste && !hasContent;
    const showRun = !holdingDraft && (!entry || isReadingFile || hasRejectedResume || generationPaused);
    const privacyLine = (
        <p className={cn(styles.privacy, "mt-4 flex items-start gap-2 riyp-type-figure-caption")} data-testid="workspace-privacy-line">
            {!cadenceEnabled && <LockKey className="mt-0.5 size-4 shrink-0 text-brand" weight="bold" aria-hidden="true" />}
            <span>
                {accountCheck ? "OpenAI reviews the document you submit. We don’t opt your data into model training."
                    : isProfile ? "OpenAI writes the review from the PDF you upload, and we don’t opt it into model training. We never sign in to your LinkedIn account."
                    : user
                        ? cadenceEnabled
                            ? "OpenAI reviews your resume. Your account keeps the report, resume excerpts and any job posting you add. We don’t opt your data into model training."
                            : "OpenAI writes the report from your resume, and we don’t opt it into model training."
                        : cadenceEnabled
                            ? "OpenAI reviews your resume. We don’t keep the original or opt your data into model training. You can reopen your report, including quoted lines, in this browser for up to 24 hours."
                            : "OpenAI writes the report from your resume. We don’t store the resume or opt it into model training."}{" "}
                <Link href="/privacy" className={cadenceEnabled ? `${styles.inlineLink} riyp-type-control` : "riyp-link-quiet"}>How we handle your data</Link>
            </span>
        </p>
    );

    const accessLinks = (
        <div className="mt-5 flex flex-wrap items-center gap-3">
            <Button asChild><Link href="/reports">My reports</Link></Button>
            <Button asChild variant="quiet"><Link href="/settings/billing">Check my pass</Link></Button>
        </div>
    );
    const form = showAccess ? (
        <div className={styles.content} data-testid="workspace-review-access">
            <header className={styles.intro}>
                <h1 className={cadenceEnabled ? styles.heading : styles.title} data-cadence-type={cadenceEnabled ? "entry-title" : undefined}>
                    {user?.postingReads ? "You’ve used the reviews on this pass." : "Another review needs a pass."}
                </h1>
                <p className="riyp-type-explanation mt-3">New passes are paused for now. {accessNote}</p>
            </header>
            {accessLinks}
        </div>
    ) : (
            <div className={styles.content}>
                <header className={styles.intro}>
                    <h1 className={cadenceEnabled ? styles.heading : styles.title} data-cadence-type={cadenceEnabled ? "entry-title" : undefined}>
                        {isRevision ? "Now let’s see what changed."
                            : isProfile ? "Let’s read your LinkedIn profile."
                            : !cadenceEnabled ? "Let’s see what they see."
                            : holdingDraft ? "Choose a file instead."
                            : showPaste ? "Paste your resume."
                            : showReadPreview ? "Check your resume."
                            : "Let’s read yours."}
                    </h1>
                    {entry && <p className={styles.lead} data-cadence-type="entry-lead">Bring your resume as it is.{freeRun ? " Your first report is free." : " No need to tidy it up first."}</p>}
                    {holdingDraft && !isReadingFile && (
                        <p className="riyp-type-explanation mt-3">Your pasted text is still here. A new file will replace it.</p>
                    )}
                    {cadenceEnabled && showReadPreview && !isProfile && !isTooShort && !focusPosting && !excerpt && (
                        <p className="riyp-type-explanation mt-3">Pick a job you know well. Do the dates and the lines below it still belong together?</p>
                    )}
                    {isProfile && (
                        <p className="mt-3 max-w-[34rem] text-base text-muted-foreground riyp-type-input" data-testid="workspace-linkedin-help">
                            On your LinkedIn profile, choose Resources (or the ⋯ button), then Save to PDF. Upload that file here.{" "}
                            <a href="https://www.linkedin.com/in/me" target="_blank" rel="noopener noreferrer" className="riyp-link-quiet riyp-type-control">Open your profile</a>
                        </p>
                    )}
                    {postingReadIncluded && !isProfile && !fileName && resumeText.trim().length === 0 && (
                        <p className="mt-3 max-w-[34rem] text-base text-muted-foreground riyp-type-input" data-testid="workspace-posting-read-help">
                            {POSTING_READ_ADD_RESUME} {POSTING_READ_INCLUDED_HINT}
                        </p>
                    )}
                    {onOpenLastReport && !isProfile && (
                        <button
                            type="button"
                            data-testid="workspace-open-last-report"
                            onClick={onOpenLastReport}
                            className={cn("mt-3 min-h-11", cadenceEnabled ? "riyp-type-control" : "text-sm font-semibold", entry ? styles.inlineLink : "riyp-link")}
                        >
                            Open your last report
                        </button>
                    )}
                </header>

                {loadedJobContext && (
                    <div className={styles.jobContext}>
                        <Target className="mt-0.5 size-5 shrink-0 text-brand" weight="duotone" />
                        <div className="min-w-0 flex-1">
                            <p className={cn("truncate text-foreground", cadenceEnabled ? "riyp-type-control" : "text-sm font-medium")}>{loadedJobContext.title}</p>
                            <p className="truncate text-xs text-muted-foreground riyp-type-caption">{loadedJobContext.company}</p>
                        </div>
                    </div>
                )}

                {generationPaused && (
                    <div className={styles.pausedNotice} role="status">
                        <Info className="mt-0.5 size-5 shrink-0 text-foreground" weight="duotone" aria-hidden="true" />
                        <div>
                            <p className={cn("text-foreground", cadenceEnabled ? "riyp-type-control" : "font-medium")}>New reports are paused for now.</p>
                            <p className="mt-1 text-sm text-muted-foreground riyp-type-figure-caption">
                                We&apos;re fixing a problem, so an upload won&apos;t run yet. Saved reports still open.{" "}
                                <Link href="/status" className={cn("riyp-link text-foreground", cadenceEnabled ? "riyp-type-navigation" : "font-medium")}>Check status</Link>
                            </p>
                        </div>
                    </div>
                )}

                <section className={styles.sheet} aria-label={isProfile ? "LinkedIn profile input" : "Resume input"}>
                    <div>
                        {!showPaste || isProfile ? (
                            <ResumeDropzone
                                document={document}
                                onFileSelect={handleFileSelect}
                                fileName={fileName}
                                onRemoveFile={handleRemoveFile}
                                onValidationStateChange={setHasRejectedResume}
                                pickerRef={pickerRef}
                                hasDraft={holdingDraft}
                                onPasteText={cadenceEnabled && !isProfile ? () => {
                                    setHasRejectedResume(false);
                                    setShowPaste(true);
                                } : undefined}
                                readyLabel={isTooShort ? "Too short to review" : undefined}
                                removeLabel={resumeOnFile?.state.status === "loaded" ? RESUME_ON_FILE_USE_ANOTHER : undefined}
                            />
                        ) : (
                            <div className="ui-state-enter">
                                <div className={styles.pasteHeader}>
                                    <p className={cn("text-foreground", cadenceEnabled ? "riyp-type-control" : "text-base font-semibold")}>
                                        {cadenceEnabled && !isRevision ? "Resume text" : "Paste your resume"}
                                    </p>
                                    <button
                                        type="button"
                                        data-testid="workspace-upload-mode"
                                        onClick={() => {
                                            setShowPaste(false);
                                            if (cadenceEnabled) requestAnimationFrame(() => pickerRef.current?.focus());
                                        }}
                                        className={cn(styles.textAction, "riyp-type-control")}
                                    >
                                        Upload a file
                                    </button>
                                </div>
                                <label htmlFor="workspace-resume-text" className="sr-only">Resume text</label>
                                <textarea
                                    id="workspace-resume-text"
                                    placeholder={cadenceEnabled ? "Include your work history and the dates for each role." : undefined}
                                    ref={pasteInputRef}
                                    onPaste={cadenceEnabled ? (event) => {
                                        const field = event.currentTarget;
                                        if (field.value) return;
                                        // A whole resume lands at the end of the field. Show the first role for review.
                                        requestAnimationFrame(() => {
                                            if (field.isConnected && field.scrollHeight > field.clientHeight) {
                                                field.setSelectionRange(0, 0);
                                                field.scrollTop = 0;
                                            }
                                        });
                                    } : undefined}
                                    data-testid="workspace-resume-text"
                                    value={resumeText}
                                    onChange={(event) => onResumeTextChange(event.target.value)}
                                    aria-describedby={isTooShort || isTooLong ? "workspace-resume-length" : undefined}
                                    aria-invalid={isTooShort || isTooLong || undefined}
                                    className={cn(styles.field, styles.resumeField, "riyp-type-input")}
                                />
                                {isTooLong && (
                                    <p id="workspace-resume-length" className={cn(styles.lengthGuard, "riyp-type-figure-caption")}>
                                        <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                                        <span>That’s {resumeText.length.toLocaleString("en-US")} characters. Trim your resume to 30,000 characters or fewer.</span>
                                    </p>
                                )}
                                {isTooShort && !isTooLong && (
                                    <p id="workspace-resume-length" data-testid="workspace-resume-too-short" className={cn(styles.lengthGuard, "riyp-type-figure-caption")}>
                                        <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                                        <span>That&apos;s {charCount} characters. We need at least {MIN_RESUME_CHARS} to review it, so add the whole resume, including your experience.</span>
                                    </p>
                                )}
                            </div>
                        )}

                        {showReadPreview && (
                            <details className={cn("ui-disclosure group", styles.readPreview)} open={isTooShort || undefined} data-testid="workspace-read-preview">
                                <summary className={cn(styles.readSummary, "focus-ring riyp-surface-link")}>
                                    <span className="min-w-0 flex-1">
                                        <span className={cn("block text-foreground", cadenceEnabled ? "riyp-type-control" : "text-sm font-semibold")}>What we read</span>
                                        <span className="mt-0.5 block text-sm text-muted-foreground riyp-type-caption" data-testid="workspace-read-summary" data-tone={readSummary?.tone}>
                                            {wordCount} {wordCount === 1 ? "word" : "words"}{readSummary ? `. ${readSummary.text}` : ""}
                                        </span>
                                        {excerpt && (
                                            <span className="mt-1 block whitespace-pre-line break-words riyp-type-excerpt" data-testid="workspace-read-excerpt">
                                                {excerpt}
                                            </span>
                                        )}
                                    </span>
                                    <CaretDown data-affordance className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
                                </summary>
                                {isTooShort && (
                                    <p id="workspace-resume-length" data-testid="workspace-resume-too-short" className={cn(styles.lengthGuard, "riyp-type-figure-caption")}>
                                        <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                                        <span>{isProfile ? `We could only read ${charCount} characters, and we need at least ${MIN_RESUME_CHARS}. Save a fresh PDF from your LinkedIn profile and upload that.` : `We could only read ${charCount} characters, and we need at least ${MIN_RESUME_CHARS}. A scanned or image-only PDF often does this. Paste the text instead.`}</span>
                                    </p>
                                )}
                                {readFindings.length > 0 && (
                                    <div className={styles.readFindings} data-testid="workspace-read-findings">
                                        <p className={cn(styles.readNote, "riyp-type-figure-caption")}>{FILE_READ_NOTE}</p>
                                        <ul className="riyp-type-figure-caption">
                                            {readFindings.map((finding) => (
                                                <li key={finding.id} data-state={finding.state}>
                                                    <span>{finding.label}</span>
                                                    {finding.excerpt && <span className={styles.readExcerpt}>{finding.excerpt}</span>}
                                                </li>
                                            ))}
                                        </ul>
                                    </div>
                                )}
                                <pre className={cn(styles.readText, "riyp-type-excerpt")} tabIndex={0} aria-label="Text we read from your file">{resumeText.trim()}</pre>
                                {!isProfile && <button type="button" data-testid="workspace-edit-read-text" onClick={handleEditReadText} className={cn(styles.textAction, "riyp-type-control")}>
                                    <TextAlignLeft className="size-4" aria-hidden="true" />
                                    {isTooShort ? "Paste the text instead" : "Fix the text"}
                                </button>}
                            </details>
                        )}

                        {!cadenceEnabled && !fileName && !showPaste && !isProfile && (
                            <div className={cn(hasRejectedResume ? "mt-4" : "mt-3", "flex flex-wrap items-center justify-center gap-x-6")}>
                                <button
                                    type="button"
                                    data-testid="workspace-paste-mode"
                                    onClick={() => {
                                        setHasRejectedResume(false);
                                        setShowPaste(true);
                                    }}
                                    disabled={isReadingFile}
                                    className={styles.textAction}
                                >
                                    <TextAlignLeft className="size-4" />
                                    {holdingDraft ? "Use pasted text" : "Paste the text instead"}
                                </button>
                                {/* The sample stays within reach of a visitor deciding whether to hand over the file (Impeccable 12). */}
                                {!user && !isRevision && (
                                    <Link href="/sample-report" className="riyp-link-quiet inline-flex min-h-11 items-center text-sm" data-testid="workspace-sample-link">See Jordan&apos;s report</Link>
                                )}
                            </div>
                        )}

                        {!cadenceEnabled && privacyLine}

                        {resumeOnFile && postingReadIncluded && !isProfile && resumeText.trim().length > 0 && (resumeOnFile.state.status !== "none" || resumeOnFile.offer) && (
                            <p className="mt-4 text-sm text-muted-foreground riyp-type-figure-caption" role="status" data-testid="resume-on-file" data-state={resumeOnFile.state.status} data-offer={resumeOnFile.offer ?? undefined}>
                                {resumeOnFile.state.status === "loaded" ? (
                                    <>{RESUME_ON_FILE_LOADED}{" "}<button type="button" className="riyp-link-quiet riyp-type-control" onClick={resumeOnFile.onRemove} data-testid="resume-on-file-remove">{RESUME_ON_FILE_REMOVE}</button></>
                                ) : resumeOnFile.state.status === "kept" ? (
                                    <>{RESUME_ON_FILE_KEPT}{" "}<button type="button" className="riyp-link-quiet riyp-type-control" onClick={resumeOnFile.onRemove} data-testid="resume-on-file-remove">{RESUME_ON_FILE_REMOVE}</button></>
                                ) : resumeOnFile.state.status === "removed" ? (
                                    RESUME_ON_FILE_REMOVED
                                ) : resumeOnFile.state.status === "error" ? (
                                    resumeOnFile.state.message
                                ) : (
                                    // An account keeps one resume on file: when a different one is there, the offer says this replaces it.
                                    <>{resumeOnFile.offer === "replace" ? RESUME_ON_FILE_REPLACE_OFFER : RESUME_ON_FILE_OFFER}{" "}<button type="button" className="riyp-link-quiet riyp-type-control" onClick={() => resumeOnFile.onKeep(fileName)} disabled={resumeOnFile.state.status === "saving"} data-testid="resume-on-file-keep">{resumeOnFile.offer === "replace" ? RESUME_ON_FILE_REPLACE : RESUME_ON_FILE_KEEP}</button></>
                                )}
                            </p>
                        )}

                        <div className={styles.jobSection}>
                            <button
                                type="button"
                                data-testid="workspace-role-toggle"
                                onClick={() => setShowJD((current) => !current)}
                                aria-expanded={showJD}
                                aria-controls="workspace-job-context"
                                className={cn(styles.roleToggle, "focus-ring riyp-type-action")}
                            >
                                {cadenceEnabled ? (
                                    <>
                                        {showJD ? <Minus size={18} aria-hidden="true" /> : <Plus size={18} aria-hidden="true" />}
                                        <span className="flex-1">{focusPosting ? "The job posting" : jobDescription.trim() ? "Job posting" : "Add a job posting"}</span>
                                        {postingAdded ? (
                                            <span className={cn(styles.jobStatus, "riyp-type-figure-caption")}><Check size={16} aria-hidden="true" /> Added</span>
                                        ) : !focusPosting && <span className={cn(styles.jobStatus, "riyp-type-figure-caption")}>Optional</span>}
                                    </>
                                ) : (
                                    <>
                                        <Target className={cn(styles.roleIcon, "size-5 shrink-0", showJD ? "text-brand" : "text-muted-foreground")} weight="bold" />
                                        <span className="min-w-0 flex-1">
                                            <span className="block text-base font-semibold text-foreground">{focusPosting ? "The job posting" : <>Compare with a job <span className="font-normal text-muted-foreground">(optional)</span></>}</span>
                                        </span>
                                        {postingAdded && <Check className="size-4 text-brand" weight="bold" />}
                                        <CaretDown className={cn("size-4 text-muted-foreground transition-transform", showJD && "rotate-180")} />
                                    </>
                                )}
                            </button>

                            {showJD && (
                                <div id="workspace-job-context" className="ui-state-enter pb-3">
                                    <label htmlFor="workspace-job-description" className="sr-only">Job posting</label>
                                    <textarea
                                        ref={postingRef}
                                        id="workspace-job-description"
                                        data-testid="workspace-job-description"
                                        value={jobDescription}
                                        aria-required={focusPosting || undefined}
                                        aria-describedby={postingIssue ? "workspace-run-hint" : undefined}
                                        onChange={(event) => onJobDescChange(event.target.value)}
                                        className={cn(styles.field, "riyp-type-input")}
                                        placeholder="Paste the job posting here…"
                                    />
                                </div>
                            )}
                        </div>

                        {cadenceEnabled && privacyLine}

                        {showRun && !noNewReviews && (
                            <Button
                                data-testid="workspace-run-report"
                                variant="primary"
                                size={cadenceEnabled ? "lg" : undefined}
                                className={cn(styles.runAction, "riyp-type-action")}
                                onClick={onRun}
                                aria-describedby={runHint ? "workspace-run-hint" : undefined}
                                disabled={Boolean(accountCheck) || !hasContent || isTooShort || isTooLong || isReadingFile || generationPaused || Boolean(postingIssue)}
                                isLoading={isLoading}
                                loadingLabel={isProfile ? "Reading your profile…" : "Reading your resume…"}
                            >
                                {generationPaused ? "Reports are paused" : isTooLong ? "Shorten your resume to begin" : isTooShort ? (isProfile ? "That PDF is too short to review" : "Add more of your resume to begin") : hasContent ? (
                                    <span className="flex items-center gap-2">
                                        {runLabel} <ArrowRight className="size-5" weight="bold" />
                                    </span>
                                ) : isProfile ? "Choose your LinkedIn PDF to begin" : showPaste ? "Paste your resume to begin" : hasRejectedResume ? "Choose a valid resume to begin" : "Choose a resume to begin"}
                            </Button>
                        )}

                        {noNewReviews && accessLinks}
                        {(runHint || focusPosting) && (
                            <div className={styles.privacy}>
                                {runHint && <p id="workspace-run-hint" className={cn(styles.runHint, "riyp-type-figure-caption")}>{runHint}</p>}
                                {accountCheck?.retry && (
                                    <button type="button" disabled={checking} className={cn(styles.textAction, "riyp-type-control")}
                                        onClick={async () => {
                                            setChecking(true);
                                            try { await accountCheck.retry?.(); } finally { setChecking(false); }
                                        }}>
                                        {checking ? "Checking your account…" : "Check my account again"}
                                    </button>
                                )}
                                {focusPosting && !noNewReviews && (
                                    <button type="button" onClick={onLeavePosting} className={cn(styles.textAction, "riyp-type-control")}>
                                        Switch to a new report
                                    </button>
                                )}
                            </div>
                        )}
                    </div>
                </section>

            </div>
    );

    return (
        <div
            data-visual-anchor="workspace-resume-empty"
            data-cadence-input={cadenceEnabled ? (entry ? "entry" : "review") : undefined}
            data-ink={entry ? "" : undefined}
            className={cn(styles.root, cadenceEnabled && styles.cadence, entry && styles.entry)}
        >
            {cadenceEnabled ? (
                <div className={styles.frame}>
                    {form}
                    {entry && !user && <ResumeSamples />}
                </div>
            ) : form}
        </div>
    );
}
