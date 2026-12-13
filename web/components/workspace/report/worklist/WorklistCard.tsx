"use client";

import { useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { cadenceEnabled } from "@/lib/launch/flags";
import { endDateCheck, noteCue, relatedLine } from "@/lib/reports/worklist-cue";
import { CadenceNote } from "./CadenceNote";
import { CopySuggestion } from "./CopySuggestion";
import { isNonAnswer, missingDetail } from "@/lib/reports/answer-quality";
import { PausedAnswerSave } from "@/components/reports/AnswerSaveHelp";
import ConfirmModal from "@/components/shared/ConfirmModal";
import { ArrowRight, Check, CircleNotch, Copy } from "@phosphor-icons/react";
import { Paper } from "@/components/materials/Paper";
import clip from "@/components/materials/Clipping.module.css";
import { ActionFeedback } from "@/components/ui/action-feedback";
import { Button } from "@/components/ui/button";
import { useSeen } from "@/hooks/use-seen";
import { useTransientFeedback } from "@/hooks/use-transient-feedback";
import { Analytics } from "@/lib/analytics";
import { JORDAN_EXAMPLE, JORDAN_RECHECK } from "@/lib/marketing/jordan-example";
import { QUOTED_KINDS, type WorklistCard as Card } from "@/lib/llm/worklist-schema";
import { worklistPatch, type SaveStatus } from "@/lib/reports/worklist-saves";
import { WordingReview } from "./WordingReview";
import { WorklistSaves } from "./useWorklistSaves";
import { LINE_ANSWER_LIMITS, type StoredLineAnswers } from "@/lib/reports/line-answers";
import {
  blankAnswersFromStored,
  blankLabels,
  cardLabel,
  cardPosition,
  cleanAnswer,
  hasPresetDates,
  hasUsefulAnswer,
  insertedDetails,
  needsAnswerPlacement,
  readySuggestion,
  savedExampleDraft,
  savedExampleLine,
  prepareExample,
  exampleSegments,
  KEEP_SECONDARY_LABEL,
  UPGRADE_LEAVE_LABEL,
  type BlankAnswers, reportWording } from "@/lib/reports/worklist-presentation";
import { neighbours, type LineContext } from "@/lib/reports/report-context";
import { cn } from "@/lib/utils";
import styles from "./Worklist.module.css";

// Keep a long paste intact so the reader can choose what to cut.
function lengthCheck(id: string, value: string) {
  return cleanAnswer(value).length > LINE_ANSWER_LIMITS.text
    ? { "aria-invalid": true, "aria-describedby": id + "-length" }
    : {};
}

// Let a tap scroll to the note without bringing up a phone keyboard. For a
// keyboard or assistive click, resume editing after the native fragment jump.
function focusNextNote(event: MouseEvent<HTMLAnchorElement>) {
  if (event.detail || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const hash = event.currentTarget.hash;
  requestAnimationFrame(() => {
    if (window.location.hash !== hash) return;
    const note = document.getElementById(hash.slice(1));
    if (!note) return;
    const action = note.querySelector<HTMLElement>('[data-testid="worklist-add"], textarea, [data-testid="worklist-unplaced"] summary, [data-testid="worklist-unplaced"] button, [data-testid="worklist-left"] button');
    const target = action ?? note.querySelector<HTMLElement>("h3, blockquote") ?? note;
    if (!action) target.tabIndex = -1;
    target.focus({ preventScroll: true });
  });
}

/** A blank's field is as wide as what it holds: its name until the person types, then their words. */
function blankWidth(label: string, value: string) {
  return `${Math.min(Math.max(label.length, value.trim().length, 3) + 0.5, 56)}ch`;
}

/** A blank whose name or answer is a phrase: a field that wraps like text and grows to what it holds. */
const LONG_BLANK = 28;

/**
 * One blank: a one-line field for a short answer, a wrapping one for a phrase. The two are different elements, so
 * the kind is held while the person is typing in it and changes only once they leave. Swapping at the 29th
 * character dropped the cursor, and the rest of the answer with it; "led weekly dock safety walkthroughs" was
 * kept as "led weekly dock safety walkth" (new-visitor walk, November 20, 2026).
 */
function BlankField({ id, label, name, value, trailing, onChange }: { id: string; label: string; name: string; value: string; trailing: string; onChange: (value: string) => void }) {
  const wantsLong = Math.max(label.length, value.trim().length) > LONG_BLANK;
  const [long, setLong] = useState(wantsLong);
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setLong(wantsLong); }, [wantsLong]);
  const onFocus = () => { focused.current = true; };
  const onBlur = () => { focused.current = false; setLong(wantsLong); };
  return (
    <span className={styles.blankField} data-filled={value.trim() ? "" : undefined} data-long={long ? "" : undefined}>
      {long ? (
        <BlankArea id={id} label={label} name={name} value={value} onChange={onChange} onFocus={onFocus} onBlur={onBlur} />
      ) : (
        <input
          id={id}
          type="text"
          className={styles.blankInput}
          style={{ width: blankWidth(label, value) }}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onFocus={onFocus}
          onBlur={onBlur}
          placeholder={label}
          aria-label={name}
          autoComplete="off"
          {...lengthCheck(id, value)}
          data-testid="worklist-blank"
        />
      )}{trailing}
    </span>
  );
}

