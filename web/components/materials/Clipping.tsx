"use client";

import { useId, type ReactNode } from "react";
import { useSeen } from "@/hooks/use-seen";
import { cn } from "@/lib/utils";
import { Paper } from "./Paper";
import { MarkerStroke, PenArrow, PenNote } from "./Pen";
import styles from "./Clipping.module.css";

/**
 * A clipping (Nov 4, 2026): one line cut out of a resume, on its own strip of paper, with the lines around it
 * fading off the edge. The marker takes the line and the recruiter's note sits in the margin beside it with the
 * pen's arrow. The two marks are made when the clipping comes into view; under reduced motion they are simply
 * there. The line is always a real line from a real (or labelled fictional) resume.
 */
export function Clipping({
    line,
    highlightSuffix,
    wrap = false,
    note,
    above,
    below,
    caption,
    dim = false,
    className,
}: {
    line: string;
    /** When showing an edit, mark only the new fact. */
    highlightSuffix?: string;
    /** Mark every row when a quote runs across lines, even on desktop. */
    wrap?: boolean;
    note?: ReactNode;
    above?: string;
    below?: string;
    caption?: string;
    dim?: boolean;
    className?: string;
}) {
    // A long comparison can be taller than the available reading area.
    const { ref, seen } = useSeen<HTMLElement>(wrap ? 0 : 0.6);
    const start = highlightSuffix && line.endsWith(highlightSuffix) ? line.length - highlightSuffix.length : 0;
    const filterId = `marker-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;

    return (
        <figure ref={ref} className={cn(styles.figure, seen && styles.marked, dim && styles.dim, className)} aria-label={caption ?? `A line from the resume: ${line}`} data-marked={seen || undefined}>
            {caption && <figcaption className={cn(styles.caption, "riyp-type-label")}>{caption}</figcaption>}
            <Paper kind="strip" className={styles.strip} aria-hidden="true">
                {above && <p className={cn(styles.ghost, styles.ghostTop)}>{above}</p>}
                <p className={styles.row}>
                    {line.slice(0, start)}
                    <span className={cn(styles.line, (wrap || start > 0) && styles.wrapped)}>
                        <MarkerStroke drawn={seen} dim={dim} filterId={filterId} />
                        {line.slice(start)}
                    </span>
                </p>
                {below && <p className={cn(styles.ghost, styles.ghostBottom)}>{below}</p>}
            </Paper>
            <p className="sr-only">The line: {line}</p>
            {note && (
                <div className={styles.note}>
                    <PenArrow drawn={seen} delay={980} className={styles.arrow} />
                    <PenNote>{note}</PenNote>
                </div>
            )}
        </figure>
    );
}
