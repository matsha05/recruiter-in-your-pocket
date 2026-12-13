"use client";

import { POSTING_READS_FEATURE } from "@/lib/reports/posting-read-terms";
import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/components/providers/AuthProvider";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { UnlockValueList } from "@/components/shared/UnlockValueList";
import { ArrowClockwise } from "@phosphor-icons/react";
import { Analytics } from "@/lib/analytics";
import { getUnlockContext, type UnlockContext, type UnlockSection } from "@/lib/unlock/unlockContext";
import { useNewPurchases } from "@/components/providers/NewPurchases";
import { saveCheckoutWorkspaceState } from "@/lib/unlock/unlockContext";
import { useReportExitGuard } from "@/components/reports/report-exit-guard";
import { AnswerSaveHelp, focusAnswerIssue } from "@/components/reports/AnswerSaveHelp";
import { WorklistSaves } from "./report/worklist/useWorklistSaves";
import type { AnswerIssue } from "@/lib/reports/worklist-saves";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { isPassSpent } from "@/lib/billing/accountPassStatus";
import { isUnlimitedPassTier } from "@/lib/billing/entitlements";
import { JOB_SEARCH_PASS_DECISION } from "@/lib/billing/pricing";
import { getCheckoutRestoreHref, normalizeCheckoutReturnTo } from "@/lib/billing/checkoutReturn";
import { getSavedReportRevisionHref } from "@/lib/reports/saved-report-revision";
import type { ReportDocumentKind } from "@/lib/reports/report-document";

export type CheckoutRevision = { reportId: string; document: ReportDocumentKind };

interface PaywallModalProps {
    isOpen: boolean;
    onClose: () => void;
    creditsRemaining?: number;
    hasCurrentReport?: boolean;
    checkoutRevision?: CheckoutRevision;
    /** Opens sign-in for a visitor whose browser or network has used the anonymous free report. */
    onSignInForFreeReport?: () => void;
    beforeCheckout?: () => Promise<boolean>;
    unsavedAnswers?: { hasDraft: boolean; onSave?: () => void; onDiscard: () => void };
    workspaceState?: {
        report: unknown;
        resumeText: string;
        jobDescription: string;
    } | null;
}

const COMPLETE_REPORT_SUBTITLE = `${JOB_SEARCH_PASS_DECISION.freeBoundary} ${JOB_SEARCH_PASS_DECISION.whenToBuy}`;
// The price row under the list carries the term and the renewal fact.
const PASS_BULLETS = [
    "5 more complete reports",
    "Compare versions to see which lines came off the list",
    POSTING_READS_FEATURE,
];

// The title is the hook: what the visitor was doing when the pass came up, and the application it's for
// (docs/copy-system.md §8, Matt, November 11, 2026). The list, the price and the terms under it stay literal.
const DEFAULT_UNLOCK_TITLE = "Ready for another look?";
const CONTEXT_UNLOCK_TITLE: Record<UnlockSection, string> = {
    evidence_ledger: "Would a recruiter still ask the same question?",
    bullet_upgrades: "How do your new lines read together?",
    missing_wins: "What stands out now?",
    job_alignment: "Have a particular job in mind?",
    export_pdf: "PDFs are included when you sign in.",
};

