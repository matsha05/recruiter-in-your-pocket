"use client";

import Link from "next/link";
import { createPortal } from "react-dom";
import { useEffect, useState } from "react";
import { ArrowRight } from "@phosphor-icons/react";
import { useAuth } from "@/components/providers/AuthProvider";
import { cadenceEnabled } from "@/lib/launch/flags";
import { reportEntry } from "@/lib/marketing/report-entry";
import { Button } from "@/components/ui/button";
import styles from "./MobileReportCTA.module.css";

export function MobileReportCTA() {
  const { user, isLoading, identityUnavailable } = useAuth();
  const entry = cadenceEnabled || isLoading || identityUnavailable ? reportEntry(user, isLoading || identityUnavailable) : { href: "/workspace", label: "Get your free report" };
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const hero = document.querySelector(cadenceEnabled ? "#review" : '[data-testid="landing-primary-cta"]');
    const otherActions = [...document.querySelectorAll(cadenceEnabled
      ? 'a[data-analytics-cta][href^="/workspace"], [data-analytics-cta="example_sample"], footer'
      : 'a[data-analytics-cta][href="/workspace"], footer')];
    if (!hero || typeof IntersectionObserver === "undefined") return;
    const update = () => {
      const onScreen = otherActions.some(element => {
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.bottom > 0 && rect.top < innerHeight;
      });
      setVisible(innerWidth <= 700 && hero.getBoundingClientRect().bottom < 0 && !onScreen);
    };
    const observer = new IntersectionObserver(update);
    [hero, ...otherActions].forEach(element => observer.observe(element));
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
