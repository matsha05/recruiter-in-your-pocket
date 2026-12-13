"use client";

import Link from "next/link";
import { ArrowRight } from "@phosphor-icons/react/dist/ssr";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/components/providers/AuthProvider";
import { accountBalanceLine, isBalanceKnown } from "@/lib/billing/accountPassStatus";
import { reportEntry } from "@/lib/marketing/report-entry";
import styles from "./LandingCadence.module.css";

export function ReportOffer() {
    const { user, isLoading } = useAuth();
    const entry = reportEntry(user, isLoading);
    const returning = !isLoading && user && isBalanceKnown(user) && !entry.free;
    return (
        <div className={styles.offer}>
            <h2 className={styles.heading} id="price-title" data-cadence-type="section-title">
                {returning ? "Your next report" : entry.free ? "Your first report is free." : "What’s in a report?"}
            </h2>
            <p className="riyp-type-body">
                {returning
                    ? accountBalanceLine(user)
                    : <>See your score, what stood out and which lines to work on. You get every note.{entry.free && " No card required."}</>}
            </p>
            <Button asChild size="lg" className="riyp-type-action">
                <Link href={entry.href} data-analytics-cta="closing_report">
                    {entry.label} <ArrowRight aria-hidden="true" />
                </Link>
            </Button>
        </div>
    );
}
