"use client";

import { useState } from "react";
import { Paper } from "@/components/materials/Paper";
import type { WorklistReport } from "@/lib/llm/worklist-schema";
import { POSTING_COVERED_LABEL, POSTING_NOT_COVERED, POSTING_ROLE_LABEL, POSTING_TABLE_LABEL, POSTING_TITLE_UNAVAILABLE, POSTING_TRIM_HOW, POSTING_TRIM_LABEL, postingMissingShown, screenerNote, screenerTitle, worklistLevelParts, worklistReadFor, wordingFor } from "@/lib/reports/worklist-presentation";
import { cadenceEnabled } from "@/lib/launch/flags";
import { cn } from "@/lib/utils";
import styles from "./Worklist.module.css";

/**
 * The first pass (Matt chose direction B on November 7, 2026; docs/design/2026-11-first-read.md). Recruiters
 * describe the first seconds as a sort: which job is this for, what level, and does it fit the posting. The
 * posting adds context without changing the score. Show its title separately from the role the resume or
 * profile points to. A line written to screening software comes first.
 */
export function FirstPass({ report, onReadAgainstPosting }: { report: WorklistReport; onReadAgainstPosting?: () => void }) {
  const read = worklistReadFor(report);
  const level = worklistLevelParts(read.level, read.role);
  const screener = report.screener_text ?? [];
  const posting = report.fit.posting;
  const lead = posting.lead ?? [];
  const trim = posting.trim ?? [];
  const covered = posting.covered ?? [];
  const wording = wordingFor(report);
  const [showAll, setShowAll] = useState(false);
  const columns = Number(Boolean(read.role)) + Number(Boolean(level)) + Number(read.hasPosting);
  if (columns === 0 && screener.length === 0) return null;
  // A resume's missing items are requirement sentences, so the first few show; a profile's are single search words, so all do.
  const shownMissing = showAll || report.document === "linkedin" ? posting.missing : postingMissingShown(posting.missing);
  const hiddenMissing = posting.missing.length - shownMissing.length;

  return (
    <section className={styles.firstPass} aria-label={wording.firstPassLabel} data-testid="first-pass">
      {screener.length > 0 && (
        <div className={styles.stop} data-testid="screener-text">
          <p className={styles.stopTitle}>{screenerTitle(screener.length > 1)}</p>
          {screener.map((finding) => (
            <Paper key={finding.excerpt} kind="strip" className={styles.strip}>
              <p className={cn(styles.quote, styles.struck)}>{finding.excerpt}</p>
            </Paper>
          ))}
          <p className={styles.stopNote}>{screenerNote(screener)}</p>
        </div>
      )}

      {columns > 0 && (
        <dl className={styles.sort} data-columns={columns}>
          {read.role && (
            <div>
              <dt className={cadenceEnabled ? "riyp-type-caption" : undefined}>{wording.roleLabel}</dt>
              <dd className={cn(styles.sortAnswer, cadenceEnabled && "riyp-type-control")} data-testid="first-pass-role">{read.role}</dd>
              {report.fit.why && <dd className={cn(styles.sortWhy, cadenceEnabled && "riyp-type-body")}>{report.fit.why}</dd>}
            </div>
          )}
          {level && (
            <div>
              <dt className={cadenceEnabled ? "riyp-type-caption" : undefined}>What level?</dt>
              <dd className={cn(styles.sortAnswer, cadenceEnabled && "riyp-type-control")} data-testid="first-pass-level">{level.level}</dd>
              {level.because && <dd className={cn(styles.sortWhy, cadenceEnabled && "riyp-type-body")}>{level.because}</dd>}
            </div>
          )}
          {read.hasPosting && (
            <div>
              <dt className={cadenceEnabled ? "riyp-type-caption" : undefined}>{POSTING_ROLE_LABEL}</dt>
              <dd className={cn(styles.sortAnswer, cadenceEnabled && "riyp-type-control")} data-testid="first-pass-posting-role">{read.postingRole || POSTING_TITLE_UNAVAILABLE}</dd>
            </div>
          )}
        </dl>
      )}

      {read.hasPosting && (
        (report.fit.note || posting.missing.length > 0 || covered.length > 0 || lead.length > 0 || trim.length > 0) && (
          <div className={styles.postingFit} data-testid="first-pass-posting">
            {report.fit.note && <p className={cn(styles.postingNote, cadenceEnabled && "riyp-type-explanation")}>{report.fit.note}</p>}
            {covered.length > 0 && (
              <div className={styles.requirements} data-testid="posting-requirements">
                <p className={styles.missingLabel}>{POSTING_TABLE_LABEL}</p>
                <dl>
                  {covered.map((item) => (
                    <div key={item.requirement} data-covered="true">
                      <dt>{item.requirement}</dt>
                      <dd>
                        <span className={styles.requirementState}>{POSTING_COVERED_LABEL}</span>
                        <Paper kind="strip" className={styles.strip}><p className={styles.quote}>{item.line}</p></Paper>
                      </dd>
                    </div>
                  ))}
                  {posting.missing.map((item) => (
                    <div key={item}>
                      <dt>{item}</dt>
                      <dd><span className={styles.requirementMissing}>{POSTING_NOT_COVERED}</span></dd>
                    </div>
                  ))}
                </dl>
                {posting.missing.length > 0 && <p className={styles.missingHow}>{wording.postingMissingHow}</p>}
              </div>
            )}
            {covered.length === 0 && posting.missing.length > 0 && (
              <div className={styles.missing}>
                <p className={styles.missingLabel}>{wording.postingMissingLabel}</p>
                <ul>{shownMissing.map((item) => <li key={item}>{item}</li>)}</ul>
                {hiddenMissing > 0 && (
                  <button type="button" className={cn("riyp-link focus-ring", styles.missingMore)} onClick={() => setShowAll(true)} data-testid="posting-missing-more">
                    Show {hiddenMissing} more
                  </button>
                )}
                <p className={styles.missingHow}>{wording.postingMissingHow}</p>
              </div>
            )}
            {[{ id: "lead", label: wording.postingLeadLabel, how: wording.postingLeadHow, moves: lead }, { id: "trim", label: POSTING_TRIM_LABEL, how: POSTING_TRIM_HOW, moves: trim }].map((group) => group.moves.length > 0 && (
              <div key={group.id} className={styles.moves} data-testid={`posting-${group.id}`}>
                <p className={styles.missingLabel}>{group.label}</p>
                <p className={styles.missingHow}>{group.how}</p>
                <ul className={styles.moveList}>
                  {group.moves.map((move) => (
                    <li key={move.line}>
                      <Paper kind="strip" className={styles.strip}><p className={styles.quote}>{move.line}</p></Paper>
                      <p className={cn(styles.postingNote, cadenceEnabled && "riyp-type-explanation")}>{move.why}</p>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )
      )}
      {onReadAgainstPosting && (
        <p className={styles.passAside}>
          {!read.hasPosting && "Going for something else? "}
          <button type="button" className="riyp-link focus-ring min-h-11" onClick={onReadAgainstPosting} data-testid="read-against-posting">
            {read.hasPosting ? "Check another posting" : "Read it against a posting"}
          </button>
        </p>
      )}
    </section>
  );
}
