"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { cadenceScoreFrame, SCORE_MAX } from "./cadence-score-frame";
import styles from "./CadenceScore.module.css";

interface CadenceScoreProps {
    score: number;
    scope?: "Resume clarity" | "Profile clarity";
    band: string;
    variant?: "sample" | "report";
    animate?: boolean;
    className?: string;
    /** Optional score details link or disclosure, owned by the surrounding view. */
    children?: ReactNode;
}

/** Key by report identity. Pass animate={false} when reopening a report. */
export function CadenceScore({
    score, band, scope, variant = "report", animate = true, className = "", children,
}: CadenceScoreProps) {
    const row = useRef<HTMLSpanElement>(null);
    const played = useRef(false);
    // A null frame leaves the real score in the server-rendered and settled view.
    const [frame, setFrame] = useState<ReturnType<typeof cadenceScoreFrame> | null>(null);
    const sample = variant === "sample";

    useLayoutEffect(() => {
        const target = row.current;
        if (!target) return;
        if (played.current || !animate || score === 0 || document.hidden ||
            typeof window.matchMedia !== "function" || typeof requestAnimationFrame !== "function" ||
            (sample && typeof IntersectionObserver === "undefined")) {
            played.current = true;
            setFrame(null);
            return;
        }

        const staticView = window.matchMedia("(prefers-reduced-motion: reduce), print");
        if (staticView.matches) {
            played.current = true;
            setFrame(null);
            return;
        }

        let observer: IntersectionObserver | undefined;
        let request: number | undefined;
        let start: number | undefined;
        let stopped = false;

        function stop() {
            stopped = true;
            observer?.disconnect();
            if (request !== undefined) cancelAnimationFrame(request);
            staticView.removeEventListener("change", finish);
            document.removeEventListener("visibilitychange", finish);
            window.removeEventListener("beforeprint", print);
        }

        function finish() {
            stop();
            played.current = true;
            setFrame(null);
        }

        function print() {
            // A browser can snapshot the page before a batched React update commits.
            flushSync(finish);
        }

        function tick(time: number) {
            if (stopped) return;
            played.current = true;
            start ??= time;
            const next = cadenceScoreFrame(score, time - start);
            if (next.done) return finish();
            setFrame(next);
            request = requestAnimationFrame(tick);
        }

        staticView.addEventListener("change", finish);
        document.addEventListener("visibilitychange", finish);
        window.addEventListener("beforeprint", print);
        setFrame(cadenceScoreFrame(score, 0));

        if (sample) {
            observer = new IntersectionObserver(entries => {
                if (stopped || request !== undefined) return;
                if (!entries.some(entry => entry.isIntersecting && entry.intersectionRatio >= 0.4)) return;
                observer?.disconnect();
                request = requestAnimationFrame(tick);
            }, { threshold: 0.4 });
            observer.observe(target);
        } else {
            request = requestAnimationFrame(tick);
        }
        return stop;
    }, [animate, sample, score]);

    if (!Number.isInteger(score) || score < 0 || score > SCORE_MAX) return null;
    const center = sample ? 50 : 60;
    const radius = sample ? 46 : 54;
    const arc = frame?.arc ?? score;

    return (
        <span ref={row} data-score={variant} className={`${styles.score} ${styles[variant]} ${className}`}>
            <span className={styles.dial} role="img" aria-label={`Score ${score} out of ${SCORE_MAX}, ${band}`}>
                <svg viewBox={`0 0 ${2 * center} ${2 * center}`} aria-hidden="true">
                    <circle cx={center} cy={center} r={radius} />
                    <circle cx={center} cy={center} r={radius} pathLength={SCORE_MAX}
                        strokeDasharray={`${arc} ${SCORE_MAX}`} strokeOpacity={arc > 0 ? 1 : 0} />
                </svg>
                <span data-testid={!sample ? "worklist-score" : undefined} className={`riyp-type-number ${styles.number}`} aria-hidden="true">{frame?.number ?? score}</span>
            </span>
            <span className={styles.rating}>
                {scope && <span className={`riyp-type-caption ${styles.scope}`}>{scope}</span>}
                <span data-testid={!sample ? "score-band" : undefined} className={styles.band} aria-hidden="true" style={{ opacity: frame?.bandOpacity ?? 1 }}>{band}</span>
                {children}
            </span>
        </span>
    );
}
