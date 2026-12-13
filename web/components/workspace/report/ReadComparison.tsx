"use client";

import { Clipping } from "@/components/materials/Clipping";
import { readCriticalMisses, withCriticalFirst } from "@/lib/reports/report-presentation";
import { scoreMoved } from "@/lib/score-utils";
import { cn } from "@/lib/utils";
import type { ReportData } from "./ReportTypes";
import { marksLine, missingWhere, quotedLine } from "./markup/MarkedRows";
import styles from "./ReadComparison.module.css";

type ReadComparisonProps = {
    previous: ReportData;
    current: ReportData;
};

type Fix = NonNullable<ReportData["top_fixes"]>[number];

function fixText(fix: Fix) {
    return fix?.fix || fix?.text || "";
}

/** A report's Critical Misses, in order: one to three, and whether there were more than three. */
function snapshot(report: ReportData) {
    const ordered = withCriticalFirst(report);
    const misses = readCriticalMisses(ordered);
    const fixes = (ordered.top_fixes || []).slice(0, Math.max(1, misses.count)).filter((fix) => fixText(fix));
    return {
        verdict: report.first_impression || report.first_impression_takeaway || report.summary || "",
        score: typeof report.score === "number" ? report.score : null,
        fixes,
        more: misses.more,
    };
}

/** An older report can show its own top concerns. Repeated advice alone cannot tell us whether a rewrite worked. */
export function ReadComparison({ previous, current }: ReadComparisonProps) {
    const before = snapshot(previous);
    const after = snapshot(current);
    const delta = before.score !== null && after.score !== null ? after.score - before.score : null;

    const caption = (when: string, count: number, index: number) => (count > 1 ? `${when} · Problem ${index + 1}` : when);
    const lineOf = (fix: Fix) => (marksLine(fix) ? quotedLine(fix) : missingWhere(fix));
    const sum = delta === null || !scoreMoved(delta) ? null : `Score ${delta > 0 ? "up" : "down"} ${Math.abs(delta)} since last time.`;

    return (
        <section aria-labelledby="read-comparison-title" className={styles.root} data-testid="read-comparison">
            <div className={styles.header}>
                <h2 id="read-comparison-title" className={styles.title}>What each report flagged.</h2>
            </div>

            <div className={styles.reads}>
                <article className={styles.read} aria-label="Last time">
                    {before.fixes.map((fix, index) => (
                        <Clipping wrap key={fixText(fix)} caption={caption("Last time", before.fixes.length, index)} line={lineOf(fix)} note={fixText(fix)} dim />
                    ))}
                    {before.more && <p className={styles.more}>More than three. The three that mattered most were here.</p>}
                    <p className={styles.verdict}>{before.verdict}</p>
                </article>

                <article className={cn(styles.read, styles.current)} aria-label="Now">
                    {after.fixes.map((fix, index) => (
                        <Clipping wrap key={fixText(fix)} caption={caption("Now", after.fixes.length, index)} line={lineOf(fix)} note={fixText(fix)} />
                    ))}
                    {after.more && <p className={styles.more}>More than three. The three that matter most are here.</p>}
                    <p className={styles.verdict}>{after.verdict}</p>
                </article>
            </div>

            {sum && <p className={styles.sum}><span className={styles.delta}>{sum}</span></p>}
        </section>
    );
}
