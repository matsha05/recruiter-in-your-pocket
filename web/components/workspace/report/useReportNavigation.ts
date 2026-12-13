"use client";

import * as React from "react";

type ReportSection = { id: string };

function getScrollContainer(element: HTMLElement) {
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
        if (/(auto|scroll|overlay)/.test(getComputedStyle(parent).overflowY) && parent.scrollHeight > parent.clientHeight) {
            return parent;
        }
    }
    return (document.scrollingElement || document.documentElement) as HTMLElement;
}

/**
 * Where the section tabs end once they are stuck. Before the page scrolls, sticky tabs sit lower in the
 * flow, so measuring them then would aim every jump short of where the tabs end up.
 */
function getNavigationBottom(nav: HTMLElement | null, containerTop: number) {
    const bar = nav?.closest("[data-report-navigation]");
    if (!bar) return containerTop;
    const style = getComputedStyle(bar);
    if (style.position === "sticky" || style.position === "fixed") {
        const stuckTop = (style.position === "fixed" ? 0 : containerTop) + (Number.parseFloat(style.top) || 0);
        return stuckTop + bar.getBoundingClientRect().height;
    }
    return bar.getBoundingClientRect().bottom;
}

function getReadingLine(section: HTMLElement, nav: HTMLElement | null, container: HTMLElement) {
    const containerTop = container === document.scrollingElement ? 0 : container.getBoundingClientRect().top;
    const navigationBottom = getNavigationBottom(nav, containerTop);
    const sectionMargin = Number.parseFloat(getComputedStyle(section).scrollMarginTop) || 0;
    return Math.max(navigationBottom, containerTop + sectionMargin);
}

// A browser can consider a control visible even when it's behind the fixed
// header. Move only as far as necessary to expose it and its focus outline.
function revealFocus(target: HTMLElement, nav: HTMLElement | null) {
    if (target !== document.activeElement || !target.matches(":focus-visible")) return;
    const container = getScrollContainer(target);
    const start = container === document.scrollingElement ? 0 : container.getBoundingClientRect().top;
    // Reserve the full ring even on the first frame of a focus transition.
    const gap = Number.parseFloat(getComputedStyle(target).getPropertyValue("--riyp-space-label")) || 0;
    const top = Math.max(start, getNavigationBottom(nav, start)) + gap;
    const bottom = Math.min(window.innerHeight, start + container.clientHeight) - gap;
    const rect = target.getBoundingClientRect();
    if (rect.top < top || rect.bottom > bottom) {
        // For a tall text field keep its start in view.
        const alignStart = rect.top < top || rect.height > bottom - top;
        container.scrollBy({ top: alignStart ? rect.top - top : rect.bottom - bottom, behavior: "instant" });
    }
}

/**
 * `instant` is for landing on a section when the page opens. A smooth scroll that starts while the page is
 * still settling can be cancelled: Framer Motion puts the window back where it measured it whenever an
 * animation measures layout, such as the pass notice's height.
 */
export function scrollToReportSection(id: string, nav: HTMLElement | null, options: { instant?: boolean } = {}) {
    const element = document.getElementById(id);
    if (!element) return false;
    const container = getScrollContainer(element);
    const top = container.scrollTop + element.getBoundingClientRect().top - getReadingLine(element, nav, container);
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    container.scrollTo({ top, behavior: options.instant || reducedMotion ? "instant" : "smooth" });
    return true;
}

function focusSection(id: string) {
    const heading = document.getElementById(id)?.querySelector<HTMLElement>("h1, h2");
    if (!heading) return;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
}

