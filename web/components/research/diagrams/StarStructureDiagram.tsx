"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import { CadencePin } from "@/components/icons/Wordmark";
import { drawNote } from "@/components/report/connect-note";
import { cadenceEnabled } from "@/lib/launch/flags";
import { DiagramCaption, DiagramFigure, DiagramFrame } from "@/components/shared/diagrams/DiagramPrimitives";
import { EvidenceHeader, FrameworkStrip } from "@/components/shared/diagrams/EvidenceVisuals";
import styles from "./ResearchFigure.module.css";

const parts = {
    Situation: {
        phrase: "Customer Support Specialist",
        question: "Where did this happen?",
        note: "The job title puts us on the customer support team. You can go straight to the work in the next line.",
    },
    Task: {
        phrase: "Handled billing escalations",
        question: "Which problems were yours?",
        note: "Billing escalations tell a recruiter what you handled. “Customer inquiries” could mean almost anything.",
    },
    Action: {
        phrase: "wrote the troubleshooting guide",
        question: "What did you make?",
        note: "“Wrote” tells us how you contributed. The troubleshooting guide gives us something concrete to picture.",
    },
    Result: {
        phrase: "the team now uses for repeat issues",
        question: "Who still uses the guide?",
        note: "The next time the same billing issue comes up, your team reaches for something you wrote. That counts as a result.",
    },
};
type Part = keyof typeof parts;

function StarExample() {
    const [part, setPart] = useState<Part>("Result");
    const frame = useRef<HTMLDivElement>(null);
    const example = useId();
    const words = (key: Part) => key === part ? <mark>{parts[key].phrase}</mark> : parts[key].phrase;
    useLayoutEffect(() => {
        const root = frame.current!;
        const sheet = root.querySelector("[data-sheet]")!;
        const selected = sheet.querySelector("mark")!;
        const layout = () => drawNote(root, sheet, selected);
        layout();
        const observer = new ResizeObserver(layout);
        observer.observe(root);
        observer.observe(sheet);
        document.fonts.ready.then(() => { if (selected.isConnected) layout(); });
        return () => observer.disconnect();
    }, [part]);

    return (
        <figure className={`not-prose ${styles.figure} ${styles.star}`} aria-label="The four parts of STAR in one fictional resume example">
            <h3 className="riyp-type-figure-title">One line, four parts</h3>
            <div className={styles.choices} role="group" aria-label="Part of STAR">
                {(Object.keys(parts) as Part[]).map(key => (
                    <button type="button" key={key} aria-pressed={part === key} aria-controls={example}
                        className="riyp-type-navigation" onClick={() => setPart(key)}>{key}</button>
                ))}
            </div>
            <div className={styles.pair} ref={frame} id={example}>
                <div className={styles.sheet} data-sheet="">
                    <p className={`${styles.heading} riyp-type-label`}>Experience <span className="riyp-type-caption">Fictional example</span></p>
                    <p className={`${styles.role} riyp-type-control`}>{words("Situation")}</p>
                    <p className="riyp-type-article">{words("Task")} and {words("Action")} <span className={styles.result}>{words("Result")}.</span></p>
                </div>
                <svg className={styles.thread} data-connector="" aria-hidden="true" width="100%" height="100%">
                    <path /><circle r="3.2" />
                </svg>
                <div className={styles.note}>
                    <p className={`${styles.label} riyp-type-label`}>
                        <span className={styles.pin} data-pin="" aria-hidden="true"><CadencePin /></span>
                        Recruiter’s note
                    </p>
                    <div aria-live="polite" aria-atomic="true">
                        <span className="sr-only">{part}. “{parts[part].phrase}.” </span>
                        <h4 className="riyp-type-figure-title">{parts[part].question}</h4>
                        <p className="riyp-type-explanation">{parts[part].note}</p>
                    </div>
                </div>
            </div>
            <figcaption className={`${styles.caption} riyp-type-figure-caption`}>
                Fig. 1 · Our example of the STAR method.{" "}
                <span className={styles.instruction}>Select a part to see where it appears.</span>
                <span className={styles.print}>{part} · “{parts[part].phrase}”</span>
            </figcaption>
        </figure>
    );
}

export function StarStructureDiagram() {
    if (cadenceEnabled) return <StarExample />;
    return (
        <DiagramFigure className="max-w-[46rem]" label="STAR framework showing situation, task, action, and result">
            <DiagramFrame>
                <EvidenceHeader index="01" label="A clear example" title="Give the context briefly. Spend more time on what you did and what changed." note="STAR is useful when it keeps the story complete without letting the setup take over." />
                <FrameworkStrip connector="→" steps={[
                    { symbol: "S", label: "Situation", detail: "Give only the context the listener needs." },
                    { symbol: "T", label: "Task", detail: "Name the responsibility or constraint." },
                    { symbol: "A", label: "Action", detail: "Be specific about what you owned." },
                    { symbol: "R", label: "Result", detail: "Close with what changed and how you know.", focus: true },
                ]} />
            </DiagramFrame>
            <DiagramCaption kicker="Fig. 1 / STAR" title="Context makes the example understandable. Action and result show your contribution." />
        </DiagramFigure>
    );
}
