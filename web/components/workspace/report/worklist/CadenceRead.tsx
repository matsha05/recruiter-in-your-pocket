import { useState, type ReactNode } from "react";
import { ArrowRight, ArrowUpRight, CaretDown } from "@phosphor-icons/react";
import { CadenceScore } from "@/components/report/CadenceScore";
import { Button } from "@/components/ui/button";
import type { WorklistReport } from "@/lib/llm/worklist-schema";
import { reportDocumentKind } from "@/lib/reports/report-document";
import type { VerdictSplit } from "@/lib/reports/report-opening";
import { worklistBandsFor, type ScoreBand } from "@/lib/reports/score-band";
import { endDateCheck, evidenceParagraph, featuredAdvice, noteCue, type firstNote } from "@/lib/reports/worklist-cue";
import { worklistReadFor, wordingFor } from "@/lib/reports/worklist-presentation";
import { CadenceNote } from "./CadenceNote";
import styles from "./CadenceRead.module.css";

type Featured = ReturnType<typeof firstNote>;

function FeaturedNote({ report, note, addressed, hasEdits, reviewEarlier }: {
  report: WorklistReport; note: Featured; addressed: boolean; hasEdits: boolean; reviewEarlier: boolean;
}) {
  const advice = featuredAdvice(report, addressed, hasEdits);
  if (!advice) return null;
  const { card, suggestion, above, kind, cue } = advice;
  const target = note && !addressed && !hasEdits ? `section-card-${note.index + 1}` : null;
  const asking = kind === "question";
  const dates = card.kind === "dates";
  // When the report has a question but no finished rewrite, let the reader
  // see the observation first. Keep the question beside its original line.
  const observation = asking && !dates && Boolean(card.cannot_tell?.trim());
  const openFields = asking && (!observation || reviewEarlier);
  const keepIndex = asking ? report.cards.findIndex(item => item.kind === "keep") : -1;
  const evidence = asking && keepIndex < 0 && evidenceParagraph(report);
  const nextRead = (
    <Button asChild variant={observation && !reviewEarlier ? "secondary" : "quiet"}>
      {keepIndex >= 0 ? (
        <a href={`#section-card-${keepIndex + 1}`}>A line I’d keep <ArrowUpRight aria-hidden="true" /></a>
      ) : evidence ? (
        <a href="#report-evidence">What stands out <ArrowUpRight aria-hidden="true" /></a>
      ) : (
        <a href="#section-fixes">All notes <ArrowUpRight aria-hidden="true" /></a>
      )}
    </Button>
  );
  return (
    <div data-testid="first-note" className={styles.feature} data-advice={kind}>
      <CadenceNote key={kind} card={card} observationOnly={observation} cue={kind === "rewrite" ? noteCue(card) : cue}
        edit={suggestion} editLabel="Suggestion" above={above} addedWords={cue}
        reason={dates ? "I’d check the dates first. Sometimes an old end date is all that needs changing. If you took time away, you can keep the reason private." : undefined}
        heading={above ? "I’d switch the order of these two lines." : suggestion ? "Why I’d change the original" : undefined}>
        <div className={styles.links}>
          {hasEdits && <Button asChild>
            <a href="#section-finished">View my edits <ArrowRight aria-hidden="true" /></a>
          </Button>}
          {observation && !reviewEarlier && nextRead}
          {target && <Button asChild variant={openFields ? "secondary" : observation ? "quiet" : "primary"}>
            <a href={`#${target}`} onClick={event => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              const keyboard = !event.detail;
              requestAnimationFrame(() => {
                if (window.location.hash !== "#" + target) return;
                const row = document.getElementById(target);
                const add = row?.querySelector<HTMLButtonElement>('[data-testid="worklist-add"]');
                if (openFields && add) { add.click(); return; }
                if (!openFields && !keyboard) return;
                const control = openFields
                  ? row?.querySelector<HTMLElement>('textarea, [data-testid="worklist-unplaced"] summary, [data-testid="worklist-unplaced"] button')
                  : row?.querySelector<HTMLElement>("h3");
                if (control && !openFields) control.tabIndex = -1;
                control?.focus({ preventScroll: true });
                if (control && control.getBoundingClientRect().bottom > window.innerHeight)
                  control.scrollIntoView({ block: "center", behavior: "instant" });
              });
            }}>
              {reviewEarlier ? "Review earlier answer" : openFields ? endDateCheck(card)?.activity ? "Add an activity" : "Add a detail" : "What I’d ask next"} <ArrowRight aria-hidden="true" />
            </a>
          </Button>}
          {(!observation || reviewEarlier) && nextRead}
        </div>
      </CadenceNote>
    </div>
  );
}

export function CadenceRead({ report, featured, addressed, reviewEarlier = false, hasEdits, band, verdict, animate, firstPass, children }: {
  report: WorklistReport;
  featured: Featured;
  addressed: boolean;
  reviewEarlier?: boolean;
  hasEdits: boolean;
  band: ScoreBand;
  verdict: VerdictSplit;
  animate: boolean;
  firstPass: ReactNode;
  children: ReactNode;
}) {
  const [details, setDetails] = useState(false);
  // A possible screening problem or a supplied posting deserves immediate attention.
  const urgent = Boolean(report.screener_text?.length || worklistReadFor(report).hasPosting);
  return (
    <>
      <div className={styles.lead}>
        <div className={styles.verdict}>
          <h1 id="report-verdict" className="riyp-type-verdict">{verdict.lead}</h1>
          {verdict.rest && <p data-testid="worklist-verdict-rest" className="riyp-type-explanation">{verdict.rest}</p>}
        </div>
        <CadenceScore className={styles.score} score={report.score} band={band.name} scope={reportDocumentKind(report) === "linkedin" ? "Profile clarity" : "Resume clarity"} animate={animate}>
          <Button type="button" size="sm" variant="quiet" aria-expanded={details} aria-controls="score-details"
            onClick={() => setDetails(!details)}>
            Score details <CaretDown aria-hidden="true" />
          </Button>
        </CadenceScore>
        <a className={`${styles.full} riyp-type-navigation`} href="#report-assessment">
          Full assessment <ArrowUpRight aria-hidden="true" />
        </a>
      </div>
      <div className={styles.details} id="score-details" hidden={!details}>
        <p className="riyp-type-explanation">{wordingFor(report).scoreNote}</p>
        <ol>
          {worklistBandsFor(reportDocumentKind(report)).map(item => (
            <li key={item.name} aria-current={item.name === band.name || undefined} className="riyp-type-caption">{item.name}</li>
          ))}
        </ol>
        <a className="riyp-type-navigation" href="#section-score"
          onClick={() => document.getElementById("section-score")?.setAttribute("open", "")}>
          What the score means <ArrowUpRight aria-hidden="true" />
        </a>
      </div>
      {urgent && firstPass}
      <FeaturedNote report={report} note={featured} reviewEarlier={reviewEarlier} addressed={addressed} hasEdits={hasEdits} />
      <section className={styles.assessment} id="report-assessment" aria-labelledby="assessment-heading">
        <h2 id="assessment-heading" className="riyp-type-observation">Full assessment</h2>
        {!urgent && firstPass}
        {children}
      </section>
    </>
  );
}
