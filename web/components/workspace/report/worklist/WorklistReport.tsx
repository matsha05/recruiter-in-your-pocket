"use client";

import { useOptionalAuthUser } from "@/components/providers/AuthProvider";
import { buildPdfExportRequest } from "@/lib/reports/pdf-export";
import { cadenceEnabled } from "@/lib/launch/flags";
import { useNewPurchases } from "@/components/providers/NewPurchases";
import { evidenceParagraph, firstNote } from "@/lib/reports/worklist-cue";
import { CadenceRead } from "./CadenceRead";
import { splitVerdict } from "@/lib/reports/report-opening";
import { useCallback, useMemo, useState } from "react";
import { CaretDown } from "@phosphor-icons/react";
import type { WorklistReport as Report } from "@/lib/llm/worklist-schema";
import { isWorklistReport } from "@/lib/llm/worklist-schema";
import type { StoredLineAnswersByFix } from "@/lib/reports/line-answers";
import { worklistBandIndex, worklistBandsFor } from "@/lib/reports/score-band";
import { reportDocumentKind } from "@/lib/reports/report-document";
import { blankAnswersFromStored, savedExampleLine, cardsHeading, fitHeading, fitListRoles, hasRoleSection, PART_STATUS_LABEL, PARTS_LABEL, reportWording, requiredAnswerIndexes, UPGRADES_HEADING, upgradesLead, workCards, worklistReadFor } from "@/lib/reports/worklist-presentation";
import { cn } from "@/lib/utils";
import { ReportEnding } from "../ReportEnding";
import { ResearchReceipts } from "../ResearchReceipts";
import type { ReportData } from "../ReportTypes";
import { ScoreBand } from "../markup/ScoreBand";
import shared from "../markup/MarkedReport.module.css";
import { FinishedLines, type FinishedLine } from "./FinishedLines";
import { FirstPass } from "./FirstPass";
import { WorklistCard, type CardState } from "./WorklistCard";
import { WorklistComparison } from "./WorklistComparison";
import { AcrossShapesComparison } from "./AcrossShapesComparison";
import { isLinkedInReport } from "@/lib/reports/report-document";
import styles from "./Worklist.module.css";

export interface WorklistReportProps {
  report: Report & Pick<ReportData, "id">;
  className?: string;
  isSample?: boolean;
  sampleStartLabel?: string;
  animateScore?: boolean;
  freeUsesRemaining?: number;
  hasPaidAccess?: boolean;
  comparisonBaseline?: ReportData | null;
  onStartRevision?: () => void;
  onStartReport?: () => void;
  /** Keeps the resume and opens the posting field, for the first pass's "Read it against a posting". */
  onReadAgainstPosting?: () => void;
  onUpgrade?: () => void;
  resumeText?: string;
  storedLineAnswers?: StoredLineAnswersByFix | null;
  isSignedIn?: boolean;
  onSaveReport?: () => void;
  isSavingReport?: boolean;
}

/**
 * The worklist report (Matt, Nov 5, 2026): the score and its rung, the verdict, the recruiter's write-up, then
 * one card per line that needs work, in the order a recruiter hits them, each with the line as written, what a
 * recruiter can't tell, the example with blanks the person fills, and the question. Then fit, the research
 * behind the read, how the score works, and the ending. One component serves the sample, a fresh, recovered or
 * saved report; the PDF prints the same order.
 */
