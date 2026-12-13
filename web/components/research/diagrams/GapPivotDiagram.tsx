"use client";

import { useId } from "react";
import { cadenceEnabled } from "@/lib/launch/flags";
import { DiagramCaption, DiagramFigure, DiagramFrame } from "@/components/shared/diagrams/DiagramPrimitives";
import { EvidenceHeader } from "@/components/shared/diagrams/EvidenceVisuals";
import { Key, PenNote, useSeen } from "@/components/research/figures/FigureKit";
import styles from "./ResearchFigure.module.css";

// Ghayad (2013), Table A.5: interview-request rate by time out of work and industry experience.
const points = [
    { label: "Employed", period: "Employed", same: 14.67, different: 5.83 },
    { label: "Out 1–3 mo", period: "Out 1–3 months", same: 16.11, different: 8.33 },
    { label: "Out 4–6 mo", period: "Out 4–6 months", same: 12.22, different: 4.17 },
    { label: "Out 7–12 mo", period: "Out 7–12 months", same: 1.94, different: 0.56 },
];

const ticks = [0, 5, 10, 15, 20];
const position = (value: number) => `${100 * value / ticks[ticks.length - 1]}%`;

function GapComparison({ figureNumber }: { figureNumber: number }) {
    const title = useId();
    return (
        <figure className={styles.figure} aria-labelledby={title}>
            <h3 id={title} className={`${styles.gapTitle} riyp-type-figure-title`}>Interview requests by time out of work</h3>
            <p className={`${styles.intro} riyp-type-body`}>Share of applications that received an interview request.</p>
            <div aria-hidden="true" className={styles.plot}>
                <div className={`${styles.key} riyp-type-caption`}>
                    <span><i className={styles.dot} />Same industry</span>
                    <span><i className={`${styles.dot} ${styles.hollow}`} />Different industry</span>
                </div>
                <div className={styles.scale}>
                    <div className={`${styles.axis} riyp-type-caption`}>
                        {ticks.map(tick => <span key={tick} style={{ left: position(tick) }}>{tick}%</span>)}
                    </div>
                    {points.map(({ period, same, different }) => (
                        <div className={styles.row} key={period}>
                            <p className="riyp-type-control">{period}</p>
                            <div className={styles.track}>
                                {ticks.map(tick => <i key={tick} style={{ left: position(tick) }} />)}
                                <span className={styles.join} style={{ left: position(different), width: position(same - different) }} />
                                <span className={styles.dot} style={{ left: position(same) }}><b className="riyp-type-navigation">{same}%</b></span>
                                <span className={`${styles.dot} ${styles.hollow}`} style={{ left: position(different) }}><b className="riyp-type-navigation">{different}%</b></span>
                            </div>
                        </div>
                    ))}
                </div>
            </div>
            <div className={styles.gapTable}>
                <table className={`${styles.table} riyp-type-caption`}>
                    <caption className="sr-only">Interview requests by time out of work and industry experience</caption>
                    <thead><tr><th scope="col">Time out of work</th><th scope="col">Same industry</th><th scope="col">Different industry</th></tr></thead>
                    <tbody>{points.map(({ period, same, different }) => (
                        <tr key={period}><th scope="row">{period}</th><td>{same}%</td><td>{different}%</td></tr>
                    ))}</tbody>
                </table>
            </div>
            <figcaption className={`${styles.caption} riyp-type-figure-caption`}>
                Fig. {figureNumber} · <a href="https://static.wixstatic.com/ugd/576e9a_f6cf3b6661e44621ad26547112f66691.pdf#page=31">Ghayad, 2013</a>.
                {" "}This unpublished study sent about 3,360 fictional resumes to 600 U.S. job ads. Each industry group had 600 resumes in the employed row and 360 in each row below it. The difference at 7–12 months was statistically inconclusive.
            </figcaption>
        </figure>
    );
}

