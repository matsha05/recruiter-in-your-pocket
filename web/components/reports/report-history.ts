// Back and Forward can unmount an editor without firing beforeunload.
// The app shell sees the push into a report before its editor exists.
const MAX_VISITS = 32;
type HistoryEvent = Event & {
  navigationType: "traverse" | "replace" | "push" | "reload";
  destination: { sameDocument: boolean; url: string | null };
};

export function guardReportHistory(hasPendingAnswers: () => boolean) {
  const navigation = (window as Window & {
    navigation?: EventTarget & { currentEntry?: { url: string | null } };
  }).navigation;
  if (!navigation) return;

  // A report reopened with Back can still have a workspace behind it.
  // Remember only recent URLs in this document, never drafts or history.state.
  let visits = [location.href];
  let cursor = 0;
  let returning: string | null = null;
  let restore: AbortController | undefined;

  function resetVisits(url: string) {
    visits = [url];
    cursor = 0;
  }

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
    if (!to || event.defaultPrevented || !destination.sameDocument) return;
    if (visits[cursor] !== from) resetVisits(from);
    if (navigationType === "push") {
      visits.length = cursor + 1;
      visits.push(to);
      if (visits.length > MAX_VISITS) visits.shift();
      cursor = visits.length - 1;
      return;
    }
    if (navigationType === "replace") {
      visits[cursor] = to;
      return;
    }
    if (navigationType !== "traverse") return;
    const back = visits[cursor - 1] === to;
    const forward = visits[cursor + 1] === to;
    // Identical neighbors or an unknown jump cannot establish direction.
    const adjacent = back !== forward;
    const next = new URL(to);
    const leaving = next.pathname !== location.pathname || next.search !== location.search;
    if (!event.cancelable || !leaving || !hasPendingAnswers()
      || window.confirm("Leave this report? You may lose your latest edits.")) {
      if (adjacent) cursor += back ? -1 : 1;
      else resetVisits(to);
      return;
    }

    const current = navigation.currentEntry?.url;
    if (adjacent && current !== from) stayOnReport(from, to, back);
    else event.preventDefault();
  };
  navigation.addEventListener("navigate", onNavigate);
  return () => {
    restore?.abort();
    navigation.removeEventListener("navigate", onNavigate);
  };
}
