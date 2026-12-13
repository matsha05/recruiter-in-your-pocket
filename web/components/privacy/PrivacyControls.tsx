"use client";

import { useReportLinkCapture } from "@/components/reports/report-exit-guard";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createPortal } from "react-dom";
import { cadenceEnabled } from "@/lib/launch/flags";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { getAnalyticsConsent, PRIVACY_OPEN_EVENT, setAnalyticsConsent, subscribeAnalyticsConsent, type AnalyticsChoice } from "@/lib/analyticsConsent";
import { Button } from "@/components/ui/button";
import styles from "./PrivacyControls.module.css";

export function PrivacyControls() {
  const pathname = usePathname();
  const onClickCapture = useReportLinkCapture();
  const slot = cadenceEnabled ? ({
    "/": "landing-privacy",
    "/research": "research-privacy",
    "/pricing": "pricing-privacy",
  } as Record<string, string>)[pathname] : null;
  const [placement, setPlacement] = useState<HTMLElement | null>(null);
  useEffect(() => {
    // The first visit offers the same two choices just below the example.
    // A deliberate request from the footer always opens at the reader's current position.
    setPlacement(slot ? document.getElementById(slot) : null);
  }, [slot]);
  const consent = useSyncExternalStore(subscribeAnalyticsConsent, getAnalyticsConsent, () => "unknown" as const);
  const [ready, setReady] = useState(false);
  const [reopened, setReopened] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const insert = !reopened && placement?.id === slot ? placement : null;
  // Keep the choice in the reading order, clear of uploads and editing controls.
  const inline = Boolean(insert) || (cadenceEnabled && !reopened &&
    (pathname === "/workspace" || pathname?.startsWith("/sample-report") || pathname?.startsWith("/reports/")));
  const visible = ready && (consent === "unknown" || reopened);
  useEffect(() => {
    setReady(true);
    const open = () => { trigger.current = document.activeElement as HTMLElement; setReopened(true); };
    window.addEventListener(PRIVACY_OPEN_EVENT, open);
    return () => window.removeEventListener(PRIVACY_OPEN_EVENT, open);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.privacyPanelOpen = String(visible);
    if (reopened) heading.current?.focus();
    return () => { delete document.documentElement.dataset.privacyPanelOpen; };
  }, [visible, reopened]);
  useEffect(() => {
    const element = panel.current;
    if (!visible || !element || inline) return;
    // The card's height plus its gap from the bottom edge: the room globals.css leaves under the page.
    const root = document.documentElement;
    const measure = () => root.style.setProperty("--privacy-panel-space", `${Math.ceil(window.innerHeight - element.getBoundingClientRect().top)}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
      root.style.removeProperty("--privacy-panel-space");
    };
  }, [visible, inline]);
  const close = () => { setReopened(false); trigger.current?.focus({ preventScroll: true }); };
  const choose = (choice: AnalyticsChoice) => { setAnalyticsConsent(choice); close(); };
  if (!visible) return null;
  const choices = (
    <section data-inline={inline ? "" : undefined} ref={panel} className={styles.panel} role="region" aria-labelledby="privacy-choices-title" data-testid="privacy-panel">
      {/* One line (Matt, Nov 2, 2026): essential storage needs no consent, so the only choice is optional
          analytics (Mixpanel), and the resume text never goes to it. The heading names the region for
          assistive technology and takes focus when the card is reopened from the footer. */}
      <h2 id="privacy-choices-title" ref={heading} tabIndex={-1} className="sr-only">Your privacy choices</h2>
      <p className={styles.line}>
        Optional analytics only, if you allow it. Your resume text never goes to analytics. <Link href="/privacy" onClickCapture={onClickCapture} className={styles.inlineLink}>Privacy</Link>
      </p>
      {consent === "blocked" ? <p className={styles.line}>Your browser asks us not to track. Optional analytics stays off.</p> : <div className={styles.actions}>
        <Button type="button" variant="secondary" size="sm" onClick={() => choose("declined")}>Decline<span className="sr-only"> analytics</span></Button>
        <Button type="button" variant="secondary" size="sm" onClick={() => choose("accepted")}>Allow<span className="sr-only"> analytics</span></Button>
      </div>}
      {reopened && <div className={styles.links}>
        <button type="button" className="focus-ring riyp-link-quiet" onClick={close}>Close</button>
      </div>}
    </section>
  );
  return insert ? createPortal(choices, insert) : choices;
}
