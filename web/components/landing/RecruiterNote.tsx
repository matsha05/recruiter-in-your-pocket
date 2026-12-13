"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Minus, Plus } from "@phosphor-icons/react/dist/ssr";
import styles from "./LandingCadence.module.css";

export function RecruiterNote() {
    const [short, setShort] = useState(false);
    const Icon = short ? Plus : Minus;
    return (
        <section id="about" tabIndex={-1} aria-labelledby="founder-note" className={styles.mist}>
            <div className={`${styles.author} ${styles.rail}`}>
                <p className={`${styles.by} riyp-type-label`}>From the recruiter who built this</p>
                <h2 id="founder-note" data-cadence-type="subhead">Three words I’d keep.</h2>
                <figure>
                    <blockquote id="laura-line" data-cadence-type="passage">
                        Ran new hire orientation{" "}
                        <mark data-cadence-type="passage-mark" aria-hidden={short}>every two weeks</mark>
                    </blockquote>
                    <figcaption>
                        <span className="riyp-type-caption">Laura’s sample resume</span>
                        <button type="button" aria-controls="laura-line laura-note" className={`${styles.link} riyp-type-navigation`}
                            onClick={() => setShort(!short)}>
                            <Icon aria-hidden="true" /> {short ? "Put them back" : "Read it without them"}
                        </button>
                    </figcaption>
                </figure>
                <div className={`${styles.letter} riyp-type-body`}>
                    <p id="laura-note" aria-live="polite" aria-atomic="true">
                        {short
                            ? "Did Laura do this once, or was it a regular part of her job? Without those three words, I can’t tell."
                            : "The last three words tell me this was a regular part of Laura’s job. It’s the first word I’d ask about."}
                    </p>
                    <p>“When you say ‘ran,’ did you organize the day, lead the session, or both? About how many new hires were in each group?”</p>
                    <p>I’ve hired thousands of people over 15 years. I built this so you could see what I’d notice if you handed me your resume.</p>
                    <Link className={`${styles.link} riyp-type-action`} href="/methodology">
                        How AI uses my review criteria <ArrowRight aria-hidden="true" />
                    </Link>
                </div>
            </div>
        </section>
    );
}
