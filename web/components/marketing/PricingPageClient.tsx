"use client";

import { POSTING_READS_AFTER_FIVE, POSTING_READS_SENTENCE } from "@/lib/reports/posting-read-terms";
import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Info, LockKey } from "@phosphor-icons/react";
import Footer from "@/components/landing/Footer";
import { Pile } from "@/components/materials/Pile";
import rhythm from "@/components/materials/Rhythm.module.css";
import { ResearchLink } from "@/components/research/ResearchLink";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/components/providers/AuthProvider";
import { Analytics } from "@/lib/analytics";
import { reportOffer } from "@/lib/marketing/report-entry";
import { cadenceEnabled, isLaunchFlagEnabled } from "@/lib/launch/flags";
import { useNewPurchases } from "@/components/providers/NewPurchases";
import { FREE_REPORT_ENTITLEMENT, JOB_SEARCH_PASS_DECISION, PRICING_PLANS, REFUND_WINDOW_DAYS } from "@/lib/billing/pricing";
import { getCheckoutRestoreHref, normalizeCheckoutReturnTo } from "@/lib/billing/checkoutReturn";
import { cn } from "@/lib/utils";
import styles from "./PricingPage.module.css";

type PricingTier = "30d";

/** Both layouts use the same checkout, return path and account balance.
 * Cadence keeps each offer beside its own action at every width. */
