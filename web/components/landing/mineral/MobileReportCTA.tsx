"use client";

import Link from "next/link";
import { createPortal } from "react-dom";
import { useEffect, useState } from "react";
import { ArrowRight } from "@phosphor-icons/react";
import { useAuth } from "@/components/providers/AuthProvider";
import { cadenceEnabled } from "@/lib/launch/flags";
import { reportOffer } from "@/lib/marketing/report-entry";
import { Button } from "@/components/ui/button";
import styles from "./MobileReportCTA.module.css";

export function MobileReportCTA() {
  const { user, isLoading, identityUnavailable } = useAuth();
  const entry = reportOffer(user, isLoading || identityUnavailable);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const hero = document.querySelector(cadenceEnabled ? "#review" : '[data-testid="landing-primary-cta"]');
    // The same offer can switch from /workspace to /reports after account lookup.
    const actions = 'a[data-analytics-cta="hero_report"], a[data-analytics-cta="closing_report"], footer';
    const blockers = [...document.querySelectorAll(cadenceEnabled
      ? actions + ', [data-sample-advice], [data-analytics-cta="example_sample"]'
      : actions)];
    if (!hero || typeof IntersectionObserver === "undefined") return;
    const update = () => {
      const onScreen = blockers.some(element => {
        const rect = element.getBoundingClientRect();
        if (!rect.width || rect.bottom <= 0) return false;
        // Longer samples can push their link below the fold. Yield once half
        // the advice is in view, keeping the free action earlier on short phones.
        return element.hasAttribute("data-sample-advice")
          ? rect.top + rect.height / 2 <= innerHeight
          : rect.top < innerHeight;
      });
      setVisible(innerWidth <= 700 && hero.getBoundingClientRect().bottom < 0 && !onScreen);
    };
    const observer = new IntersectionObserver(update, cadenceEnabled ? { threshold: [0, 0.5] } : undefined);
    [hero, ...blockers].forEach(element => observer.observe(element));
    window.addEventListener("resize", update);
    update();
    return () => { observer.disconnect(); window.removeEventListener("resize", update); };
  }, []);
  if (!visible) return null;
  // A portal keeps the fixed action outside animated page containers.
  return createPortal(
    <nav className={styles.rail} aria-label={entry.label} data-testid="mobile-report-cta">
      <Button asChild className="w-full">
        <Link href={entry.href} data-analytics-cta="mobile_sticky_report">{entry.label} <ArrowRight aria-hidden="true" /></Link>
      </Button>
    </nav>, document.body,
  );
}