function BlankArea({ id, label, name, value, onChange, onFocus, onBlur, hint }: { id: string; hint?: string; label: string; name: string; value: string; onChange: (value: string) => void; onFocus?: () => void; onBlur?: () => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const fit = () => {
    const area = ref.current;
    if (!area) return;
    area.style.height = "auto";
    area.style.height = `${area.scrollHeight + area.offsetHeight - area.clientHeight}px`;
  };
  useLayoutEffect(fit, [value]);
  return (
    <textarea
      ref={ref}
      id={id}
      rows={cadenceEnabled ? 2 : 1}
      className={cadenceEnabled ? "riyp-type-input" : styles.blankArea}
      style={cadenceEnabled ? undefined : { width: value.trim() ? `min(${blankWidth(label, value)}, 100%)` : "100%" }}
      value={value}
      onChange={(event) => onChange(event.target.value.replace(/\r?\n/gu, " "))}
      onFocus={onFocus}
      onBlur={onBlur}
      placeholder={label}
      aria-label={name}
      autoComplete="off"
      {...lengthCheck(id, value)}
      aria-describedby={[hint, lengthCheck(id, value)["aria-describedby"]].filter(Boolean).join(" ") || undefined}
      data-testid="worklist-blank"
    />
  );
}

/** Punctuation that follows a blank stays on the blank's line, so a comma never opens the next line alone. */
const TRAILING_PUNCTUATION = /^[,.;:!?)]+/u;

export type CardState = "open" | "filled" | "left" | "review" | "declined";