export default function PricingPageClient({ returnTo: requestedReturnTo = null, paymentCancelled = false }: {
    returnTo?: string | null;
    paymentCancelled?: boolean;
}) {
    const { user, isLoading, identityUnavailable, refreshUser } = useAuth();
    const entry = reportOffer(user, isLoading || identityUnavailable);
    const title = entry.balance ? "Your reports" : entry.free ? entry.freeTitle : "Resume review pricing";
    const [checking, setChecking] = useState(false);
    const checkMessage = isLoading ? "Checking your account…"
        : identityUnavailable ? "We couldn’t check whether you’re signed in."
        : "We couldn’t check your balance. Check again before buying a pass.";
    const passReportsLeft = user?.paidUsesLeft ?? 0;
    const passDaysLeft = user?.daysLeft ?? 0;
    const [loadingTier, setLoadingTier] = useState<PricingTier | null>(null);
    const billingEnabled = isLaunchFlagEnabled("billingUnlock");
    const purchasesEnabled = useNewPurchases();
    const returnTo = normalizeCheckoutReturnTo(requestedReturnTo);
    const purchaseHelp = (
        <Link className="riyp-link" href={getCheckoutRestoreHref(returnTo)}>
            {billingEnabled ? "Restore access" : "Get help with your pass"}
        </Link>
    );

    // The server reserves an available pass before consulting the free allowance (migration 021).
    const creditOrder = purchasesEnabled && entry.known && !entry.unlimited && (entry.free || Number(user?.freeUsesLeft) > 0)
        ? "We use the pass before any free report."
        : "";

    async function handleCheckout() {
        const tier: PricingTier = "30d";
        let checkoutError = "Checkout didn’t open. Try again, and if it keeps happening, write to support.";
        try {
            setLoadingTier(tier);
            Analytics.checkoutStarted(tier, 29);
            const res = await fetch("/api/checkout", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    tier,
                    source: "pricing",
                    idempotencyKey: crypto.randomUUID(),
                    ...(returnTo ? { returnTo } : {}),
                }),
            });
            const data = await res.json();
            if (!data.ok || !data.url) {
                checkoutError = typeof data.message === "string" && data.message.trim() ? data.message : checkoutError;
                throw new Error(checkoutError);
            }
            window.location.href = data.url;
        } catch {
            Analytics.track("checkout_start_failed", { source: "pricing", tier });
            // Loaded on failure only, so sonner stays out of the pricing page's first load.
            void import("sonner").then(({ toast }) => toast.error(checkoutError));
        } finally {
            setLoadingTier(null);
        }
    }

    const reportAction = !entry.known && !isLoading ? (
        <Button size="lg" disabled={checking} onClick={async () => {
            setChecking(true);
            try { await refreshUser(); } finally { setChecking(false); }
        }}>
            {checking ? "Checking your account…" : identityUnavailable ? "Check my account again" : "Check my balance again"}
        </Button>
    ) : (
        <Button asChild size="lg">
            <Link
                href={entry.href}
                data-testid="pricing-hero-free-action"
                onClick={() => {
                    if (entry.free) Analytics.track("pricing_run_free_review_clicked", { source: "pricing_page" });
                }}
            >
                {entry.label} <ArrowRight weight="bold" aria-hidden="true" />
            </Link>
        </Button>
    );
    const guestAccess = purchasesEnabled && entry.known && !user ? (
        <p id="pass-sign-in" className={cadenceEnabled ? "riyp-type-caption" : "mt-2 text-sm text-muted-foreground"}>
            At checkout, use an email you can access. You’ll sign in with it to use your pass.
        </p>
    ) : null;
    const passAction = !entry.known ? null : entry.unlimited ? (
        <Button asChild variant="secondary" size="lg"><Link href="/reports">Choose a saved report</Link></Button>
    ) : purchasesEnabled ? (
        <Button type="button" variant="secondary" size="lg" data-testid="pricing-hero-paid-action" onClick={handleCheckout}
            aria-describedby={guestAccess ? "pass-sign-in" : undefined}
            disabled={loadingTier === "30d"} aria-busy={loadingTier === "30d" || undefined}>
            {loadingTier === "30d" ? "Opening checkout…" : JOB_SEARCH_PASS_DECISION.cta}
        </Button>
    ) : (
        <Button type="button" variant="secondary" size="lg" disabled data-testid="pricing-hero-paid-action">
            <LockKey aria-hidden="true" weight="bold" />
            Passes are paused for now
        </Button>
    );

    return (
        <div data-visual-anchor="pricing-page" className={rhythm.page}>
            <section className={cadenceEnabled ? styles.cadence : rhythm.opening} aria-labelledby="pricing-page-title">
                <h1 id="pricing-page-title" className={cadenceEnabled ? "riyp-type-verdict" : styles.title}>
                    {!cadenceEnabled && entry.free && !user ? "Your first report is free. Five more are $29." : title}
                </h1>

                {paymentCancelled ? (
                    <div role="status" className={styles.notice}>
                        <Info weight="bold" aria-hidden="true" />
                        <p><strong>Checkout canceled.</strong> Nothing was charged.</p>
                    </div>
                ) : null}

                {!cadenceEnabled && passReportsLeft > 0 && !paymentCancelled ? (
                    <div role="status" data-testid="pricing-active-pass" className={styles.notice}>
                        <Info weight="bold" aria-hidden="true" />
                        <p>
                            <strong>Your pass has {passReportsLeft} {passReportsLeft === 1 ? "report" : "reports"} left{passDaysLeft > 0 ? `, good for ${passDaysLeft} more ${passDaysLeft === 1 ? "day" : "days"}` : ""}.</strong>{" "}
                            <Link href="/workspace?new=1" className="riyp-link">New report</Link>
                        </p>
                    </div>
                ) : null}

                {returnTo ? (
                    <Link href={returnTo} className={cn("riyp-link", styles.back)}>Back to my comparison</Link>
                ) : null}

                {cadenceEnabled ? (
                    <>
                        <div className={styles.plans}>
                            <section className={styles.plan} aria-labelledby="included-title">
                                <div className={styles.rate}>
                                    <h2 id="included-title" className="riyp-type-figure-title">
                                        {entry.balance ? "Your account" : "Full resume review"}
                                    </h2>
                                    {entry.free && <span className="riyp-type-name">{PRICING_PLANS.free.price}</span>}
                                </div>
                                <div className={styles.details}>
                                    {entry.balance ? (
                                        <>
                                            <p className="riyp-type-body" data-testid={passReportsLeft > 0 ? "pricing-active-pass" : undefined}>
                                                {entry.balance}{passDaysLeft > 0 ? `, good for ${passDaysLeft} more ${passDaysLeft === 1 ? "day" : "days"}` : ""}.
                                            </p>
                                            <p className="riyp-type-body">{entry.followUp}</p>
                                        </>
                                    ) : entry.free ? (
                                        <p className="riyp-type-body">
                                            AI uses a recruiter’s criteria to score your resume and show you which lines stand out and why. {user ? "Save your report and download a PDF for free." : "Sign in to save your report and download a PDF for free."} No card required.
                                        </p>
                                    ) : (
                                        <p className="riyp-type-body" role="status">{checkMessage}</p>
                                    )}
                                </div>
                                <div className={styles.action}>{reportAction}</div>
                                {entry.free && <p className={`${styles.qualifications} riyp-type-caption`}>{FREE_REPORT_ENTITLEMENT.boundary}</p>}
                            </section>
                            <section className={styles.plan} aria-labelledby="pass-title">
                                <div className={styles.rate}>
                                    <h2 id="pass-title" className="riyp-type-figure-title">{entry.unlimited ? "Check a job posting" : PRICING_PLANS["30d"].label}</h2>
                                    {!entry.unlimited && <span className="riyp-type-name">{PRICING_PLANS["30d"].price}</span>}
                                </div>
                                <div className={styles.details}>
                                    <p data-testid="pricing-posting-reads" className="riyp-type-body">
                                        {!entry.unlimited && "Five reports in 90 days. No automatic renewal. "}{POSTING_READS_SENTENCE} {creditOrder}
                                    </p>
                                    {guestAccess}
                                </div>
                                <div className={styles.action}>{passAction}</div>
                                {!entry.unlimited && <p className={`${styles.qualifications} riyp-type-navigation`}>Already paid? {purchaseHelp}</p>}
                            </section>
                        </div>
                        <div className={styles.usage}>
                            <h2 className="riyp-type-figure-title">What uses a report?</h2>
                            <div>
                                <p className="riyp-type-body">
                                    You can edit a line or reopen a saved report as often as you like. A fresh review of your revised resume uses another report.
                                </p>
                                {!entry.unlimited && <p className="riyp-type-body">Posting checks are included until your pass ends, even if you’ve used all five reports.</p>}
                            </div>
                        </div>
                        <div id="pricing-privacy" />
                    </>
                ) : (
                    <div className={styles.offers}>
                        <Pile count={1} size="xl" outlined={0} label="One sheet of paper: your first report" className={styles.sheetFree} />
                        <Pile count={5} size="xl" label="Five sheets of paper: the Job Search Pass" className={styles.sheetPass} />

                        <div className={cn(styles.words, styles.wordsFree)}>
                            <h2>{entry.free ? "First report" : "Your account"}</h2>
                            {entry.free && <span className={styles.price}>$0</span>}
                            <p>{entry.balance ?? (entry.free
                                ? <>{FREE_REPORT_ENTITLEMENT.promise} {user ? "Save your report and download a PDF." : "Sign in to save and download a PDF."}</>
                                : checkMessage)}</p>
                        </div>
                        <div className={cn(styles.words, styles.wordsPass)}>
                            <h2>{entry.unlimited ? "Check a job posting" : "Job Search Pass"}</h2>
                            {!entry.unlimited && <span className={styles.price}>$29</span>}
                            {!entry.unlimited && <p>{JOB_SEARCH_PASS_DECISION.terms} {creditOrder}</p>}
                            <p data-testid="pricing-posting-reads">{POSTING_READS_SENTENCE}</p>
                        </div>

                        {entry.free && <p className={styles.boundary}>{FREE_REPORT_ENTITLEMENT.boundary}</p>}

                        {/* One action per offer. The nav is `display: contents`, so the buttons sit in their columns on
                            desktop and stack under both offers on phones without a second copy. */}
                        <nav aria-label="Pricing actions" className={styles.actions}>
                            <div className={styles.buttonFree}>{reportAction}</div>
                            <div className={styles.buttonPass}>{passAction}{guestAccess}</div>
                        </nav>
                    </div>
                )}

                {cadenceEnabled ? (
                    <section className={styles.terms} aria-labelledby="purchase-terms">
                        <h2 id="purchase-terms" className="riyp-type-figure-title">Payment and refunds</h2>
                        <ul className="riyp-type-body">
                            <li>Stripe handles the one-time payment. We never see or store your card number.{billingEnabled && " Taxes may apply at checkout."}</li>
                            <li>If you haven’t used a paid report, you can request a full refund within {REFUND_WINDOW_DAYS} days of purchase. <a className="riyp-link" href="mailto:support@recruiterinyourpocket.com">Email support</a> from the address you used at checkout. <Link href="/terms" className="riyp-link">Terms</Link></li>
                            <li>Your saved reports and their PDFs stay available after the pass ends.</li>
                        </ul>
                    </section>
                ) : (
                    <>
                        <ul className={styles.terms}>
                            <li><strong>One payment.</strong> The pass ends after 90 days and never renews.</li>
                            <li><strong>Stripe handles your card.</strong> We never see or store the number.</li>
                            <li><strong>Haven&rsquo;t used a paid report yet?</strong> Full refund within 14 days: write to support from your checkout email. <Link href="/terms" className="riyp-link">Terms</Link></li>
                            {!entry.unlimited && <li><strong>Used all five?</strong> Your saved reports and their PDFs stay open. {POSTING_READS_AFTER_FIVE} Another report needs a new pass.</li>}
                            <li><strong>Already paid?</strong> {purchaseHelp}</li>
                        </ul>
                        {purchasesEnabled ? <p className={styles.taxes}>Taxes may apply at checkout.</p> : null}
                    </>
                )}

            </section>

            <section className={cn(rhythm.section, rhythm.close)} aria-label="Other tools">
                <div className={styles.asides}>
                    <div>
                        <h2 className={cadenceEnabled ? "riyp-type-figure-title" : undefined}>{cadenceEnabled ? "How is this different from a resume builder?" : "Other tools do different jobs."}</h2>
                        <p className={cadenceEnabled ? "riyp-type-body" : undefined}>
                            {cadenceEnabled
                                ? "A builder helps you choose a layout. We help you decide which details deserve more space. In one study,"
                                : "Writers rewrite, keyword scanners match words, builders lay it out. A recruiter decides whether you get the call, and"}{" "}
                            <ResearchLink to="how-recruiters-read">recruiters who spent longer on Experience were more likely to move a resume forward</ResearchLink>.{" "}
                            {cadenceEnabled
                                ? <Link href="/compare" className="riyp-link">Compare features and prices with Jobscan, TopResume and five other tools.</Link>
                                : <><Link href="/compare" className="riyp-link">See how we compare with seven tools</Link>, Jobscan and TopResume among them, with each one&rsquo;s own prices.</>}
                        </p>
                    </div>
                </div>
            </section>
            <Footer />
        </div>
    );
}
