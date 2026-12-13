"use client";

import { useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import Link from "next/link";
import { ArrowCounterClockwise, ArrowRight, ArrowUpRight } from "@phosphor-icons/react/dist/ssr";
import { CadencePin } from "@/components/icons/Wordmark";
import { drawNote } from "@/components/report/connect-note";
import { Button } from "@/components/ui/button";
import { useReducedMotion } from "@/hooks/use-reduced-motion";
import { JORDAN_EXAMPLE } from "@/lib/marketing/jordan-example";
import { SAMPLE_REPORTS, samplePath } from "@/lib/reports/sample-reports";
import styles from "./ResumeOpening.module.css";

const jordan = SAMPLE_REPORTS.find(sample => sample.fixture === "jordan-miller")!;
const reportHref = samplePath(jordan);
const position = {
    title: "Customer Success Manager",
    employer: "Northwind Analytics",
    dates: "Mar 2021 – Present",
};

// Both lists stay in the same grid cell. The larger one reserves space even when hidden.
function activeLines(root: HTMLElement) {
    return root.querySelector<HTMLUListElement>('ul[aria-hidden="false"]')!;
}

function measure(lines: HTMLUListElement) {
    return {
        lines,
        amount: lines.querySelector("mark")!.getBoundingClientRect(),
        last: lines.lastElementChild!.getBoundingClientRect().top,
    };
}

function connect(root: HTMLElement) {
    drawNote(root, root.querySelector("article")!, activeLines(root).querySelector("mark")!);
}

function moveAmount(root: HTMLElement, previous: HTMLUListElement, edited: boolean) {
    const lines = activeLines(root);
    const mark = lines.querySelector("mark")!;
    if (!mark.animate) return;
    // Both layers keep their layout. Measure them in the same frame so a scroll
    // never becomes part of the amount's travel or the last bullet's movement.
    const before = measure(previous);
    const after = measure(lines);
    const dx = before.amount.left - after.amount.left;
    const dy = before.amount.top - after.amount.top;
    const tokens = getComputedStyle(root);
    const easing = tokens.getPropertyValue("--riyp-motion-ease").trim();
    const duration = (name: string) => parseFloat(tokens.getPropertyValue(`--riyp-motion-${name}`));
    const row = duration("edit-row");
    const move = duration("edit-home");
    const trace = duration("trace");
    if (!(row > 0 && move > 85 && trace > 0 && easing)) return;

    // Clear the words in its path, then reveal the combined sentence around the same amount.
    for (const li of before.lines.querySelectorAll("li:not(:last-child)")) {
        li.animate([{ visibility: "visible", opacity: 1 }, { visibility: "visible", opacity: 0 }], { duration: 100, easing });
    }
    for (const li of lines.querySelectorAll("li:not(:last-child)")) {
        li.animate([{ color: "transparent" }, { color: tokens.getPropertyValue("--riyp-ink").trim() }],
            { duration: 220, delay: 330, fill: "backwards", easing });
    }
    lines.lastElementChild!.animate([{ transform: `translateY(${before.last - after.last}px)` }, { transform: "none" }],
        { duration: row, delay: edited ? 95 : 10, fill: "backwards", easing });
    mark.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: "none" }],
        { duration: move - 85, delay: 85, fill: "backwards", easing }).onfinish = () => connect(root);
    root.querySelector("[data-connector] path")!.animate(
        [{ strokeDasharray: 1, strokeDashoffset: 1 }, { strokeDasharray: 1, strokeDashoffset: 0 }],
        { duration: trace, delay: 160, fill: "backwards", easing });
    root.querySelector("[data-connector] circle")!.animate([{ opacity: 0 }, { opacity: 1 }],
        { duration: 200, delay: 140, fill: "backwards" });
    root.querySelector("[aria-live]")!.animate([{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }],
        { duration: row, easing });
}

