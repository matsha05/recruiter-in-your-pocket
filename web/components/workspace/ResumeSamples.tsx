import { ArrowRight, CaretDown, CaretLeft, CaretRight } from "@phosphor-icons/react";
import Link from "next/link";
import { useState } from "react";
import { SAMPLE_PREVIEWS } from "@/lib/reports/sample-previews";
import { samplePath } from "@/lib/reports/sample-reports";
import styles from "./ResumeSamples.module.css";

// The labels and the two alternate lines come from the published samples' resume
// fixtures. This is a way into those reports. It never submits a sample as a new run.
const sources: Record<string, { role: string; source: string; line?: string; cue?: string }> = {
    "jordan-miller": {
        role: "Customer Success Manager",
        source: "Northwind Analytics",
        line: "Managed 32 B2B SaaS accounts with $2.4M in annual recurring revenue",
        cue: "$2.4M",
    },
    "daniel-okafor": { role: "Software Engineering Intern", source: "Meridian Health Supply" },
    "maria-delgado": { role: "Austin Housing Affordability Analysis", source: "Bootcamp capstone" },
    "laura-jensen": {
        role: "HR Generalist",
        source: "Northstar Plastics",
        line: "Ran new hire orientation every two weeks",
        cue: "every two weeks",
    },
    "wei-chen": { role: "Staff Software Engineer", source: "Brightline Payments" },
};

export function ResumeSamples() {
    const [index, setIndex] = useState(0);
    const count = SAMPLE_PREVIEWS.length;
    const sample = SAMPLE_PREVIEWS[index];
    const source = sources[sample.fixture];
    const line = source?.line ?? sample.line;
    const cue = source?.cue ?? sample.cue;
    const start = line.indexOf(cue);
    const move = (delta: number) => setIndex((current) => (current + count + delta) % count);

    return (
        <section className={styles.samples} aria-label="Sample resumes">
            <div className={styles.toolbar}>
                <label className={styles.picker} data-cadence-type="picker">
                    Pick a sample resume <CaretDown size={14} aria-hidden="true" />
                    <select className="riyp-type-input" value={index} onChange={(event) => setIndex(Number(event.target.value))}>
                        {SAMPLE_PREVIEWS.map((option, i) => (
                            <option value={i} key={option.fixture}>{option.person} · {option.situation}</option>
                        ))}
                    </select>
                </label>
                <button type="button" className={styles.page} aria-label="Previous sample resume" onClick={() => move(-1)}>
                    <CaretLeft size={16} aria-hidden="true" />
                </button>
                <button type="button" className={styles.page} aria-label="Next sample resume" onClick={() => move(1)}>
                    <CaretRight size={16} aria-hidden="true" />
                </button>
            </div>

            <article className={styles.document} aria-labelledby="workspace-sample-name">
                <div className={styles.byline} aria-live="polite" aria-atomic="true">
                    <h2 id="workspace-sample-name" className="riyp-type-name">{sample.name}</h2>
                    <span className="riyp-type-caption">{index + 1} of {count}</span>
                </div>
                <div className={styles.excerpt} key={sample.fixture}>
                    <p className={styles.role} data-cadence-type="entry-role">{source?.role ?? sample.context}</p>
                    <p className="riyp-type-figure-caption">{source?.source ?? sample.situation}</p>
                    <blockquote className={styles.line} data-cadence-type="entry-quote">
                        {start < 0 ? line : <>{line.slice(0, start)}<mark>{cue}</mark>{line.slice(start + cue.length)}</>}
                    </blockquote>
                </div>
                <footer className={styles.footer}>
                    <Link href={samplePath(sample)} prefetch={false} className="riyp-type-control" data-testid="workspace-sample-link">
                        See {sample.person}’s report <ArrowRight size={18} aria-hidden="true" />
                    </Link>
                </footer>
            </article>
        </section>
    );
}
