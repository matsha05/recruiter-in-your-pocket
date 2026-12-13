"use client";

import { useId, useState } from "react";
import { CaretDown } from "@phosphor-icons/react";
import { cadenceEnabled } from "@/lib/launch/flags";
import { DiagramCaption, DiagramFigure, DiagramFrame } from "@/components/shared/diagrams/DiagramPrimitives";
import { EvidenceHeader } from "@/components/shared/diagrams/EvidenceVisuals";
import { Figure, Key, Mark, PenNote, UnitGrid, useSeen } from "@/components/research/figures/FigureKit";
import styles from "./ResearchFigure.module.css";

// Brown, Setren & Topa (NY Fed Staff Report 568), Table 3: percent of each stage's pool referred by an employee.
// 62,127 applications to 315 postings, 2006–2010, at one US financial services firm with 2,000–5,000 employees.
const shares = [
    { stage: "Applied", referred: 6.1, label: "Applications", boards: 60 },
    { stage: "Interviewed", referred: 21 },
    { stage: "Got an offer", referred: 27 },
    { stage: "Hired", referred: 29.1, label: "Hires", boards: 24 },
] as const;
const stages = shares.map(({ stage, referred }) => ({ stage, referred: Math.round(referred) }));
const endpoints = [shares[0], shares[3]];

function HiringShares({ figureNumber }: { figureNumber: number }) {
    const [source, setSource] = useState<"referred" | "boards">("referred");
    const [open, setOpen] = useState(false);
    const tableId = useId();
    const chartId = useId();
    const referrals = source === "referred";
    const [applications, hires] = endpoints.map(item => Math.round(item[source]));
    const key = referrals ? "Employee referral" : "Job board";
    return (
        <figure className={styles.figure} aria-label={referrals
            ? `Among applications, ${applications} in 100 were referred by an employee. Among hires, ${hires} in 100 were.`
            : `Job boards accounted for ${applications}% of applications and ${hires}% of hires.`}>
            <h3 className="riyp-type-figure-title">Share at each hiring stage</h3>
            <div className={styles.choices} role="group" aria-label="Hiring source">
                {(["referred", "boards"] as const).map(choice => (
                    <button type="button" className="riyp-type-navigation" key={choice} aria-controls={chartId}
                        aria-pressed={choice === source} onClick={() => setSource(choice)}>
                        {choice === "referred" ? "Referrals" : "Job boards"}
                    </button>
                ))}
            </div>
            <div className={styles.shares} id={chartId}>
                <div>
                    <dl className={styles.grids}>
                        {endpoints.map(item => {
                            const count = Math.round(item[source]);
                            return (
                                <div key={item.stage}>
                                    <dt className="riyp-type-control">{item.label}</dt>
                                    <dd className={`${styles.value} riyp-type-verdict`}>{count}%</dd>
                                    <dd className={styles.squares} aria-hidden="true">
                                        {Array.from({ length: 100 }, (_, i) => <span key={i} data-source={i < count ? "" : undefined} />)}
                                    </dd>
                                </div>
                            );
                        })}
                    </dl>
                    <div aria-hidden="true" className={`${styles.key} riyp-type-caption`}>
                        <span><i className={styles.swatch} data-source="" />{key}</span>
                        <span><i className={styles.swatch} />Other sources</span>
                    </div>
                </div>
                <p className="riyp-type-quote" role="status" aria-atomic="true">
                    {referrals
                        ? <>Of everyone this firm hired, <mark>{hires}% had a referral</mark>. To find out how often a referral led to a hire, we’d have to start with everyone referred.</>
                        : <>Job boards accounted for {applications}% of applications and <mark>{hires}% of hires</mark> at this firm.</>}
                </p>
            </div>
            <figcaption className={`${styles.caption} riyp-type-figure-caption`}>
                Fig. {figureNumber} · <a href="https://www.newyorkfed.org/medialibrary/media/research/staff_reports/sr568.pdf#page=47">Brown, Setren &amp; Topa, Table 3</a>.
                {" "}62,127 applications to one U.S. financial services firm, 2006–2010. The shares above are rounded.
                <span className={styles.gridHint}> Each square represents one percentage point within its group.</span>
                {referrals && (
                    <>
                        <button type="button" className={`${styles.expand} riyp-type-action`} aria-expanded={open}
                            aria-controls={tableId} onClick={() => setOpen(!open)}>
                            See all four stages <CaretDown aria-hidden="true" size={16} />
                        </button>
                        <table id={tableId} data-expanded={open} aria-label="Employee referral share at each stage" className={`${styles.table} riyp-type-caption`}>
                            <thead><tr><th scope="col">Stage</th><th scope="col">Employee referral share</th></tr></thead>
                            <tbody>{shares.map(item => (
                                <tr key={item.stage}><th scope="row">{item.stage}</th><td>{item.referred}%</td></tr>
                            ))}</tbody>
                        </table>
                    </>
                )}
            </figcaption>
        </figure>
    );
}