function AnswerStatus({ status, removing, message, onRetry }: {
  status: SaveStatus;
  removing: boolean;
  message: string;
  onRetry: () => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const retry = () => {
    // Retry disappears as soon as the request starts. Keep keyboard focus
    // here without taking it back from someone who has moved to another note.
    const node = container.current;
    if (node?.contains(window.document.activeElement)) node.focus({ preventScroll: true });
    onRetry();
  };
  const feedback = () => {
    if (typeof status === "object") return <PausedAnswerSave removing={removing} retryAt={status.retryAt} onRetry={retry} />;
    if (status === "saving") return removing ? "Removing…" : "Saving…";
    if (status === "conflict") return removing
      ? "This note changed elsewhere. Reload to see what’s saved before removing it."
      : "This line changed elsewhere. Copy your answer before you reload to see the saved version.";
    if (status === "failed") return removing
      ? "We couldn’t remove that yet. Your answer may still be saved."
      : "We couldn’t save that change.";
    return removing ? "Removed from this note." : message;
  };
  return (
    <div ref={container} className={cn(styles.note, "focus-ring")} tabIndex={-1} data-testid="worklist-kept">
      <span role="status">{feedback()}</span>
      {status === "failed" && <>{" "}<Button type="button" variant="quiet" size="sm" onClick={retry}>Try again</Button></>}
    </div>
  );
}

export interface WorklistCardProps {
  card: Card;
  index: number;
  /** Every card, so the label can say where this one sits among the ones that need work. */
  cards: ReadonlyArray<Card>;
  resumeText?: string;
  clipContext?: LineContext;
  featuredCue?: string | null;
  nextIndex?: number;
  /** What the report is about; a profile review names the profile in the two notes under a filled line. */
  document?: "resume" | "linkedin";
  /** The sample can be played with, but nothing is kept; a saved report keeps the answers. */
  isSample?: boolean;
  savedReport?: boolean;
  hasEvidence?: boolean;
  initial?: StoredLineAnswers;
  onStateChange?: (index: number, state: CardState) => void;
  /** Only wording the reader has chosen belongs in the finished edits. */
  onLineChange?: (index: number, finished: { line: string; answers: BlankAnswers } | null) => void;
}

/** Both layouts keep the same answers and copies. Cadence shows the resulting line on the sheet.
 * The original report keeps the fields inline in the example. */
export function WorklistCard({ card, index, cards, resumeText, clipContext, featuredCue, nextIndex, document = "resume", isSample = false, savedReport = false, hasEvidence = false, initial, onStateChange, onLineChange }: WorklistCardProps) {
  const wording = reportWording(document);
  const labels = useMemo(() => blankLabels(card.example), [card.example]);
  const segments = useMemo(() => exampleSegments(card.example), [card.example]);
  // Two “amount” fields are indistinguishable on their own. Reuse the
  // exact words beside each one, keeping the original labels for storage.
  const prompts = useMemo(() => segments.flatMap((segment, i) => {
    if (segment.kind !== "blank") return [];
    const previous = segments[i - 1];
    return previous?.kind === "text" ? [cleanAnswer(previous.text)] : [""];
  }), [segments]);
  const restored = useMemo(() => blankAnswersFromStored(card.example, initial, "review"), [card.example, initial]);
  const [answers, setAnswers] = useState<BlankAnswers>(() => restored?.answers ?? labels.map(() => ""));
  const [adding, setAdding] = useState(!cadenceEnabled || Boolean(restored));
  const [activeDetail, setActiveDetail] = useState(0);
  const [approved, setApproved] = useState(() => Boolean(savedExampleLine(card.example, initial)));
  const [edited, setEdited] = useState(() => approved && initial?.source === "edited" ? initial.line : savedExampleDraft(card.example, initial));
  const [original, setOriginal] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const revision = useRef(0);
  const copyControl = useRef<HTMLButtonElement>(null);
  const blankId = useId();
  // Keep the draft on the card. Editing an answer can replace the example
  // or make it incomplete while the writer is still working on a sentence.
  const [working, setWorking] = useState<string | null>(null);
  const dirty = working !== null;
  const [left, setLeft] = useState(restored?.left ?? false);
  const [unplaced, setUnplaced] = useState(restored?.unplaced ?? []);
  const [kept, setKept] = useState<"idle" | SaveStatus>(restored ? "kept" : "idle");
  const [confirmRemoval, setConfirmRemoval] = useState(false);
  const pendingAction = useRef<HTMLButtonElement>(null);
  const [removing, setRemoving] = useState(false);
  const removeButton = useRef<HTMLButtonElement>(null);
  const saves = useContext(WorklistSaves);
  // A legacy answer can be missing its position. Keep every reply, but
  // only offer placement for details that could go into a current field.
  const placement = unplaced.find(answer => needsAnswerPlacement(labels, answer));
  const pending = placement ?? unplaced[0];
  const earlier = pending && !labels.some(label => cleanAnswer(label) === pending.label);
  const otherReplies = unplaced.filter(answer => answer !== pending);
  const resolving = unplaced.length > 0 && unplaced.length < (restored?.unplaced?.length ?? 0);
  useLayoutEffect(() => {
    if (!saves || isSample || !(dirty || resolving)) return;
    saves.markDraft(index, true);
    return () => saves.markDraft(index, false);
  }, [dirty, index, isSample, resolving, saves]);
  const autosave = Boolean(savedReport && saves && !isSample);
  const [copying, setCopying] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const copied = useTransientFeedback();
  const baseId = useId();
  const { ref: lineRef, seen } = useSeen<HTMLQuoteElement>(0.6);

  const quoted = QUOTED_KINDS.has(card.kind);
  const around = quoted ? clipContext ?? neighbours(resumeText, card.line) : {};
  const asks = card.kind !== "keep" && Boolean(card.question) && labels.length > 0;
  const offered = !asks ? readySuggestion(card) : null;
  const dated = hasPresetDates(card.example);
  const activity = cadenceEnabled && endDateCheck(card)?.activity;
  const dateHelp = (dated || card.kind === "dates") && !activity;
  const prepared = useMemo(() => !asks || left || pending ? null : prepareExample(card.example, answers, edited, approved || Boolean(edited)),
    [answers, approved, asks, card.example, edited, left, pending]);
  const composed = prepared?.line || null;
  // A standalone activity is often already the exact sentence. A second
  // copy above the keyboard would move the field as soon as typing starts.
  const sameActivity = activity && composed && composed === cleanAnswer(answers[0]);
  const finished = approved ? composed : null;
  const compare = cadenceEnabled && quoted && Boolean(composed);
  const details = useMemo(() => composed && !edited ? insertedDetails(card.example, answers, composed) : undefined,
    [answers, card.example, composed, edited]);
  const tooLong = answers.some(answer => cleanAnswer(answer).length > LINE_ANSWER_LIMITS.text);
  const unsupported = labels.length > LINE_ANSWER_LIMITS.answers || labels.some(label =>
    !cleanAnswer(label) || cleanAnswer(label).length > LINE_ANSWER_LIMITS.question);
  const answeredAny = answers.some(answer => answer.trim());
  const fillable = asks && !left && !pending;
  const canRemove = !dirty && !adjusting && !copying && (answeredAny || edited || pending);
  const multiple = pending ? unplaced.length > 1 || answeredAny : labels.length > 1;
  const showSaveHint = autosave && (cadenceEnabled || card.kind === "dates") && !answeredAny;
  const missing = answers.map((value, i) => missingDetail(labels[i], value, dated && labels.length === 1)).find(Boolean);
  const hasDetail = hasUsefulAnswer(labels, answers, dated);
  // A saved refusal is a decision. Leave it editable, without turning
  // it into the first question again when the person comes back.
  const declined = !hasDetail && missing === "unsure" && answers.some(value => value.trim() && isNonAnswer(value));
  const state: CardState = pending ? (!placement && !earlier && !hasDetail && isNonAnswer(pending.text) ? "declined" : "review")
    : left ? "left" : finished ? "filled"
    : declined && kept === "kept" ? "declined" : "open";
  const partial = hasDetail && !prepared?.draft && !tooLong && !unsupported;
  const review = prepared?.needsReview || Boolean(edited);
  const jordan = isSample && card.line === JORDAN_EXAMPLE.line && labels.length === 1 &&
    card.example.replace(/\[[^\]]*\]/u, JORDAN_RECHECK.answer) === JORDAN_RECHECK.after;
  const help = declined && activity ? null
    : missing && activity ? "Only add a line you’d want on your resume. You can leave the dates as they are."
    : missing === "description" ? "What does that number describe? A few words can help me picture it."
    : missing && jordan
      ? "I’d keep “introduced.” That tells me you started the reviews. It’s fine to leave it there."
    : missing && hasDetail ? "You can use what you remember and leave the rest out."
    : missing ? "It’s fine to leave this one as it is. Your original wording stays in the report."
    : partial ? "One detail can be enough. You can write a line with what you know or move on."
    : null;

  useLayoutEffect(() => { onStateChange?.(index, state); }, [index, onStateChange, state]);
  useEffect(() => { onLineChange?.(index, finished ? { line: finished, answers } : null); }, [answers, finished, index, onLineChange]);

  const edit = (next: BlankAnswers, skip = false, wording: string | null = null, keep = Boolean(wording), remove = false) => {
    revision.current++;
    setRemoving(remove);
    setOriginal(false);
    if (!dirty) setAdjusting(false);
    setApproved(keep);
    setEdited(wording);
    setAnswers(next);
    setLeft(skip);
    copied.reset();
    setCopyError(false);
    if (saves && !isSample) saves.stage(worklistPatch(index, card.example, next, skip, wording, keep ? "keep" : "draft"), setKept);
  };

  const removeAnswer = () => {
    setConfirmRemoval(false);
    setUnplaced([]);
    setActiveDetail(0);
    setAdding(!cadenceEnabled);
    // Empty answers with no skip request clear the entire note, including
    // saved wording. A skip by itself always preserves the writer's work.
    edit(labels.map(() => ""), false, null, false, true);
    if (!isSample) void saves?.flushCard(index);
    requestAnimationFrame(() => {
      const note = window.document.getElementById(`section-card-${index + 1}`);
      const target = note?.querySelector<HTMLElement>('[data-testid="worklist-add"], [data-testid="worklist-blank"]') ?? note;
      if (target === note && note) note.tabIndex = -1;
      target?.focus();
    });
  };

  const setAnswer = (position: number, value: string) => {
    const next = answers.map((answer, i) => (i === position ? value : answer));
    if (cleanAnswer(answers[position]) === cleanAnswer(value)) {
      // Let people type a space without discarding an approved sentence.
      setAnswers(next);
      return;
    }
    edit(next);
  };

  const resolveAnswer = (position?: number) => {
    const next = answers.map((answer, i) => (i === position ? pending.text : answer));
    setUnplaced(otherReplies);
    // Don't overwrite a second ambiguous answer while the reader is still placing the first.
    if (unplaced.length > 1) setAnswers(next);
    else if (position === undefined && !answeredAny) return removeAnswer();
    else edit(next);
    requestAnimationFrame(() => {
      const target = unplaced.length > 1 ? pendingAction.current ?? removeButton.current
        : window.document.getElementById(baseId + "-blank-" + (position ?? 0));
      target?.focus();
    });
  };

  const handleCopy = async () => {
    if (!composed || copying || original || adjusting || dirty) return;
    const atCopy = revision.current;
    setCopying(true);
    setCopyError(false);
    try {
      await navigator.clipboard.writeText(composed);
      if (revision.current !== atCopy) return;
      if (!approved) edit(answers, false, edited, true);
      copied.trigger();
      Analytics.track("worklist_line_copied", { kind: card.kind });
    } catch {
      if (revision.current === atCopy) setCopyError(true);
    } finally {
      setCopying(false);
    }
  };

  const position = cardPosition(cards, index);
  const questionId = `${baseId}-question`;
  const leftId = `${baseId}-left`;
  const reopen = useRef<HTMLButtonElement>(null);
  const changeSkip = (skip: boolean) => {
    if (!skip) setAdding(true);
    edit(answers, skip, edited, false);
    requestAnimationFrame(() => {
      if (skip) reopen.current?.focus({ preventScroll: true });
      else window.document.getElementById(baseId + "-blank-0")?.focus();
    });
  };
  const adjustWording = () => {
    setAdjusting(true);
    requestAnimationFrame(() => window.document.getElementById(`section-card-${index + 1}`)
      ?.querySelector<HTMLTextAreaElement>('[data-testid="worklist-wording"]')?.focus());
  };
  const closeWording = () => {
    setAdjusting(false);
    requestAnimationFrame(() => (copyControl.current ?? window.document.getElementById(baseId + "-blank-0"))?.focus());
  };
  const openDetail = () => {
    setAdding(true);
    requestAnimationFrame(() => {
      const field = window.document.getElementById(baseId + "-blank-0");
      field?.focus({ preventScroll: true });
      if (field && field.getBoundingClientRect().bottom > window.innerHeight) field.scrollIntoView({ block: "center" });
    });
  };
  const draftStart = quoted ? relatedLine(card, around) ?? card.line : "";
  const nextNote = cadenceEnabled && nextIndex !== undefined ? (
    <Button asChild variant="quiet" size="sm">
      <a href={`#section-card-${nextIndex + 1}`} onClick={focusNextNote}>Next note <ArrowRight aria-hidden="true" /></a>
    </Button>
  ) : null;

  const keepIndex = cadenceEnabled ? cards.findIndex(item => item.kind === "keep") : -1;
  const keepLink = keepIndex >= 0 ? (
    <Button asChild variant="quiet" size="sm">
      <a href={`#section-card-${keepIndex + 1}`} onClick={focusNextNote}>A line I’d keep <ArrowRight aria-hidden="true" /></a>
    </Button>
  ) : hasEvidence ? (
    <Button asChild variant="quiet" size="sm">
      <a href="#report-evidence" onClick={focusNextNote}>What stands out <ArrowRight aria-hidden="true" /></a>
    </Button>
  ) : null;
  const showStrength = missing && !hasDetail && !jordan && keepLink;
  // Confirming the end date is a complete decision. No activity or date
  // is added to the resume, and a saved draft is never cleared by it.
  const confirmDate = activity && !answeredAny && keepIndex >= 0 ? (
    <Button asChild variant="quiet" size="sm">
      <a href={`#section-card-${keepIndex + 1}`} onClick={event => {
        if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
        edit(answers, true, edited, false);
        focusNextNote(event);
      }}>The date is right <ArrowRight aria-hidden="true" /></a>
    </Button>
  ) : null;
  function dateAction() {
    if (declined) return "Leave this out";
    if (!answeredAny) return activity ? "The date is right" : "Leave this out";
    if (!autosave) return "Set aside";
    return finished ? "Move to drafts" : "Save for later";
  }
  const leaveDate = confirmDate ?? (
    <Button type="button" variant="quiet" size="sm" onClick={() => changeSkip(true)}>
      {dateAction()}
    </Button>
  );

  const sampleAnswer = jordan && fillable && !answeredAny && (
    <Button type="button" variant="quiet" size="sm" className={styles.quiet} onClick={() => {
      setAdding(true);
      setAnswer(0, JORDAN_RECHECK.answer);
      requestAnimationFrame(() => copyControl.current?.focus({ preventScroll: true }));
    }}>Try Jordan’s answer</Button>
  );

  const savedMessage = () => {
    if (declined && card.kind === "dates") return left ? "Reply saved." : "Reply saved. Your dates stay as written.";
    if (activity && answeredAny) return finished ? "Included in your edits." : left ? "Saved for later." : "Draft saved.";
    if (missing && !hasDetail && !left) return "Reply saved. Your original line stays as it is.";
    if (left && answeredAny) return "Original kept. Your answer is saved with this report.";
    if (review && !composed) return "Your answer is saved. The wording is still a draft.";
    if (left || finished) return "Kept with this report.";
    return answeredAny ? "Draft saved. It won’t appear in your finished edits until you keep it." : "Answer cleared.";
  };
  const saveStatus = saves && !pending && !tooLong && (!unsupported || removing) && kept !== "idle" && !(dirty && kept === "kept") && (
    <AnswerStatus status={kept} removing={removing} message={savedMessage()} onRetry={() => void saves.flushCard(index)} />
  );
  const removeOne = Boolean(placement || (pending && multiple));
  const compact = kept === "kept" || kept === "saving";
  const controls = ((card.kind !== "keep" && (offered || asks)) || pending || removing) && (
    <div className={styles.answer}>
      {!cadenceEnabled && card.question && <p className={styles.question} id={questionId}>{card.question}</p>}
      {offered && <>
        <p className={cadenceEnabled ? "riyp-type-label" : styles.wordingTitle}>One way to write it</p>
        <p data-testid="worklist-example" className={cn(styles.example, cadenceEnabled && "riyp-type-excerpt")}>{offered}</p>
        <div className={styles.tools}><CopySuggestion text={offered} /></div>
      </>}
      {fillable && !adding && <div className={styles.tools}>
        <Button type="button" variant="secondary" size="sm" data-testid="worklist-add"
          onClick={openDetail}>{activity ? "Add an activity" : "Add a detail"}</Button>
        {sampleAnswer}
        {card.kind === "dates" && leaveDate}
      </div>}
      {fillable && adding && dateHelp && <p className={styles.note} id={blankId}>
        {endDateCheck(card) ? "If there’s something you’d like to include, add it with the dates you remember."
          : "Use only the dates you know. You can keep the reason for a break private."}
      </p>}
      {asks && adding && !left && (!pending || placement) && (
        <p
          className={cn(styles.example, cadenceEnabled && (fillable ? styles.fields : "riyp-type-excerpt"))}
          data-testid="worklist-example"
          role={fillable ? "group" : undefined}
          aria-labelledby={fillable ? questionId : undefined}
          aria-describedby={fillable ? [dateHelp && blankId, showSaveHint && blankId + "-save"].filter(Boolean).join(" ") || undefined : undefined}
        >
          {segments.map((segment, i) => {
            if (segment.kind === "text") {
              if (dated || review || (cadenceEnabled && fillable)) return null;
              const previous = segments[i - 1];
              const text = previous?.kind === "blank" && fillable ? segment.text.replace(TRAILING_PUNCTUATION, "") : segment.text;
              return text ? <span key={i}>{text}</span> : null;
            }
            const answer = answers[segment.index] ?? "";
            const next = segments[i + 1];
            const trailing = next?.kind === "text" ? (next.text.match(TRAILING_PUNCTUATION)?.[0] ?? "") : "";
            if (!fillable) {
              return answer.trim()
                ? <span key={i} className={styles.blankFilled}>{answer.trim()}</span>
                : <span key={i} className={styles.blank} data-open="">[{segment.label}{pending ? ` ${segment.index + 1}` : ""}]</span>;
            }
            const name = !segment.label ? `Detail ${segment.index + 1}` : labels.indexOf(segment.label) === labels.lastIndexOf(segment.label)
              ? segment.label
              : `${segment.label}, blank ${segment.index + 1} of ${labels.length}`;
            const field = `${baseId}-blank-${segment.index}`;
            if (cadenceEnabled) {
              const phrase = prompts[segment.index];
              const repeat = labels.indexOf(segment.label) !== labels.lastIndexOf(segment.label);
              const contextual = repeat && phrase && phrase.length <= 80
                && prompts.indexOf(phrase) === prompts.lastIndexOf(phrase);
              const prompt = contextual ? phrase : name;
              const length = cleanAnswer(answer).length;
              const over = length > LINE_ANSWER_LIMITS.text;
              return (
                <span key={i} className={styles.rawAnswer}>
                  <label className={labels.length === 1 ? "sr-only" : "riyp-type-label"} htmlFor={field}>{prompt}</label>
                  <BlankArea id={field} label={dated ? "Activity and dates" : labels.length === 1 || repeat ? segment.label : ""}
                    onFocus={() => setActiveDetail(segment.index)}
                    hint={[dateHelp && blankId, showSaveHint && blankId + "-save"].filter(Boolean).join(" ")}
                    name={activity ? "Activity and dates" : contextual ? `${prompt} (${segment.label})` : name} value={answer}
                    onChange={(value) => setAnswer(segment.index, value)} />
                  {/* Keep the count in the field description. Only the limit
                      belongs in the live region as the reader trims their answer. */}
                  <span id={field + "-length"} className={over ? styles.note : "sr-only"}>
                    {over && <>{labels.length > 1 ? `Answer ${segment.index + 1} has` : "Your answer has"} {length} characters.{" "}</>}
                    <span role="status">{over && `Shorten it to ${LINE_ANSWER_LIMITS.text} so it fits.`}</span>
                  </span>
                </span>
              );
            }
            return (
              <span key={i} className={review ? styles.rawAnswer : undefined}>
                {review && <label className={styles.rawAnswerName} htmlFor={field}>{labels.length === 1 ? "Your answer" : name}</label>}
                <BlankField id={field} label={segment.label} name={name} value={answer} trailing={review ? "" : trailing}
                  onChange={(value) => setAnswer(segment.index, value)} />
              </span>
            );
          })}
        </p>
      )}
      {fillable && adding && showSaveHint && (
        <p className={styles.note} id={blankId + "-save"}>Answers save with this report as you type.</p>
      )}
      {!cadenceEnabled && tooLong && answers.map((answer, field) => {
        const length = cleanAnswer(answer).length;
        if (length <= LINE_ANSWER_LIMITS.text) return null;
        return (
          <p key={field} role="status" id={baseId + "-blank-" + field + "-length"} className={styles.note}>
            {labels.length > 1 ? `Answer ${field + 1} has` : "Your answer has"} {length} characters. Shorten it to {LINE_ANSWER_LIMITS.text} so it fits.
          </p>
        );
      })}
      {unsupported && (answeredAny || left) && <p role="status" className={styles.note}>
        This older suggestion can’t save every detail. Copy any wording you want to keep before you leave.
      </p>}
      {pending && (
        <div className={styles.note} data-testid="worklist-unplaced">
          {placement ? <p>You wrote “{placement.text}” last time. Where does it belong in this line?</p> : <>
            <p>{earlier ? "An earlier answer is saved for this note. The question has changed, so we’ve left it out of your edits."
              : "Your earlier reply stays out of your edits."}</p>
            <details key={unplaced.length}>
              <summary>View earlier answer</summary>
              <p>{pending.label} — {pending.text}</p>
              {answers.map((value, i) => value && <p key={labels[i] + i}>{labels[i]} — {value}</p>)}
              {(initial?.draftWording || initial?.line) && <p>{initial?.draftWording || initial?.line}</p>}
            </details>
          </>}
          {otherReplies.length > 0 && <details>
            <summary>View other replies</summary>
            {otherReplies.map(({ label, text }, i) => <p key={i}>{label} — {text}</p>)}
          </details>}
          {resolving && <p role="status">Your changes stay in this tab until you place or remove the remaining replies.</p>}
          {removeOne && <div className={styles.tools}>
            {placement && labels.map((label, i) => cleanAnswer(label) === placement.label && !answers[i] && (
              <Button key={i} type="button" variant="secondary" size="sm" onClick={() => resolveAnswer(i)}>
                Use in blank {i + 1}
              </Button>
            ))}
            <Button type="button" ref={pendingAction} variant="quiet" size="sm" onClick={() => setConfirmRemoval(true)}>
              {placement ? "Remove this answer" : "Remove earlier reply"}
            </Button>
          </div>}
        </div>
      )}
      {asks && !pending && (adding || left) && (
        left ? (
          <div className={styles.aside} data-testid="worklist-left">
            <p id={leftId} className={styles.note}>{declined && card.kind === "dates" ? "Your dates stay as written."
              : answeredAny ? "We’ll keep the original. Your answer is here if you want to come back to it."
              : card.kind === "upgrade" ? "We’ll leave the original line as it is."
              : card.kind === "dates" ? "You can leave the dates as they are."
              : wording.leftBlank}</p>
            <div className={styles.tools}>
              <Button ref={reopen} type="button" variant="quiet" size="sm" className={styles.quiet} aria-describedby={leftId} onClick={() => changeSkip(false)}>
                {answeredAny ? "Revisit my answer" : activity ? "Add an activity" : card.kind === "upgrade" ? "Revisit this suggestion" : "Add an answer"}
              </Button>
              {(card.kind === "dates" || !hasDetail) && keepLink}
            </div>
          </div>
        ) : (
          <>
            {!dirty && help && !tooLong && !composed && !review && <p className={styles.note} role="status">{help}</p>}
            {((!compare && (partial || review)) || adjusting || dirty) && (
              <WordingReview draft={prepared?.draft ?? null} optional={partial} start={draftStart} multipleAnswers={labels.length > 1}
                working={working} onChange={setWorking} onClose={adjusting ? closeWording : undefined}
                accepted={composed} onAccept={(line) => edit(answers, false, line)} />
            )}
            {!dirty && !adjusting && <div className={styles.tools}>
              {sampleAnswer}
              {composed && !original && (
                <Button ref={copyControl} type="button" variant={cadenceEnabled ? "primary" : "secondary"} size={cadenceEnabled ? "lg" : "sm"} onClick={handleCopy} aria-busy={copying || undefined} data-testid="worklist-copy">
                  <ActionFeedback state={copying ? "pending" : copied.active ? "success" : "idle"} states={{
                    idle: { label: !approved ? "Copy and keep" : cadenceEnabled ? "Copy your edit" : "Copy the line", icon: <Copy className="size-4" /> },
                    pending: { label: "Copying", icon: <CircleNotch className="size-4 motion-safe:animate-spin" /> },
                    success: { label: "Copied", icon: <Check className="size-4" weight="bold" /> },
                  }} />
                </Button>
              )}
              {composed && !original && !approved && (
                <Button type="button" variant="quiet" size="sm" data-testid="worklist-use" onClick={() => {
                  edit(answers, false, edited, true);
                  requestAnimationFrame(() => copyControl.current?.focus({ preventScroll: true }));
                }}>Keep this line</Button>
              )}
              {(!compare || original) && !copying && !tooLong && !unsupported && (card.kind === "dates" ? leaveDate :
                <Button type="button" variant={original ? "secondary" : "quiet"} size="sm"
                  className={original ? undefined : styles.quiet} onClick={() => changeSkip(true)}>
                  {card.kind === "upgrade" ? UPGRADE_LEAVE_LABEL : answeredAny ? "Keep the original" : "I don't know yet"}
                </Button>
              )}
              {finished && cadenceEnabled && <Button asChild variant="quiet" size="sm"><a href="#section-finished">View my edits</a></Button>}
              {showStrength || (confirmDate ? null : nextNote)}
            </div>}
            {tooLong || unsupported || (missing && !hasDetail) ? null : answeredAny && isSample ? (
              <p className={styles.note}>This is a sample. Copy any wording you want to keep before you leave.</p>
            ) : answeredAny && kept === "idle" ? (
              <p className={styles.note}>
                {composed && !dirty && !sameActivity && <>{wording.factsNote}{" "}</>}
                Your answers stay in this tab until you save the report.
              </p>
            ) : composed && !dirty && !sameActivity ? <p className={styles.note}>{wording.factsNote}</p> : null}
            {copyError && <p role="status" className={styles.note}>Couldn&apos;t copy. Select the text and copy it yourself.</p>}
          </>
        )
      )}
      {removing && kept === "idle" && <p className={styles.note} role="status">Removed from this note.</p>}
      {canRemove && !removeOne ? (
        <div className={compact ? cn(styles.tools, styles.replyStatus) : undefined}>
          {saveStatus}
          <Button type="button" ref={removeButton} variant="quiet" size="sm" className={styles.quiet}
            onClick={() => setConfirmRemoval(true)}>{multiple ? "Remove answers" : "Remove answer"}</Button>
        </div>
      ) : saveStatus}
      {confirmRemoval && (
        <ConfirmModal
          isOpen
          onClose={() => {
            setConfirmRemoval(false);
            requestAnimationFrame(() => (removeOne ? pendingAction : removeButton).current?.focus());
          }}
          onConfirm={() => {
            setConfirmRemoval(false);
            if (removeOne) resolveAnswer();
            else removeAnswer();
          }}
          title={!removeOne && multiple ? "Remove all answers for this note?" : "Remove this answer?"}
          description={removeOne
            ? "This removes the answer shown above. Your other answers stay the same."
            : multiple
              ? "This removes your answers and wording for this note. Your other notes stay the same."
              : "This removes your answer and any wording you kept for this note. Your other notes stay the same."}
          confirmText="Remove"
          variant="destructive"
        />
      )}
    </div>
  );

  return (
    <li id={`section-card-${index + 1}`} tabIndex={card.kind === "keep" ? -1 : undefined} className={styles.card} data-kind={card.kind} data-state={state} data-sample={isSample || undefined} data-ghost-above={around.above ? "" : undefined} data-testid="worklist-card">
      {cadenceEnabled ? (
        <CadenceNote
          card={card}
          cue={card.kind === "line" ? featuredCue ?? noteCue(card) : null}
          position={position}
          context={around}
          questionId={questionId}
          writing={fillable && adding}
          edit={sameActivity ? null : composed}
          editLabel={approved ? "Your edit" : "Draft"}
          comparison={compare ? {
            original, select: setOriginal,
            action: !original && !dirty && !adjusting && !copying && (
              <Button type="button" variant="quiet" size="sm" onClick={adjustWording}>Edit wording</Button>
            ),
          } : undefined}
          details={details}
          active={activeDetail}
          dateSetAside={left && activity}
        >
          {controls}
        </CadenceNote>
      ) : (
        <>
          {/* The margin: where the line sits on the page, and how far along the list this is. */}
          <div className={styles.margin}>
            <p className={styles.where}>
              {card.kind === "keep" && <Check className={styles.keepTick} weight="bold" aria-hidden="true" />}
              {cardLabel(card)}
            </p>
            {position && <p className={styles.whereQuiet}>{position}</p>}
            {card.kind === "keep" && cards.some((other) => other.kind !== "keep") && <p className={styles.whereQuiet}>{KEEP_SECONDARY_LABEL}</p>}
            {state === "filled" && <p className={styles.filled}><Check className="size-3.5" weight="bold" aria-hidden="true" />Filled in</p>}
          </div>

          {/* The line as written: the site's clipping, the neighbours fading off the cut edges, the marker across it
              (the keep entry's line carries no marker: nothing on it needs work). A structural item is the recruiter's
              statement about the page. */}
          <div className={styles.evidence}>
            {quoted ? (
              <Paper kind="strip" className={styles.strip}>
                {around.above && <p className={cn(clip.ghost, clip.ghostTop)} aria-hidden="true">{around.above}</p>}
                <blockquote ref={lineRef} className={styles.quote}>
                  {card.kind !== "line"
                    ? card.line
                    : <span className={cn(styles.mark, seen && styles.markOn)}>{card.line}</span>}
                </blockquote>
                {around.below && <p className={cn(clip.ghost, clip.ghostBottom)} aria-hidden="true">{around.below}</p>}
              </Paper>
            ) : (
              <p className={styles.statement}>{card.line}</p>
            )}
          </div>

          {/* What a recruiter can't tell: the pen's note, as marginalia. */}
          <p className={styles.cannot}>{card.cannot_tell}</p>
          {controls}
        </>
      )}
    </li>
  );
}