const W = 520;
const H = 300;
const pad = { top: 36, right: 28, bottom: 44, left: 44 };
const yMax = 18;
const x = (i: number) => pad.left + (i * (W - pad.left - pad.right)) / (points.length - 1);
const y = (v: number) => pad.top + (1 - v / yMax) * (H - pad.top - pad.bottom);
const path = (key: "same" | "different") => points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p[key]).toFixed(1)}`).join(" ");

export function GapPivotDiagram({ figureNumber = 1 }: { figureNumber?: number }) {
    const { ref, seen } = useSeen<HTMLDivElement>();
    if (cadenceEnabled) return <GapComparison figureNumber={figureNumber} />;
    const draw = { strokeDasharray: 1, strokeDashoffset: seen ? 0 : 1 };
    return (
        <DiagramFigure
            className="max-w-[54rem]"
            label={`Interview requests by time out of work. ${points.map(p => `${p.period}, ${p.same}% in the same industry and ${p.different}% in a different industry.`).join(" ")}`}
        >
            <DiagramFrame>
                <EvidenceHeader
                    index={String(figureNumber).padStart(2, "0")}
                    title="Interview requests were rare in both groups at 7–12 months out of work"
                    note="Share of fictitious resumes that got an interview request, by time out of work."
                />
                <div ref={ref} className="grid gap-6 px-5 py-6 md:grid-cols-[minmax(0,1fr)_minmax(0,14rem)] md:items-center md:px-7">
                    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full overflow-visible" role="presentation" aria-hidden="true">
                        {[0, 5, 10, 15].map((tick) => (
                            <g key={tick}>
                                <line x1={pad.left} x2={W - pad.right} y1={y(tick)} y2={y(tick)} stroke="hsl(var(--text-strong) / 0.08)" />
                                <text x={pad.left - 10} y={y(tick) + 4} textAnchor="end" className="fill-[hsl(var(--muted-foreground))] text-sm">{tick}%</text>
                            </g>
                        ))}
                        {points.map((p, i) => (
                            <text key={p.label} x={x(i)} y={H - 12} textAnchor="middle" className="fill-[hsl(var(--muted-foreground))] text-sm">{p.label}</text>
                        ))}
                        {/* The final interval in Table A.5. */}
                        <rect x={(x(2) + x(3)) / 2} y={pad.top - 8} width={x(3) - (x(2) + x(3)) / 2 + 22} height={H - pad.top - pad.bottom + 8} rx={6} fill="hsl(var(--highlight) / 0.22)" />
                        <text x={(x(2) + x(3)) / 2 + 8} y={pad.top + 8} className="fill-[hsl(var(--brass))] text-xs font-semibold">7–12 months</text>
                        <path d={path("different")} pathLength={1} fill="none" stroke="hsl(var(--text-strong) / 0.35)" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" style={draw} className="transition-[stroke-dashoffset] duration-slow ease-snap motion-reduce:transition-none" />
                        <path d={path("same")} pathLength={1} fill="none" stroke="hsl(var(--pen))" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" style={draw} className="transition-[stroke-dashoffset] duration-slow ease-snap motion-reduce:transition-none" />
                        {points.map((p, i) => (
                            <g key={`${p.label}-dots`}>
                                <circle cx={x(i)} cy={y(p.different)} r={4.5} fill="hsl(var(--card))" stroke="hsl(var(--text-strong) / 0.45)" strokeWidth={2} />
                                <circle cx={x(i)} cy={y(p.same)} r={5} fill="hsl(var(--pen))" stroke="hsl(var(--card))" strokeWidth={2} />
                            </g>
                        ))}
                        <text x={x(1)} y={y(points[1].same) - 14} textAnchor="middle" className="fill-[hsl(var(--foreground))] text-sm font-semibold">16%</text>
                        <text x={x(3) + 10} y={y(points[3].same) - 8} textAnchor="start" className="fill-[hsl(var(--foreground))] text-sm font-semibold">2%</text>
                    </svg>
                    <div className="grid gap-4">
                        <div className="grid gap-2">
                            <Key tone="pen">Experience in the same industry</Key>
                            <Key tone="quiet">Experience in a different industry</Key>
                        </div>
                        <PenNote>
                            At 7–12 months, the rates were {points[3].same}% and {points[3].different}%. The difference was statistically inconclusive.
                        </PenNote>
                    </div>
                </div>
                <p className="border-t border-line px-5 py-4 text-sm text-muted-foreground md:px-7">
                    About 3,360 resumes sent to 600 US job ads. Each point after &ldquo;Employed&rdquo; is 360 resumes, so small differences are rough.
                </p>
            </DiagramFrame>
            <DiagramCaption kicker={`Fig. ${figureNumber} / Ghayad`} title="Unpublished working paper, 2013. The longest gap studied here was 7–12 months." />
        </DiagramFigure>
    );
}