/** Keep the selected report section aligned with the actual reading position. */
export function useReportNavigation(items: readonly ReportSection[], refreshKey?: string, followFocus = false) {
    const [selectedId, setSelectedId] = React.useState(items[0]?.id || "");
    const navRef = React.useRef<HTMLElement | null>(null);
    const buttonRefs = React.useRef<Record<string, HTMLButtonElement | null>>({});
    // The section the reader last jumped to. At the end of the page the last sections can't scroll up to
    // the reading line, so the jump target (or the last section in view) is current there.
    const jumpTarget = React.useRef<string | null>(null);

    // My reports links to the notes before the asynchronous report exists.
    // Handle arrival once. Later edits, scrolling and Back within the report
    // should leave the reader in control of focus and the phone keyboard.
    React.useEffect(() => {
        const hash = window.location.hash;
        if (hash !== "#section-fixes" && hash !== "#section-finished" && !/^#section-card-[1-9]\d*$/u.test(hash)) return;
        const section = document.getElementById("section-fixes");
        if (!section || (!followFocus && !section.querySelector('[id^="section-card-"]'))) return;
        const frame = requestAnimationFrame(() => {
            if (window.location.hash !== hash) return;
            if (document.activeElement && document.activeElement !== document.body &&
                document.activeElement.id !== hash.slice(1)) return;
            // The report and its saved answers arrive together. If the edits were
            // cleared since My reports loaded, fall back to the notes heading.
            const finished = hash === "#section-finished" ? document.getElementById("section-finished") : null;
            const card = hash.startsWith("#section-card-") ? document.getElementById(hash.slice(1)) : null;
            if (card && !section.contains(card)) return;
            const add = card?.querySelector<HTMLButtonElement>('[data-testid="worklist-add"]');
            const question = card?.querySelector<HTMLElement>('[id$="-question"]');
            const target = finished ?? (card && (question || add) ? card : section);
            if (!scrollToReportSection(target.id, navRef.current, { instant: true })) return;
            jumpTarget.current = section.id;
            if (finished) return finished.focus({ preventScroll: true });
            if (add) return add.focus();
            if (!question) return focusSection(section.id);
            // The quoted line can take up a whole phone screen. Keep the question
            // readable even there, then let Tab move to its first editable field.
            if (question.getBoundingClientRect().bottom > window.innerHeight) {
                scrollToReportSection(question.id, navRef.current, { instant: true });
            }
            question.tabIndex = -1;
            question.focus({ preventScroll: true });
        });
        return () => cancelAnimationFrame(frame);
    }, [followFocus]);


    React.useEffect(() => {
        const sections = items
            .map((item) => document.getElementById(item.id))
            .filter((section): section is HTMLElement => Boolean(section));
        if (!sections.length) return;

        const report = followFocus ? sections[0].closest("article") : null;
        let focusFrame = 0;
        const onFocus = (event: FocusEvent) => {
            const target = event.target;
            if (!(target instanceof HTMLElement)) return;
            cancelAnimationFrame(focusFrame);
            focusFrame = requestAnimationFrame(() => revealFocus(target, navRef.current));
        };
        report?.addEventListener("focusin", onFocus);
        let frame = 0;
        const updateCurrentSection = () => {
            frame = 0;
            const container = getScrollContainer(sections[0]);
            let current = sections[0];
            for (const section of sections) {
                // Track section starts, including sections taller than the viewport.
                if (section.getBoundingClientRect().top <= getReadingLine(section, navRef.current, container) + 1) {
                    current = section;
                }
            }
            const viewportBottom = container === document.scrollingElement ? window.innerHeight : container.getBoundingClientRect().bottom;
            const atEnd = container.scrollTop + container.clientHeight >= container.scrollHeight - 2 && container.scrollTop > 0;
            if (atEnd) {
                const inView = sections.filter((section) => section.getBoundingClientRect().top < viewportBottom - 24);
                const target = inView.find((section) => section.id === jumpTarget.current);
                current = target || inView.at(-1) || current;
            } else {
                jumpTarget.current = null;
            }
            setSelectedId(current.id);
        };
        const scheduleUpdate = () => {
            if (!frame) frame = requestAnimationFrame(updateCurrentSection);
        };
        window.addEventListener("scroll", scheduleUpdate, { capture: true, passive: true });
        window.addEventListener("resize", scheduleUpdate);
        const resizeObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(scheduleUpdate);
        sections.forEach((section) => resizeObserver?.observe(section));
        if (navRef.current) resizeObserver?.observe(navRef.current);
        scheduleUpdate();
        return () => {
            cancelAnimationFrame(focusFrame);
            report?.removeEventListener("focusin", onFocus);
            cancelAnimationFrame(frame);
            window.removeEventListener("scroll", scheduleUpdate, true);
            window.removeEventListener("resize", scheduleUpdate);
            resizeObserver?.disconnect();
        };
    }, [items, refreshKey, followFocus]);

    React.useEffect(() => {
        const nav = navRef.current;
        const button = buttonRefs.current[selectedId];
        if (!nav || !button || nav.scrollWidth <= nav.clientWidth) return;

        // offsetLeft depends on the offset parent; rects also work for nested strips.
        const targetLeft = nav.scrollLeft + button.getBoundingClientRect().left - nav.getBoundingClientRect().left
            - (nav.clientWidth - button.clientWidth) / 2;
        const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        nav.scrollTo({ left: Math.max(0, targetLeft), behavior: reducedMotion ? "instant" : "smooth" });
    }, [selectedId]);

    const handleScroll = (id: string, keyboard = false) => {
        jumpTarget.current = id;
        // Keyboard and assistive activation should resume reading in the chosen
        // section. Finish the jump before focusing so the next Tab starts there.
        const focusHeading = followFocus && keyboard;
        scrollToReportSection(id, navRef.current, { instant: focusHeading });
        if (focusHeading) focusSection(id);
    };

    return { selectedId, navRef, buttonRefs, handleScroll };
}
