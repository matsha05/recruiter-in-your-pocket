"use client";

import Link from "next/link";
import { ArrowRight, ArrowUpRight } from "@phosphor-icons/react/dist/ssr";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/components/providers/AuthProvider";
import { PRICING_PLANS } from "@/lib/billing/pricing";
import { useNewPurchases } from "@/components/providers/NewPurchases";
import { POSTING_READS_SENTENCE } from "@/lib/reports/posting-read-terms";
import { reportOffer } from "@/lib/marketing/report-entry";
import styles from "./LandingCadence.module.css";

export function ReportOffer() {
    const { user, isLoading, identityUnavailable } = useAuth();
    const entry = reportOffer(user, isLoading || identityUnavailable);
    return (
        <div className={styles.offer}>
            <h2 className={styles.heading} id="price-title" data-cadence-type="section-title">
                {entry.balance ? "Your reports" : entry.free ? entry.freeTitle : "What’s in a report?"}
            </h2>
            <p className="riyp-type-body">
                {entry.balance ? <>{entry.balance}. {entry.followUp}</> : (
                    <>See your score and every note on your resume. {entry.free && (user ? "You can save your report and download a PDF for free." : "Sign in to save your report or download a PDF for free.")} {entry.free && "No card required."}</>
                )}
            </p>
            <Button asChild size="lg" className="riyp-type-action">
                <Link href={entry.href} data-analytics-cta="closing_report">
                    {entry.label} <ArrowRight aria-hidden="true" />
                </Link>
            </Button>
        </div>
    );
}

export function PassOffer() {
    const { user, isLoading, identityUnavailable } = useAuth();
    const { known, unlimited } = reportOffer(user, isLoading || identityUnavailable);
    const purchasesEnabled = useNewPurchases();
    const pass = PRICING_PLANS["30d"];
    return (
        <>
            <div className={styles.rate}>
                <h3 data-cadence-type="subhead">{unlimited ? "Check a job posting" : "Five more reports"}</h3>
                {!unlimited && <span data-cadence-type="price">{pass.price}</span>}
            </div>
            <p className="riyp-type-body">
                {!unlimited && "The Job Search Pass lasts 90 days. It won’t renew. "}
                {POSTING_READS_SENTENCE}
                {purchasesEnabled && known && !user && " You’ll sign in with your checkout email to use the pass."}
            </p>
            {!unlimited && !purchasesEnabled && <p className="riyp-type-body">New passes are paused for now.</p>}
            <Link className={styles.link + " riyp-type-action"} href={unlimited ? "/reports" : "/pricing"}>
                {unlimited ? "Choose a saved report" : "Pricing and eligibility"} <ArrowUpRight aria-hidden="true" />
            </Link>
        </>
    );
}
