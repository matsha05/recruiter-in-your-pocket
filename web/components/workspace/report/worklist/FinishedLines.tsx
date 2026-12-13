"use client";

import { useState } from "react";
import { Check, CircleNotch, Copy } from "@phosphor-icons/react";
import { cadenceEnabled } from "@/lib/launch/flags";
import { Paper } from "@/components/materials/Paper";
import { ActionFeedback } from "@/components/ui/action-feedback";
import { Button } from "@/components/ui/button";
import { useTransientFeedback } from "@/hooks/use-transient-feedback";
import { Analytics } from "@/lib/analytics";
import { QUOTED_KINDS, type WorklistCard } from "@/lib/llm/worklist-schema";
import { cardLabel, insertedDetails, finishedLinesWording, type BlankAnswers } from "@/lib/reports/worklist-presentation";
import { cn } from "@/lib/utils";
import styles from "./Worklist.module.css";

export type FinishedLine = { line: string; answers: BlankAnswers };

/** Always display the very same sentence the clipboard and PDF receive. */
function KeptLine({ example, line, answers }: FinishedLine & { example: string }) {
  const ranges = insertedDetails(example, answers, line);
  let end = 0;
  const content = ranges.map(item => {
    const before = line.slice(end, item.start);
    end = item.end;
    return <span key={item.index}>{before}<span className={styles.blankFilled}>{line.slice(item.start, end)}</span></span>;
  });
  return <>{content}{line.slice(end)}</>;
}

/**
 * The finished lines (Nov 11, 2026): every line whose blanks the person filled, in the report's order, as it was
 * written and as it reads now, with one button that copies them all. The report asked a question per line; this
 * is where the answers come back as something to paste into the resume tonight.
 *
 * The person may have joined the parts in their own words. Show exactly that version, as copied.
 */
export function FinishedLines({ cards, finished, document = "resume" }: {
  cards: ReadonlyArray<WorklistCard>;
  finished: Readonly<Record<number, FinishedLine>>;
  document?: "resume" | "linkedin";
}) {
  const copied = useTransientFeedback();
  const [copying, setCopying] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const rows = cards.flatMap((card, index) => (finished[index] ? [{ card, index, ...finished[index] }] : []));
  if (rows.length === 0) return null;
  const wording = finishedLinesWording(document, rows.length);

  const handleCopyAll = async () => {
    if (copying) return;
    setCopying(true);
    setCopyError(false);
    try {
      await navigator.clipboard.writeText(rows.map((row) => row.line).join("\n"));
      copied.trigger();
      Analytics.track("worklist_lines_copied", { count: rows.length });
    } catch {
      setCopyError(true);
    } finally {
      setCopying(false);
    }
  };

  return (
    <section id="section-finished" tabIndex={-1} className={cn(styles.page, styles.finished, "scroll-mt-36")} aria-labelledby="finished-title" data-testid="finished-lines">
      <h2 id="finished-title" className={cadenceEnabled ? "riyp-type-observation" : styles.sectionTitle}>{wording.title}</h2>
      <p className={cn(styles.sectionLead, cadenceEnabled && "riyp-type-explanation")}>{wording.lead}</p>
      <ol className={styles.finishedList}>
        {rows.map((row) => (
          <li key={row.index} data-testid="finished-line">
            <div className={styles.keptHeading}>
              <p className={cadenceEnabled ? "riyp-type-label" : styles.where}>{cardLabel(row.card)}</p>
              {cadenceEnabled && <a href={`#section-card-${row.index + 1}`} className="riyp-type-navigation">Review this edit<span className="sr-only"> · {cardLabel(row.card)}</span></a>}
            </div>
            {!cadenceEnabled && QUOTED_KINDS.has(row.card.kind) && <p className={styles.finishedBefore}><span className="sr-only">As written: </span>{row.card.line}</p>}
            <Paper kind="strip" className={styles.strip}>
              <p className={cadenceEnabled ? "riyp-type-quote" : styles.quote}>
                {!cadenceEnabled && <span className="sr-only">Now: </span>}
                <KeptLine example={row.card.example} line={row.line} answers={row.answers} />
              </p>
            </Paper>
          </li>
        ))}
      </ol>
      <div className={styles.tools}>
        <Button type="button" variant={cadenceEnabled ? "primary" : "secondary"} size={cadenceEnabled ? "lg" : "sm"} onClick={handleCopyAll} aria-busy={copying || undefined} data-testid="finished-copy-all">
          <ActionFeedback state={copying ? "pending" : copied.active ? "success" : "idle"} states={{
            idle: { label: rows.length === 1 ? wording.copyOne : wording.copyAll(rows.length), icon: <Copy className="size-4" /> },
            pending: { label: "Copying", icon: <CircleNotch className="size-4 motion-safe:animate-spin" /> },
            success: { label: "Copied", icon: <Check className="size-4" weight="bold" /> },
          }} />
        </Button>
      </div>
      {copyError && <p role="status" className={styles.note}>We couldn’t copy the text. You can still select it and choose Copy.</p>}
    </section>
  );
}