export function ReferralHiringShareDiagram({ figureNumber = 1 }: { figureNumber?: number }) {
    const { ref, seen } = useSeen<HTMLDivElement>();
    if (cadenceEnabled) return <HiringShares figureNumber={figureNumber} />;
    return (
        <DiagramFigure
            className="max-w-[54rem]"
            label="Two stacks of 100 resumes. Among applications, 6 in 100 were referred by an employee. Among hires, 29 in 100 were. In between: 21 in 100 interviewees and 27 in 100 offers."
        >
            <DiagramFrame>
                <EvidenceHeader
                    index={String(figureNumber).padStart(2, "0")}
                    title="Six in the pile. Twenty-nine at the finish."
                    note="Every 100 applications, and every 100 hires, at one US financial services company. Green sheets were referred by an employee."
                />
                <div ref={ref} className="grid gap-px bg-line sm:grid-cols-2">
                    <section className="bg-card px-5 py-6 md:px-7" aria-label="Every 100 applications">
                        <div className="mb-4 flex items-baseline justify-between gap-3">
                            <p className="text-sm font-semibold text-foreground">Every 100 applications</p>
                            <Figure value="6" unit="referred" />
                        </div>
                        <UnitGrid count={100} columns={10} shape="sheet" seen={seen} toneAt={(i) => (i < 6 ? "pen" : "quiet")} />
                    </section>
                    <section className="bg-card px-5 py-6 md:px-7" aria-label="Every 100 hires">
                        <div className="mb-4 flex items-baseline justify-between gap-3">
                            <p className="text-sm font-semibold text-foreground">Every 100 who were hired</p>
                            <Figure value="29" unit="referred" />
                        </div>
                        <UnitGrid count={100} columns={10} shape="sheet" seen={seen} toneAt={(i) => (i < 29 ? "pen" : "quiet")} />
                    </section>
                </div>
                <div className="grid gap-5 border-t border-line px-5 py-5 md:grid-cols-[minmax(0,1fr)_minmax(0,16rem)] md:items-center md:px-7">
                    <ol className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm text-muted-foreground" aria-label="Referred share at each stage">
                        {stages.map((item, index) => (
                            <li key={item.stage} className="inline-flex items-baseline gap-1.5">
                                <span>{item.stage}</span>
                                <span className="font-semibold text-foreground">{index === stages.length - 1 ? <Mark seen={seen}>{item.referred}%</Mark> : `${item.referred}%`}</span>
                                {index < stages.length - 1 ? <span aria-hidden="true" className="px-1 text-[hsl(var(--pen))]">→</span> : null}
                            </li>
                        ))}
                    </ol>
                    <PenNote>Every round of review tilted further toward the people someone vouched for.</PenNote>
                </div>
                <div className="flex flex-wrap gap-x-6 gap-y-2 border-t border-line px-5 py-3 md:px-7">
                    <Key tone="pen" shape="sheet">Referred by an employee</Key>
                    <Key tone="faint" shape="sheet">Any other route</Key>
                </div>
            </DiagramFrame>
            <DiagramCaption kicker={`Fig. ${figureNumber} / Brown, Setren & Topa`} title="62,127 applications to one US financial services company, 2006–2010." />
        </DiagramFigure>
    );
}
