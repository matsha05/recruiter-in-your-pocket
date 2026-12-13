import { useState } from "react";
import { Check, CircleNotch, Copy } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { ActionFeedback } from "@/components/ui/action-feedback";
import { useTransientFeedback } from "@/hooks/use-transient-feedback";
import styles from "./Worklist.module.css";

/** A suggestion is already part of the report. Copying it doesn't create
 * an answer, mark a question complete or change the original document. */
export function CopySuggestion({ text, compact = false }: { text: string; compact?: boolean }) {
  const [copying, setCopying] = useState(false);
  const [failed, setFailed] = useState(false);
  const copied = useTransientFeedback();

  async function copy() {
    if (copying) return;
    setCopying(true);
    setFailed(false);
    try {
      await navigator.clipboard.writeText(text);
      copied.trigger();
    } catch {
      setFailed(true);
    } finally {
      setCopying(false);
    }
  }
  return (
    <>
      <Button type="button" size={compact ? "sm" : "lg"} variant={compact ? "quiet" : "primary"} onClick={copy} aria-busy={copying || undefined} data-testid="copy-suggestion">
        <ActionFeedback state={copying ? "pending" : copied.active ? "success" : "idle"} states={{
          idle: { label: compact ? <>Copy<span className="sr-only"> suggestion</span></> : "Copy suggestion", icon: <Copy className="size-4" /> },
          pending: { label: "Copying", icon: <CircleNotch className="size-4 motion-safe:animate-spin" /> },
          success: { label: "Copied", icon: <Check className="size-4" weight="bold" /> },
        }} />
      </Button>
      {failed && <p className={styles.note} role="status">Your browser couldn’t copy it. Select the suggestion and choose Copy.</p>}
    </>
  );
}
