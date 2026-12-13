import { useState, type ReactNode } from "react";
import { ArrowRight, ArrowUpRight, CaretDown } from "@phosphor-icons/react";
import { CadenceScore } from "@/components/report/CadenceScore";
import { Button } from "@/components/ui/button";
import type { WorklistReport } from "@/lib/llm/worklist-schema";
import { reportDocumentKind } from "@/lib/reports/report-document";
import type { VerdictSplit } from "@/lib/reports/report-opening";
import { worklistBandsFor, type ScoreBand } from "@/lib/reports/score-band";
import type { firstNote } from "@/lib/reports/worklist-cue";
import { worklistReadFor } from "@/lib/reports/worklist-presentation";
import { CadenceNote } from "./CadenceNote";
import styles from "./CadenceRead.module.css";

type Featured = ReturnType<typeof firstNote>;

function FeaturedNote({ note }: { note: Featured }) {
  if (!note) return null;
  const target = `section-card-${note.index + 1}`;
  return (
    <div data-testid="first-note" className={styles.feature}>
      <CadenceNote card={note.card} cue={note.cue}>
        <div className={styles.links}>
          <Button asChild size="lg">
            <a href={`#${target}`} onClick={event => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              requestAnimationFrame(() => {
                const card = document.getElementById(target);
                const field = card?.querySelector<HTMLElement>('[data-testid="worklist-blank"], [data-testid="worklist-unplaced"] button, [data-testid="worklist-left"] button');
                field?.focus({ preventScroll: true });
                if (field && field.getBoundingClientRect().bottom > window.innerHeight) {
                  field.scrollIntoView({ block: "center", behavior: "instant" });
                }
              });
            }}>
              Edit this line <ArrowRight aria-hidden="true" />
            </a>
          </Button>
          <Button asChild variant="quiet"><a href="#section-fixes">All notes <ArrowUpRight aria-hidden="true" /></a></Button>
        </div>
      </CadenceNote>
    </div>
  );
}

export function CadenceRead({ report, featured, band, verdict, animate, firstPass, children }: {
  report: WorklistReport;
  featured: Featured;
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
        <CadenceScore className={styles.score} score={report.score} band={band.name} animate={animate}>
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
        <p className="riyp-type-explanation">{band.anchor}</p>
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
      <FeaturedNote note={featured} />
      <section className={styles.assessment} id="report-assessment" aria-labelledby="assessment-heading">
        <h2 id="assessment-heading" className="riyp-type-observation">Full assessment</h2>
        {!urgent && firstPass}
        {children}
      </section>
    </>
  );
}