export function WorklistReport({
  report,
  className,
  isSample = false,
  sampleStartLabel,
  animateScore = false,
  freeUsesRemaining = 1,
  hasPaidAccess = false,
  comparisonBaseline = null,
  onStartRevision,
  onStartReport,
  onReadAgainstPosting,
  onUpgrade,
  resumeText,
  storedLineAnswers = null,
  isSignedIn = false,
  onSaveReport,
  isSavingReport = false,
}: WorklistReportProps) {
  // A LinkedIn profile review is this report with the profile's words and bands, and no posting or research strip.
  const document = reportDocumentKind(report);
  const isProfile = document === "linkedin";
  const wording = reportWording(document);
  const band = worklistBandsFor(document)[Math.max(0, worklistBandIndex(report.score))];
  const heading = cardsHeading(report);
  const featured = useMemo(() => cadenceEnabled ? firstNote(report) : null, [report]);
  const work = workCards(report);
  // Upgrades are their own group after the list (Nov 7, 2026); each card keeps its place in report.cards for its answers.
  const indexed = report.cards.map((card, index) => ({ card, index }));
  const mainCards = indexed.filter(({ card }) => card.kind !== "upgrade");
  const upgrades = indexed.filter(({ card }) => card.kind === "upgrade");
  const ready = work.length === 0;
  const isExhausted = !isSample && freeUsesRemaining <= 0 && !hasPaidAccess;

  // One state per card, so the ending knows when every line with blanks is filled.
  const [states, setStates] = useState<Record<number, CardState>>({});
  const onStateChange = useCallback((index: number, state: CardState) => {
    setStates((current) => (current[index] === state ? current : { ...current, [index]: state }));
  }, []);
  // Each filled line with its answers, for the finished-lines sheet after the cards.
  const [finished, setFinished] = useState<Record<number, FinishedLine>>(() => {
    // A return link from My reports must have a real target on first paint.
    const saved: Record<number, FinishedLine> = {};
    report.cards.forEach((card, index) => {
      const entry = storedLineAnswers?.[String(index)];
      if (!entry) return;
      const line = savedExampleLine(card.example, entry);
      const restored = line && blankAnswersFromStored(card.example, entry);
      if (line && restored) saved[index] = { line, answers: restored.answers };
    });
    return saved;
  });
  const onLineChange = useCallback((index: number, line: FinishedLine | null) => {
    setFinished((current) => {
      if (!line) {
        if (!(index in current)) return current;
        const next = { ...current };
        delete next[index];
        return next;
      }
      return current[index]?.line === line.line ? current : { ...current, [index]: line };
    });
  }, []);
  const fillable = requiredAnswerIndexes(report.cards);
  const filled = fillable.filter((index) => states[index] === "filled");
  const allAddressed = fillable.length > 0 && filled.length === fillable.length;

  // A re-check compares like with like: a profile with a profile, a resume with a resume.
  const previous = comparisonBaseline && isWorklistReport(comparisonBaseline) && reportDocumentKind(comparisonBaseline) === reportDocumentKind(report) ? comparisonBaseline : null;

  // A revision of a report saved before the worklist: the two aren't the same kind of report, and the comparison says so.
  const olderBaseline = comparisonBaseline && !isWorklistReport(comparisonBaseline) && reportDocumentKind(report) === "resume" && !isLinkedInReport(comparisonBaseline) ? comparisonBaseline : null;

  const verdict = splitVerdict(report.verdict);
  // A spent pass still covers posting checks. Wait for a saved source before offering
  // a pass holder a check, and use the guarded handoff that preserves the resume.
  const included = useOptionalAuthUser()?.postingReads === true;
  const { hasPosting } = worklistReadFor(report);
  const savedReport = !isSample && Boolean(buildPdfExportRequest(report));
  const purchasesEnabled = useNewPurchases();
  const canReview = !isExhausted || purchasesEnabled;
  const canCheck = !isSample && !isProfile && (included ? savedReport : !hasPosting && canReview);
  const checkPosting = canCheck ? onReadAgainstPosting : undefined;
  const firstPass = <FirstPass report={report} onReadAgainstPosting={checkPosting} />;
  const linkEvidence = cadenceEnabled && evidenceParagraph(report);
  const writeUp = (
    <div className={cn(styles.writeUp, cadenceEnabled && "riyp-type-article")} data-testid="worklist-write-up">
      {report.write_up.map((paragraph, index) => linkEvidence && index === 1
        ? <p key={index} id="report-evidence" className="scroll-mt-36" tabIndex={-1}>{paragraph}</p>
        : <p key={index}>{paragraph}</p>)}
    </div>
  );

  return (
    <div className={cn(styles.root, cadenceEnabled && styles.cadence, className)} data-testid="worklist-report">
      {previous && <WorklistComparison previous={previous} current={report} />}
      {olderBaseline && <AcrossShapesComparison previous={olderBaseline} current={report} />}

      <section id="section-first-impression" className={cn(styles.opening, "scroll-mt-36")} aria-labelledby="report-verdict">
        {cadenceEnabled ? (
          <CadenceRead report={report} featured={featured}
            reviewEarlier={Boolean(featured && states[featured.index] === "review")}
            addressed={Boolean(featured && (states[featured.index] === "left" || states[featured.index] === "filled" || states[featured.index] === "declined"))}
            hasEdits={Object.keys(finished).length > 0} band={band} verdict={verdict} animate={animateScore} firstPass={firstPass}>
            {writeUp}
          </CadenceRead>
        ) : (
          <>
            <div className={styles.top}>
              <p className={styles.score} aria-label={`Score ${report.score} out of 99`} data-testid="worklist-score">{report.score}</p>
              <ScoreBand score={report.score} bands={isProfile ? "profile" : "worklist"} />
            </div>
            {/* The verdict runs two or three sentences (Nov 12, 2026): the first is the heading, the rest reads on under it. */}
            <h1 id="report-verdict" className={styles.verdict}>{verdict.lead}</h1>
            {verdict.rest && <p className={styles.verdictRest} data-testid="worklist-verdict-rest">{verdict.rest}</p>}
            {firstPass}
            {writeUp}
          </>
        )}
      </section>

      <section id="section-fixes" className={cn(styles.page, "scroll-mt-36")} aria-labelledby="fixes-title" data-ready={ready || undefined}>
        {report.parts && report.parts.length > 0 && (
          <div className={styles.parts} data-testid="profile-parts">
            <p className={styles.partsLabel}>{PARTS_LABEL}</p>
            <ul>
              {report.parts.map((part) => (
                <li key={`${part.name}|${part.detail}`} data-status={part.status}>
                  <span className={styles.partName}>{part.name}{part.detail && <span className={styles.partDetail}>{part.detail}</span>}</span>
                  <span className={styles.partStatus}>{PART_STATUS_LABEL[part.status]}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <h2 id="fixes-title" className={cn(styles.sectionTitle, cadenceEnabled && "riyp-type-observation")}>{heading.title}</h2>
        {heading.lead && <p className={styles.sectionLead}>{heading.lead}</p>}
        {mainCards.length > 0 && (
          <ol className={styles.cards}>
            {mainCards.map(({ card, index }, order) => (
              <WorklistCard
                key={`${card.kind}-${card.line}-${index}`}
                card={card}
                index={index}
                cards={report.cards}
                featuredCue={featured?.index === index ? featured.cue : null}
                nextIndex={mainCards[order + 1]?.index ?? upgrades[0]?.index}
                resumeText={resumeText}
                clipContext={report.display_context?.clips[index]}
                document={document}
                isSample={isSample}
                savedReport={savedReport}
                hasEvidence={Boolean(linkEvidence)}
                initial={storedLineAnswers?.[String(index)]}
                onStateChange={onStateChange}
                onLineChange={onLineChange}
              />
            ))}
          </ol>
        )}
        {work.length > 0 && <p className={styles.unlisted}>{wording.unlisted}</p>}
        {wording.sourceLimits && <p className={styles.unlisted} data-testid="report-source-limits">{wording.sourceLimits}</p>}
        {wording.sourceAdvice && <p className={styles.unlisted} data-testid="report-source-advice">{wording.sourceAdvice}</p>}
      </section>

      {upgrades.length > 0 && (
        <section id="section-upgrades" className={cn(styles.page, styles.upgrades, "scroll-mt-36")} aria-labelledby="upgrades-title" data-testid="worklist-upgrades">
          <h2 id="upgrades-title" className={cn(styles.sectionTitle, cadenceEnabled && "riyp-type-observation")}>{UPGRADES_HEADING}</h2>
          <p className={styles.sectionLead}>{upgradesLead(report)}</p>
          <ol className={styles.cards}>
            {upgrades.map(({ card, index }, order) => (
              <WorklistCard
                key={`${card.kind}-${card.line}-${index}`}
                card={card}
                index={index}
                cards={report.cards}
                featuredCue={featured?.index === index ? featured.cue : null}
                nextIndex={upgrades[order + 1]?.index}
                resumeText={resumeText}
                clipContext={report.display_context?.clips[index]}
                document={document}
                isSample={isSample}
                savedReport={savedReport}
                hasEvidence={Boolean(linkEvidence)}
                initial={storedLineAnswers?.[String(index)]}
                onStateChange={onStateChange}
                onLineChange={onLineChange}
              />
            ))}
          </ol>
        </section>
      )}

      <FinishedLines cards={report.cards} finished={finished} document={document} />

      {/* With a posting, its fit is in the first pass. Without one, where else the experience points, after the cards. */}
      {hasRoleSection(report) && (
        <section id="section-role" className={cn(shared.role, "scroll-mt-36")} aria-labelledby="role-title">
          <h2 id="role-title" className={cn(shared.sectionTitle, cadenceEnabled && "riyp-type-observation")}>{fitHeading(report)}</h2>
          <div className={styles.fitGrid}>
            {report.fit.note && <p className={shared.bodyText}>{report.fit.note}</p>}
            {fitListRoles(report).length > 0 && (
              <div className={styles.fitList} data-testid="fit-list">
                <p className={shared.keepLabel}>{wording.fitListLabel}</p>
                <ul>{fitListRoles(report).map((role) => <li key={role}>{role}</li>)}</ul>
              </div>
            )}
          </div>
        </section>
      )}

      {!isProfile && <ResearchReceipts />}

      <details id="section-score" className={cn("ui-disclosure group scroll-mt-36", shared.disclosure)} data-testid="score-basis">
        <summary className={cn("focus-ring", shared.disclosureSummary)}>
          <span>What the score means</span>
          <CaretDown className="size-4 shrink-0 text-brand transition-transform duration-fast ease-snap group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
        </summary>
        <div className={shared.disclosureBody}>
          <p>{wording.scoreNote}</p>
          <p>{band.name}: {band.anchor}</p>
          {report.lifted_by_employer && <p>{isProfile ? "A recent employer recruiters know on sight moved this profile up one band. The parts under that name still need the work." : "A recent employer recruiters know on sight moved this resume up one band. The lines under that name still need the work."}</p>}
        </div>
      </details>

      <ReportEnding
        document={document}
        isSample={isSample}
        isSignedIn={isSignedIn}
        isExhausted={isExhausted}
        sampleStartLabel={sampleStartLabel}
        ready={ready}
        clean={ready}
        allAddressed={allAddressed}
        revisedCount={filled.length}
        onStartReport={onStartReport}
        onStartRevision={onStartRevision}
        hasPosting={hasPosting}
        onReadAgainstPosting={ready || included ? checkPosting : undefined}
        onSaveReport={onSaveReport}
        isSavingReport={isSavingReport}
        onUpgrade={onUpgrade}
      />
    </div>
  );
}
