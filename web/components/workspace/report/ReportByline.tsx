import type { SamplePersonValue } from "./SamplePerson";
import Link from "next/link";
import { CaretDown } from "@phosphor-icons/react";
import styles from "@/components/layout/ReportLayout.module.css";

export function ReportByline({ sample, isSample, title, role, readTime }: {
  sample: SamplePersonValue;
  isSample: boolean;
  title: string;
  role: string | null;
  readTime: string | null;
}) {
  const person = isSample ? `Sample report · ${sample.person} is fictional` : title;
  return (
    <>
      {isSample && sample.samples.length > 1 ? (
        <details className={styles.sampleMenu}>
          <summary className="riyp-type-navigation">
            <span>{person}</span> <CaretDown aria-hidden="true" />
            <span className="sr-only">Choose a sample report</span>
          </summary>
          <nav aria-label="Sample reports" className={`${styles.sampleList} riyp-type-navigation`} data-testid="sample-switcher">
            {sample.samples.map(other => other.current
              ? <span key={other.href} aria-current="page">{other.label}</span>
              : <Link key={other.href} href={other.href}>{other.label}</Link>)}
          </nav>
        </details>
      ) : (
        <p className="riyp-type-navigation">{person}</p>
      )}
      {!isSample && (role || readTime) && <p className={`${styles.detail} riyp-type-caption`}>{[role, readTime].filter(Boolean).join(" · ")}</p>}
    </>
  );
}
