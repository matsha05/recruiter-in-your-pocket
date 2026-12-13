// Back and Forward can unmount an editor without firing beforeunload.
// The app shell sees the push into a report before its editor exists.
type HistoryStep = { from: string; to: string };
type HistoryEvent = Event & {
  navigationType: "traverse" | "replace" | "push" | "reload";
  destination: { sameDocument: boolean; url: string | null };
};

export function guardReportHistory(hasPendingAnswers: () => boolean) {
  const navigation = (window as Window & {
    navigation?: EventTarget & { currentEntry?: { url: string | null } };
  }).navigation;
  if (!navigation) return;

  // Never create dummy history entries. Only the last step observed in this
  // document can establish direction. No resume text or browser storage.
  let step: HistoryStep | null = null;
  let returning: string | null = null;
  let restore: AbortController | undefined;

  function stayOnReport(origin: string, target: string, back: boolean) {
    // Some WebKit versions update the internal history index even on
    // preventDefault(). In that case, consume the two matching popstates
    // before Next sees them and undo only the known one-step traversal.
    const controller = new AbortController();
    restore = controller;
    const options = { capture: true, once: true, signal: controller.signal };
    const timeout = window.setTimeout(() => controller.abort(), 2000);
    controller.signal.addEventListener("abort", () => {
      clearTimeout(timeout);
      returning = null;
      restore = undefined;
    }, { once: true });
    window.addEventListener("popstate", event => {
      if (location.href !== target) return controller.abort();
      event.stopImmediatePropagation();
      returning = origin;
      window.addEventListener("popstate", resumed => {
        if (location.href === origin) resumed.stopImmediatePropagation();
        controller.abort();
      }, options);
      history.go(back ? 1 : -1);
    }, options);
  }

  const onNavigate = (event: Event) => {
    const { navigationType, destination } = event as HistoryEvent;
    const from = location.href;
    const to = destination.url;
    if (returning && navigationType === "traverse" && returning === to) return;
    restore?.abort();
    if (!to || event.defaultPrevented) return;
    if (navigationType === "push") {
      step = destination.sameDocument && from !== to ? { from, to } : null;
      return;
    }
    if (navigationType === "replace") {
      if (step?.to === from) step.to = to;
      else if (step?.from === from) step.from = to;
      else step = null;
      return;
    }
    if (navigationType !== "traverse" || !destination.sameDocument || !event.cancelable) return;
    const back = step?.to === from && step.from === to;
    const forward = step?.from === from && step.to === to;
    const next = new URL(to);
    if (next.pathname === location.pathname && next.search === location.search) return;
    if (!hasPendingAnswers() || window.confirm("Leave this report? You may lose your latest edits.")) {
      if (!back && !forward) step = null;
      return;
    }

    const current = navigation.currentEntry?.url;
    if ((back || forward) && current !== from) stayOnReport(from, to, back);
    else event.preventDefault();
  };
  navigation.addEventListener("navigate", onNavigate);
  return () => {
    restore?.abort();
    navigation.removeEventListener("navigate", onNavigate);
  };
}