export function ResumeOpening() {
    const opening = useRef<HTMLDivElement>(null);
    const previous = useRef<HTMLUListElement | null>(null);
    const lastChange = useRef(-Infinity);
    const reduced = useReducedMotion();
    // Before hydration the original and the real report link work without a script.
    const [edited, setEdited] = useState<boolean | null>(null);

    useLayoutEffect(() => {
        const restore = () => setEdited(window.history.state?.riypOpeningEdited === true);
        restore();
        window.addEventListener("popstate", restore);
        const root = opening.current!;
        const syncConnector = () => connect(root);
        const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(syncConnector);
        observer?.observe(root);
        observer?.observe(root.querySelector("article")!);
        window.addEventListener("resize", syncConnector);
        document.fonts?.addEventListener("loadingdone", syncConnector);
        return () => {
            observer?.disconnect();
            window.removeEventListener("resize", syncConnector);
            window.removeEventListener("popstate", restore);
            document.fonts?.removeEventListener("loadingdone", syncConnector);
            root.getAnimations?.({ subtree: true }).forEach(animation => animation.cancel());
        };
    }, []);

    useLayoutEffect(() => {
        const root = opening.current!;
        const before = previous.current;
        previous.current = null;
        if (reduced) root.getAnimations?.({ subtree: true }).forEach(animation => animation.cancel());
        connect(root);
        if (!before) return;
        root.querySelector<HTMLElement>(edited ? "#see" : "#edit")?.focus({ preventScroll: true });
        // A WebKit tap can precede React's media-query update. Respect both
        // sources for the page movement and the edit itself.
        const animate = !reduced && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        // Undo restores two bullets. The first one sits above the dollar amount.
        const first = activeLines(root).firstElementChild!.getBoundingClientRect().top;
        const top = Math.max(0, document.querySelector("header")?.getBoundingClientRect().bottom ?? 0);
        if (first < top) {
            window.scrollBy({ top: first - top - 16, behavior: animate ? "smooth" : "instant" });
        }
        if (animate) moveAmount(root, before, !!edited);
    }, [edited, reduced]);

    function toggle() {
        const root = opening.current!;
        lastChange.current = performance.now();
        root.getAnimations?.({ subtree: true }).forEach(animation => animation.cancel());
        previous.current = activeLines(root);
        setEdited(!edited);
        try {
            // Keep Next's navigation data and the other examples in this history entry.
            window.history.replaceState({ ...window.history.state, riypOpeningEdited: !edited }, "");
        } catch {
            // Browsers can restrict history writes. The edit still works in this view.
        }
    }

    function guardRepeat(event: MouseEvent<HTMLDivElement>) {
        // A rapid second tap can land on the report link that swapped places with the button.
        // Undo and keyboard activation remain available immediately.
        if (!event.detail || performance.now() - lastChange.current >= 320) return;
        if (!(event.target instanceof Element) || !event.target.closest("a")) return;
        event.preventDefault();
        event.stopPropagation();
        event.currentTarget.querySelector<HTMLElement>(edited ? "#see" : "#edit")?.focus({ preventScroll: true });
    }

    return (
        <div ref={opening} id="review" data-ink="" data-edited={!!edited} tabIndex={-1} className={styles.opening}>
            <article className={styles.sheet} aria-label="Fictional resume excerpt">
                <div className={styles.candidate}>
                    <h2 className="riyp-type-name">{jordan.person} Miller</h2>
                    <span className="riyp-type-caption">Sample resume</span>
                </div>
                <p className={styles.category} data-cadence-type="overline">Experience</p>
                <div className={styles.job}>
                    <span data-cadence-type="resume-role">{position.title}</span>
                    <span className="riyp-type-caption">{position.dates}</span>
                </div>
                <p className={`${styles.employer} riyp-type-caption`}>{position.employer}</p>
                <div className={styles.layers}>
                    <ul className="riyp-type-excerpt" aria-hidden={!!edited}>
                        <li>Responsible for managing customer relationships and renewals</li>
                        <li>Managed 32&nbsp;B2B SaaS accounts with <mark data-cadence-type="resume-mark">$2.4M</mark> in annual recurring revenue</li>
                        <li>{JORDAN_EXAMPLE.line}</li>
                    </ul>
                    <ul className="riyp-type-excerpt" aria-hidden={!edited}>
                        <li id="jordan-edited-line">Managed 32&nbsp;B2B SaaS accounts worth <mark data-cadence-type="resume-mark">$2.4M</mark> in annual recurring revenue and handled customer renewals</li>
                        <li>{JORDAN_EXAMPLE.line}</li>
                    </ul>
                </div>
            </article>

            <svg data-connector="" className={styles.connector} width="100%" height="100%" aria-hidden="true">
                <path pathLength="1" />
                <circle r="3.2" />
            </svg>
            <div className={styles.insight}>
                <div className={`${styles.note} riyp-type-label`}>
                    <span data-pin="" className={styles.pin} aria-hidden="true"><CadencePin /></span>
                    Recruiter’s note
                </div>
                <div className={styles.layers} aria-live="polite" aria-atomic="true">
                    <div aria-hidden={!!edited}>
                        <h2 className="riyp-type-observation">You’ve already written your opening line.</h2>
                        <p className="riyp-type-explanation">It’s the second one. How many accounts did you manage? How much were they worth? You’ve answered both.</p>
                    </div>
                    <div aria-hidden={!edited}>
                        <h2 className="riyp-type-observation">One line does the work of two.</h2>
                        <p className="riyp-type-explanation">Now I know the size of your portfolio and that you handled renewals. What did those reviews turn up?</p>
                    </div>
                </div>
                <div className={styles.actions} onClickCapture={guardRepeat} onKeyDown={event => {
                    if (event.repeat && (event.key === "Enter" || event.key === " ")) event.preventDefault();
                }}>
                    {edited === false && (
                        <Button type="button" id="edit" size="lg" className={`${styles.primary} riyp-type-action`} aria-controls="review" onClick={toggle}>
                            See the edit <ArrowRight aria-hidden="true" />
                        </Button>
                    )}
                    <Button key={edited === false ? "secondary" : "primary"} asChild size={edited === false ? "sm" : "lg"} variant={edited === false ? "quiet" : "primary"}
                        className={edited === false ? styles.quiet : `${styles.primary} riyp-type-action`}>
                        <Link id={edited ? "see" : "read"} href={reportHref} data-analytics-cta="hero_sample"
                            aria-describedby={edited ? "jordan-edited-line" : undefined}>
                            {edited ? "Open Jordan’s report" : "Read sample report"} <ArrowUpRight aria-hidden="true" />
                        </Link>
                    </Button>
                    {edited && (
                        <Button type="button" id="undo" variant="quiet" className={styles.quiet} aria-controls="review" onClick={toggle}>
                            <ArrowCounterClockwise aria-hidden="true" /> Show original
                        </Button>
                    )}
                </div>
            </div>
        </div>
    );
}