export default function PaywallModal({
    isOpen,
    onClose,
    hasCurrentReport = false,
    checkoutRevision,
    onSignInForFreeReport,
    beforeCheckout,
    unsavedAnswers,
    workspaceState = null,
}: PaywallModalProps) {
    const router = useRouter();
    const { leave } = useReportExitGuard();
    const { user, isLoading: authLoading, identityUnavailable, refreshUser } = useAuth();
    const checkAccount = authLoading || identityUnavailable || Boolean(user && !user.membership);
    const included = isUnlimitedPassTier(user?.membership);
    const [email, setEmail] = useState("");
    const [loading, setLoading] = useState(false);
    const [leaveWithoutSaving, setLeaveWithoutSaving] = useState(false);
    const [restoreLoading, setRestoreLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const saves = useContext(WorklistSaves);
    const [blocked, setBlocked] = useState<AnswerIssue[]>([]);
    const returnTo = useRef<AnswerIssue | null>(null);
    const help = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (blocked.length) help.current?.querySelector("button")?.focus();
    }, [blocked]);
    const [unlockContext, setUnlockContext] = useState<UnlockContext | null>(null);

    const isLoggedIn = !!user;
    const revisionReturnTo = isLoggedIn && !hasCurrentReport && checkoutRevision
        ? normalizeCheckoutReturnTo(getSavedReportRevisionHref(checkoutRevision.reportId))
        : null;
    const purchasesEnabled = useNewPurchases();
    // A shared device or network can have a report in progress or already used.
    // The signed-out visitor’s own account balance is still unknown.
    const offerFreeSignIn = !isLoggedIn && !hasCurrentReport && Boolean(onSignInForFreeReport);

    const handleFreeSignIn = () => {
        Analytics.track("paywall_free_sign_in_clicked", { billing_enabled: purchasesEnabled });
        onSignInForFreeReport?.();
    };

    const freeSignInOffer = offerFreeSignIn ? (
        <div className="mb-5" data-testid="paywall-free-sign-in">
            <Button className="w-full" onClick={handleFreeSignIn}>
                Sign in to check
            </Button>
        </div>
    ) : null;

    useEffect(() => {
        if (!isOpen) return;
        const context = getUnlockContext();
        setUnlockContext(context);
        if (context?.section) {
            Analytics.paywallViewed(`section_${context.section}`);
        }
    }, [isOpen]);

    const unlockTitle = useMemo(
        () => (unlockContext?.section && CONTEXT_UNLOCK_TITLE[unlockContext.section]) || DEFAULT_UNLOCK_TITLE,
        [unlockContext],
    );

    const attempt = useRef(0);
    const cancelAttempt = useCallback(() => { attempt.current++; }, []);
    useLayoutEffect(() => {
        // Closing the dialog or switching accounts cancels the handoff and the
        // decision to continue without saving, even if the same visitor returns.
        setLoading(false);
        setLeaveWithoutSaving(false);
        setBlocked([]);
        return cancelAttempt;
    }, [cancelAttempt, isOpen, user?.id, workspaceState?.report, revisionReturnTo, checkAccount, included]);

    const handleCheckout = async () => {
        if (checkAccount || included) return;
        const current = ++attempt.current;
        setLoading(true);
        setError(null);

        const checkoutEmail = isLoggedIn ? user.email : email.trim();

        if (!checkoutEmail) {
            setError("Enter the email address you want to use for billing.");
            setLoading(false);
            return;
        }

        try {
            if (beforeCheckout) {
                const saved = await beforeCheckout();
                if (current !== attempt.current) return;
                if (!saved) {
                    const issues = saves?.blockedAnswers();
                    if (issues?.length) setBlocked(issues);
                    else setError("We couldn’t save your latest answers. Try again before going to checkout.");
                    return;
                }
            }
            const unlockSection = unlockContext?.section || null;
            Analytics.checkoutStarted("30d", 29);
            const res = await fetch("/api/checkout", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    tier: "30d",
                    email: checkoutEmail,
                    source: "paywall",
                    ...(revisionReturnTo ? { returnTo: revisionReturnTo } : {}),
                    idempotencyKey: crypto.randomUUID(),
                    unlockSection
                })
            });

            const result = await res.json();
            if (current !== attempt.current) return;

            if (result.ok && result.url) {
                if (workspaceState?.report) {
                    saveCheckoutWorkspaceState({ ...workspaceState, ...(user?.id && { accountId: user.id }) });
                }
                // Only a confirmed redirect completes the choice to leave the draft behind.
                if (leaveWithoutSaving) unsavedAnswers?.onDiscard();
                window.location.href = result.url;
            } else {
                Analytics.track("checkout_start_failed", { source: "paywall", tier: "30d" });
                setError(result.message || "Checkout could not start. Try again or restore an existing purchase.");
            }
        } catch {
            if (current !== attempt.current) return;
            Analytics.track("checkout_start_failed", { source: "paywall", tier: "30d" });
            setError("Checkout didn’t start. Try again, or restore a purchase you’ve already made.");
        } finally {
            if (current === attempt.current) setLoading(false);
        }
    };

    const handleOpenChange = (open: boolean) => {
        if (!open) {
            setEmail("");
            setLeaveWithoutSaving(false);
            setError(null);
            onClose();
        }
    };

    const handleRestore = () => leave(() => {
        Analytics.track("billing_restore_requested", { source: "paywall" });
        setRestoreLoading(true);
        router.push(getCheckoutRestoreHref(revisionReturnTo));
    });

    if (isOpen && checkAccount) {
        return (
            <Dialog open onOpenChange={handleOpenChange}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{authLoading ? "Checking your account…" : "We couldn’t check your account."}</DialogTitle>
                        <DialogDescription>We’ll check for an existing pass before opening checkout.</DialogDescription>
                    </DialogHeader>
                    {!authLoading && <Button type="button" disabled={loading} onClick={async () => {
                        setLoading(true);
                        try { await refreshUser(); } finally { setLoading(false); }
                    }}>{loading ? "Checking your account…" : "Check my account again"}</Button>}
                </DialogContent>
            </Dialog>
        );
    }

    // A session change or a successful retry can reveal access while this dialog is open.
    if (isOpen && included) {
        return (
            <Dialog open onOpenChange={handleOpenChange}>
                <DialogContent className="max-w-md p-7">
                    <DialogHeader>
                        <DialogTitle className="pr-7 font-display text-heading">Your next review is included.</DialogTitle>
                        <DialogDescription>
                            {user?.membership === "lifetime" ? "You have lifetime access." : "Your monthly plan is active."} You don’t need another pass.
                        </DialogDescription>
                    </DialogHeader>
                    <Button type="button" onClick={() => handleOpenChange(false)}>
                        {hasCurrentReport ? "Back to my report" : "Back to my resume"}
                    </Button>
                </DialogContent>
            </Dialog>
        );
    }

    if (!purchasesEnabled) {
        const description = offerFreeSignIn
            ? "Someone else may have started a free report on this device or network."
            : hasCurrentReport
                ? "Your existing report stays available."
                : null;
        return (
            <Dialog open={isOpen} onOpenChange={handleOpenChange}>
                <DialogContent className="max-w-md p-7">
                    <DialogHeader className="text-center">
                        {/* The title keeps clear of the close button in the corner (new-visitor walk, November 20, 2026). */}
                        <DialogTitle className="px-7 font-display text-heading text-balance">
                            {offerFreeSignIn ? "You may still have a free report" : "Passes are paused for now"}
                        </DialogTitle>
                        {description ? (
                            <DialogDescription className="mx-auto max-w-sm text-sm">{description}</DialogDescription>
                        ) : null}
                    </DialogHeader>
                    {offerFreeSignIn ? <div className="mt-5">{freeSignInOffer}</div> : null}
                    <Button className={offerFreeSignIn ? "w-full" : "mt-5 w-full"} variant={offerFreeSignIn ? "secondary" : "primary"} onClick={onClose}>
                        {hasCurrentReport ? "Back to my report" : "Back to my resume"}
                    </Button>
                </DialogContent>
            </Dialog>
        );
    }

    // Showing the choices alone cannot submit the payment form.
    if (unsavedAnswers && !leaveWithoutSaving) {
        return (
            <Dialog open={isOpen} onOpenChange={handleOpenChange}>
                <DialogContent key="answers" className="max-w-[420px] p-6 sm:p-7">
                    <DialogHeader>
                        <DialogTitle className="pr-7 font-display text-heading">{unsavedAnswers.hasDraft ? "Keep your draft?" : "Keep your answers?"}</DialogTitle>
                        <DialogDescription>
                            {unsavedAnswers.hasDraft ? (
                                "Your draft is only in this tab. Going to checkout will discard it and any unsaved answers. Go back to finish your edit or copy what you want to keep."
                            ) : <>
                                Your answers aren’t saved with this report. You’ll lose them if you go to checkout.{" "}
                                {unsavedAnswers.onSave
                                    ? "Save them with your report or go back and copy what you need."
                                    : "Go back to your report and copy what you want to keep."}
                            </>}
                        </DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-2">
                        {unsavedAnswers.onSave && (
                            <Button type="button" onClick={() => {
                                handleOpenChange(false);
                                unsavedAnswers.onSave?.();
                            }}>
                                {isLoggedIn ? "Save my report" : "Sign in to save"}
                            </Button>
                        )}
                        <Button type="button" variant={unsavedAnswers.onSave ? "secondary" : "primary"} onClick={() => handleOpenChange(false)}>
                            Back to my report
                        </Button>
                        <Button type="button" variant="quiet" onClick={() => setLeaveWithoutSaving(true)}>
                            Continue without saving
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>
        );
    }

    return (
        <Dialog open={isOpen} onOpenChange={handleOpenChange}>
            <DialogContent className="max-w-[440px] p-6 sm:p-7" onCloseAutoFocus={(event) => {
                const issue = returnTo.current;
                returnTo.current = null;
                if (issue && focusAnswerIssue(issue)) event.preventDefault();
            }}>
                <DialogHeader className="text-center mb-4">
                    <DialogTitle className="px-7 font-display text-xl font-bold text-balance">
                        {offerFreeSignIn ? "You may still have a free report" : unlockTitle}
                    </DialogTitle>
                    <DialogDescription className="text-sm">
                        {offerFreeSignIn
                            ? "Someone else may have started a free report on this device or network."
                            : isPassSpent(user) ? JOB_SEARCH_PASS_DECISION.passSpent
                            : hasCurrentReport ? COMPLETE_REPORT_SUBTITLE : JOB_SEARCH_PASS_DECISION.whenToBuy}
                        {revisionReturnTo && (checkoutRevision?.document === "linkedin"
                            ? " After checkout, you’ll need to upload your revised LinkedIn PDF again."
                            : " After checkout, you’ll need to upload or paste your revised resume again.")}
                    </DialogDescription>
                </DialogHeader>

                {freeSignInOffer}

                <div className="mb-5 border-y border-line bg-surface-sky/45 px-4 py-4">
                    <UnlockValueList items={PASS_BULLETS} dense />
                </div>

                <div className="mb-5 grid grid-cols-[0.8fr_1.2fr] border-y border-line py-4">
                    <div>
                        <p className="font-display text-title text-foreground">$29</p>
                        <p className="mt-1 text-sm text-muted-foreground">one-time</p>
                    </div>
                    <div className="border-l border-line pl-4 text-sm text-muted-foreground">
                        Good for 90 days. No automatic renewal.
                    </div>
                </div>

                {blocked.length ? (
                    <div id="checkout-error" ref={help} role="alert" className="mb-1 text-sm">
                        <AnswerSaveHelp issues={blocked} onShow={(issue) => {
                            returnTo.current = issue;
                            handleOpenChange(false);
                        }} />
                    </div>
                ) : <form
                    className="mb-1"
                    onSubmit={(event) => {
                        event.preventDefault();
                        void handleCheckout();
                    }}
                >
                    {isLoggedIn ? (
                        <>
                            <p className="text-sm text-muted-foreground mb-3 text-center">
                                Continue with <strong className="text-foreground">{user.email}</strong>
                            </p>
                            <Button
                                type="submit"
                                className="w-full"
                                variant={offerFreeSignIn ? "secondary" : "primary"}
                                isLoading={loading}
                                loadingLabel="Opening checkout…"
                            >
                                Continue to checkout
                            </Button>
                        </>
                    ) : (
                        <>
                            <Label htmlFor="checkout-email" className="text-muted-foreground text-xs mb-2 block">
                                Your email
                            </Label>
                            <Input
                                id="checkout-email"
                                type="email"
                                autoComplete="email"
                                inputMode="email"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                aria-invalid={Boolean(error)}
                                aria-describedby={error ? "checkout-error checkout-access checkout-terms" : "checkout-access checkout-terms"}
                                placeholder="you@example.com"
                            />
                            <p id="checkout-access" className="mt-1 mb-3 text-sm text-muted-foreground">
                                Use an email you can access. You’ll sign in with it to use your pass.
                            </p>
                            <Button
                                type="submit"
                                className="w-full"
                                variant={offerFreeSignIn ? "secondary" : "primary"}
                                disabled={!email.trim()}
                                isLoading={loading}
                                loadingLabel="Opening checkout…"
                            >
                                Continue to checkout
                            </Button>
                        </>
                    )}
                </form>}

                <Button
                    variant="quiet"
                    className="w-full text-muted-foreground"
                    onClick={handleRestore}
                    isLoading={restoreLoading}
                    loadingLabel="Checking access…"
                >
                    <ArrowClockwise className="mr-2 size-4" weight="bold" />
                    Restore access
                </Button>

                {error && (
                    <div id="checkout-error" role="alert" aria-live="polite" className="mb-3 border-l-2 border-destructive bg-destructive/10 p-2 text-center text-sm text-destructive">
                        {error}
                    </div>
                )}

                <p id="checkout-terms" className="text-center text-xs text-muted-foreground">
                    Stripe handles payment. You can request a full refund within 14 calendar days of purchase if you haven&rsquo;t used a paid report (see the <Link href="/terms" className="riyp-link-quiet">Terms</Link>). By continuing, you agree to the <Link href="/privacy" className="riyp-link-quiet">Privacy Policy</Link>.
                </p>
            </DialogContent>
        </Dialog>
    );
}
