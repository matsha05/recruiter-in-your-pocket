"use client";

import { POSTING_READS_AFTER_FIVE, POSTING_READS_PER_DAY, POSTING_READS_SENTENCE } from "@/lib/reports/posting-read-terms";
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
import { accountBalanceLine, isBalanceKnown } from "@/lib/billing/accountPassStatus";
import { reportEntry } from "@/lib/marketing/report-entry";
import { cadenceEnabled, isLaunchFlagEnabled } from "@/lib/launch/flags";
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
    const { user, isLoading } = useAuth();
    const entry = reportEntry(user, isLoading);
    const returning = Boolean(cadenceEnabled && user && isBalanceKnown(user) && !entry.free && !isLoading);
    const title = returning ? "Your next report" : entry.free ? "Your first report is free." : "Resume review pricing";
    const canRun = Boolean(user?.membership && user.membership !== "free");
    const passReportsLeft = user?.paidUsesLeft ?? 0;
    const passDaysLeft = user?.daysLeft ?? 0;
    const [loadingTier, setLoadingTier] = useState<PricingTier | null>(null);
    const billingEnabled = isLaunchFlagEnabled("billingUnlock");
    const returnTo = normalizeCheckoutReturnTo(requestedReturnTo);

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

    const showHistory = returning && !canRun;
    const reportAction = (
        <Button asChild size="lg">
            <Link
                href={showHistory ? "/reports" : cadenceEnabled ? entry.href : "/workspace"}
                data-testid="pricing-hero-free-action"
                onClick={() => {
                    if (!cadenceEnabled || entry.free) Analytics.track("pricing_run_free_review_clicked", { source: "pricing_page" });
                }}
            >
                {showHistory ? "My reports" : cadenceEnabled ? entry.label : "Get your free report"} <ArrowRight weight="bold" aria-hidden="true" />
            </Link>
        </Button>
    );
    const passAction = billingEnabled ? (
        <Button type="button" variant="secondary" size="lg" data-testid="pricing-hero-paid-action" onClick={handleCheckout}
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
                    {cadenceEnabled ? title : "Your first report is free. Five more are $29."}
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
                                        {returning ? "Your account" : "Full resume review"}
                                    </h2>
                                    {entry.free && <span className="riyp-type-name">{PRICING_PLANS.free.price}</span>}
                                </div>
                                <div className={styles.details}>
                                    {returning ? (
                                        <>
                                            <p className="riyp-type-body" data-testid={passReportsLeft > 0 ? "pricing-active-pass" : undefined}>
                                                {accountBalanceLine(user)}{passDaysLeft > 0 ? `, good for ${passDaysLeft} more ${passDaysLeft === 1 ? "day" : "days"}` : ""}.
                                            </p>
                                            <p className="riyp-type-body">
                                                {canRun
                                                    ? "Bring a new resume or see how your edits changed the first impression."
                                                    : "You can still open a saved report, edit a line or download the PDF."}
                                            </p>
                                        </>
                                    ) : (
                                        <p className="riyp-type-body">
                                            AI reviews your resume using a recruiter’s criteria. See your score, which lines stand out and why. Try an edit in your own words.{entry.free && " No card required."}
                                        </p>
                                    )}
                                </div>
                                <div className={styles.action}>{reportAction}</div>
                                {entry.free && <p className={`${styles.qualifications} riyp-type-caption`}>{FREE_REPORT_ENTITLEMENT.boundary}</p>}
                            </section>
                            <section className={styles.plan} aria-labelledby="pass-title">
                                <div className={styles.rate}>
                                    <h2 id="pass-title" className="riyp-type-figure-title">{PRICING_PLANS["30d"].label}</h2>
                                    <span className="riyp-type-name">{PRICING_PLANS["30d"].price}</span>
                                </div>
                                <p className="riyp-type-body">
                                    Five more reports to use in 90 days. Check how your edits read or try a different resume. No automatic renewal.
                                </p>
                                <div className={styles.action}>{passAction}</div>
                                <p className={`${styles.qualifications} riyp-type-navigation`}>Already paid? <Link className="riyp-link" href={getCheckoutRestoreHref(returnTo)}>Restore access</Link></p>
                            </section>
                        </div>
                        <div className={styles.usage}>
                            <h2 className="riyp-type-figure-title">What uses a report?</h2>
                            <div>
                                <p className="riyp-type-body">
                                    You can edit a line or reopen a saved report as often as you like. A fresh review of your revised resume uses another report.
                                </p>
                                <p className="riyp-type-body" data-testid="pricing-posting-reads">
                                    With an active pass, you can check a resume we’ve already reviewed against up to {POSTING_READS_PER_DAY} job postings a day.
                                    These checks don’t use a report. They’re included until your pass ends, even if you’ve used all five.
                                </p>
                            </div>
                        </div>
                        <div id="pricing-privacy" />
                    </>
                ) : (
                    <div className={styles.offers}>
                        <Pile count={1} size="xl" outlined={0} label="One sheet of paper: your first report" className={styles.sheetFree} />
                        <Pile count={5} size="xl" label="Five sheets of paper: the Job Search Pass" className={styles.sheetPass} />

                        <div className={cn(styles.words, styles.wordsFree)}>
                            <h2>First report</h2>
                            <span className={styles.price}>$0</span>
                            <p>Where your resume stands, the recruiter&rsquo;s write-up, and every line that needs work. {FREE_REPORT_ENTITLEMENT.promise}</p>
                        </div>
                        <div className={cn(styles.words, styles.wordsPass)}>
                            <h2>Job Search Pass</h2>
                            <span className={styles.price}>$29</span>
                            <p>{JOB_SEARCH_PASS_DECISION.terms} {JOB_SEARCH_PASS_DECISION.whenToBuy}</p>
                            <p data-testid="pricing-posting-reads">{POSTING_READS_SENTENCE}</p>
                        </div>

                        <p className={styles.boundary}>{FREE_REPORT_ENTITLEMENT.boundary}</p>

                        {/* One action per offer. The nav is `display: contents`, so the buttons sit in their columns on
                            desktop and stack under both offers on phones without a second copy. */}
                        <nav aria-label="Pricing actions" className={styles.actions}>
                            <div className={styles.buttonFree}>{reportAction}</div>
                            <div className={styles.buttonPass}>{passAction}</div>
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
                            <li><strong>Used all five?</strong> Your saved reports and their PDFs stay open. {POSTING_READS_AFTER_FIVE} Another report needs a new pass.</li>
                            <li><strong>Already paid?</strong> <Link href={getCheckoutRestoreHref(returnTo)} className="riyp-link">Restore access</Link></li>
                        </ul>
                        {billingEnabled ? <p className={styles.taxes}>Taxes may apply at checkout.</p> : null}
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
