"use client";

import Link from "next/link";
import { useLayoutEffect, useState, type KeyboardEvent } from "react";
import { ArrowRight, ArrowUpRight } from "@phosphor-icons/react/dist/ssr";
import { Button } from "@/components/ui/button";
import { CadenceScore } from "@/components/report/CadenceScore";
import { SAMPLE_PREVIEWS } from "@/lib/reports/sample-previews";
import { samplePath } from "@/lib/reports/sample-reports";
import styles from "./LandingCadence.module.css";

const samples = SAMPLE_PREVIEWS;
const first = samples[0];

// A visitor can reach a section while the opening still uses fallback fonts
// and the inline privacy choices have yet to mount.
function keepLandingPosition() {
    const slot = document.getElementById("landing-privacy");
    const opening = slot?.previousElementSibling;
    if (!slot || !opening || typeof ResizeObserver === "undefined") return;

    const sections = Array.from(document.querySelectorAll("#how-it-works, #about"));
    const offsets = () => sections.map(section => section.getBoundingClientRect().top + window.scrollY);
    let before = offsets();
    function adjust() {
        const after = offsets();
        // Apply the layout delta only near the previous edge, preserving any
        // reader offset. A browser already anchored at the new edge needs no help.
        const index = before.findIndex((top, i) =>
            Math.abs(window.scrollY - top) < Math.abs(after[i] - top) / 2);
        if (index >= 0) window.scrollBy({ top: after[index] - before[index], behavior: "instant" });
        before = after;
    }

    const observer = new ResizeObserver(entries => {
        if (slot.childElementCount || entries.some(entry => entry.target === opening)) adjust();
        if (slot.childElementCount) observer.unobserve(slot);
    });
    observer.observe(slot);
    if (document.fonts.status === "loading") {
        observer.observe(opening);
        void document.fonts.ready.then(() => {
            if (opening.isConnected) adjust();
            observer.unobserve(opening);
        });
    }
    return () => observer.disconnect();
}

export function SamplePreview() {
    const [sample, setSample] = useState(first);
    const [seen, setSeen] = useState<string[]>([]);

    useLayoutEffect(keepLandingPosition, []);
    useLayoutEffect(() => {
        function restore() {
            const previous = window.history.state?.riypPreview;
            const selected = samples.find(item => item.fixture === previous?.fixture);
            if (!selected) return;
            setSample(selected);
            setSeen(samples.filter(item => previous.seen?.includes(item.fixture)).map(item => item.fixture));
        }
        restore();
        window.addEventListener("popstate", restore);
        return () => window.removeEventListener("popstate", restore);
    }, []);

    function remember(fixture: string, visited: string[]) {
        // This history entry holds public sample names only. Preserve Next's route and the opening edit.
        try {
            window.history.replaceState({ ...window.history.state, riypPreview: { fixture, seen: visited } }, "");
        } catch { /* Navigation works even if the browser disallows history changes. */ }
    }

    function select(index: number) {
        const next = samples[index];
        if (next === sample) return;
        const visited = seen.includes(sample.fixture) ? seen : [...seen, sample.fixture];
        setSeen(visited);
        setSample(next);
        remember(next.fixture, visited);
    }

    function move(event: KeyboardEvent<HTMLButtonElement>, index: number) {
        const count = samples.length;
        const next = { ArrowRight: (index + 1) % count, ArrowLeft: (index + count - 1) % count,
            Home: 0, End: count - 1 }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        select(next);
        const tab = document.getElementById("tab-" + samples[next].fixture);
        tab?.focus({ preventScroll: true });
        tab?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }

    const [before, after] = sample.line.split(sample.cue);
    const returning = () => remember(sample.fixture, [...seen, sample.fixture]);
    return (
        <section className={`${styles.area} ${styles.rail}`} id="how-it-works" tabIndex={-1} aria-labelledby="example-title">
            <div className={styles.browse}>
                <h2 id="example-title" className={styles.heading} data-cadence-type="section-title">Inside the report</h2>
                <div role="tablist" aria-label="Sample resumes" className={styles.tabs}>
                    {samples.map((item, index) => (
                        <button key={item.fixture} type="button" role="tab" id={`tab-${item.fixture}`}
                            className={sample === item ? "riyp-type-label" : "riyp-type-navigation"}
                            tabIndex={sample === item ? 0 : -1} aria-selected={sample === item}
                            aria-controls="report-preview" onClick={() => select(index)}
                            onKeyDown={(event) => move(event, index)}>
                            {item.tab}
                        </button>
                    ))}
                </div>
            </div>
            <div id="report-preview" role="tabpanel" aria-labelledby={`tab-${sample.fixture}`} tabIndex={0}
                data-report={sample.fixture} className={styles.preview}>
                <div className={styles.decision}>
                    <p className={`${styles.person} riyp-type-label`}>{sample.name}<span aria-hidden="true">·</span>Sample preview</p>
                    <h3 className="riyp-type-verdict">{sample.verdict}</h3>
                    <p className="riyp-type-explanation">{sample.reason}</p>
                    <CadenceScore key={sample.fixture} variant="sample" className={styles.meter}
                        score={sample.score} band={sample.band} animate={!seen.includes(sample.fixture)}>
                        <Link href="/methodology#band-title" onClick={returning} className={`${styles.link} riyp-type-navigation`}>
                            How scoring works <ArrowUpRight aria-hidden="true" />
                        </Link>
                    </CadenceScore>
                </div>
                <div className={styles.question}>
                    <p className={`${styles.original} riyp-type-label`}>
                        From {sample.person}’s resume <span className="riyp-type-caption">{sample.context}</span>
                    </p>
                    <blockquote className="riyp-type-quote">{before}<mark data-cadence-type="quote-mark">{sample.cue}</mark>{after}</blockquote>
                    <h4 data-cadence-type="prompt">{sample.question}</h4>
                    <p className="riyp-type-explanation" data-sample-advice="">{sample.why}</p>
                    <Button asChild size="lg" className="riyp-type-action">
                        <Link href={samplePath(sample)} data-analytics-cta="example_sample" onClick={returning}>
                            Open {sample.person}’s report <ArrowRight aria-hidden="true" />
                        </Link>
                    </Button>
                </div>
            </div>
        </section>
    );
}
