import { expect, test, type Page, type Route } from "@playwright/test";
import path from "node:path";
import { createRequire } from "node:module";
import { ResumeFeedbackResponseSchema } from "../../lib/validation/schemas";
import { cadenceEnabled } from "../../lib/launch/flags";
import { lineProgress } from "../../lib/reports/report-history";
import { mergeLineAnswers } from "../../lib/reports/line-answers";
import { worklistPatch } from "../../lib/reports/worklist-saves";
import sample from "../../public/sample-report.json";
import careerBreak from "../../public/sample-reports/career-break.json";
import { schemaValidReport } from "../helpers/report-fidelity-fixture";
import { registerActionFailureCases } from "../helpers/action-failure-cases";

const WEB_ROOT = path.resolve(__dirname, "../..");
const requireExtension = createRequire(path.resolve(WEB_ROOT, "../extension/package.json"));
const { build } = requireExtension("esbuild");
interface HarnessPlugin {
  onResolve(options: { filter: RegExp }, callback: (args: { path: string }) => { path: string; namespace: string } | undefined): void;
  onLoad(options: { filter: RegExp; namespace: string }, callback: (args: { path: string }) => { contents: string; loader: string; resolveDir: string }): void;
}
const ORIGIN = process.env.PLAYWRIGHT_TEST_BASE_URL || "http://127.0.0.1:3100";
const RESUME_TEXT = "Alex Rivera\nProgram Manager\nLed cross-functional launches with product, operations, and support teams. Built review cadences and improved launch checklists. Coordinated stakeholder updates and clarified ownership across teams.";
const UPLOADED_TEXT = `${RESUME_TEXT}\nBuilt customer workflows in HubSpot for 120 customers.`;
const REPORT = ResumeFeedbackResponseSchema.parse(schemaValidReport);
const SAVED_REPORT_ID = "22222222-2222-4222-8222-222222222222";
const JOB = {
  id: "11111111-1111-4111-8111-111111111111",
  title: "Saved program manager role",
  company: "Company A",
  jobDescription: "Lead cross-functional programs, coordinate launches, improve operations, and communicate progress to stakeholders.",
};
let harnessScript = "";
let harnessStyles = "";

async function buildWorkspaceHarness() {
  const mocks: Record<string, string> = {
    "next/link": `import React from "react";
      export default function Link({href, children, ...props}) { return <a href={href} {...props}>{children}</a>; }`,
    "next/navigation": `import {useMemo, useSyncExternalStore} from "react";
      const subscribe = (callback) => { window.addEventListener("popstate", callback); return () => window.removeEventListener("popstate", callback); };
      const snapshot = () => window.location.pathname + window.location.search;
      const navigate = (href, method) => { window.history[method](null, "", href); window.dispatchEvent(new PopStateEvent("popstate")); };
      const router = { push: (href) => navigate(href, "pushState"), replace: (href) => navigate(href, "replaceState"), refresh() {} };
      export function useRouter() { return router; }
      export function usePathname() { return useSyncExternalStore(subscribe, snapshot).split("?")[0]; }
      export function useSearchParams() {
        const location = useSyncExternalStore(subscribe, snapshot);
        return useMemo(() => new URLSearchParams(location.split("?")[1] || ""), [location]);
      }`,
    "@/components/providers/AuthProvider": `import {useSyncExternalStore} from "react";
      const refreshUser = async () => {};
      let account = {user: JSON.parse(sessionStorage.getItem("workspace-harness-user") || "null"), isLoading: false, refreshUser};
      window.addEventListener("workspace-harness-auth", event => { account = {...account, ...event.detail}; });
      const subscribe = listener => {
        window.addEventListener("workspace-harness-auth", listener);
        return () => window.removeEventListener("workspace-harness-auth", listener);
      };
      export function useOptionalAuthUser() { return useAuth()?.user ?? null; }
      export function useAuth() { return useSyncExternalStore(subscribe, () => account); }`,
    "@/components/workspace/WorkspaceOverlays": `export default function WorkspaceOverlays() { return null; }`,
    "@/components/workspace/LinkedInModeSection": `export default function LinkedInModeSection() { return null; }`,
    "@/lib/analytics": `export const Analytics = new Proxy({}, {get: () => () => {}});`,
    "@/lib/supabase/browserClient": `export function createSupabaseBrowserClient() { throw new Error("Unexpected account mutation in browser harness"); }`,
  };
  const result = await build({
    absWorkingDir: WEB_ROOT,
    stdin: {
      contents: `import React from "react";
        import {createRoot} from "react-dom/client";
        import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
        import {Toaster} from "sonner";
        import {usePathname} from "next/navigation";
        import {cadenceEnabled} from "@/lib/launch/flags";
        import {CommandPalette} from "@/components/CommandPalette";
        import ReportDetailClient from "@/components/reports/ReportDetailClient";
        import {ReportHistoryList} from "@/components/reports/ReportHistoryList";
        import WorkspaceClient from "@/components/workspace/WorkspaceClient";
        import SettingsClient from "@/components/workspace/SettingsClient";
        import {AuthFlow} from "@/components/auth/AuthFlow";
        import PurchaseRestoreClient from "@/components/purchase/PurchaseRestoreClient";
        import HistorySidebar from "@/components/workspace/HistorySidebar";
        function HarnessApp() {
          const pathname = usePathname();
          return <>
            <button type="button" data-testid="outside-workspace-control">Account menu</button>
            {pathname === "/auth" ? <AuthFlow />
              : pathname === "/history" ? <HistorySidebar isOpen onClose={() => {}} user={{email: "candidate@example.test"}} />
              : pathname === "/purchase/restore" ? <PurchaseRestoreClient />
              : pathname.startsWith("/settings/")
              ? <SettingsClient initialTab={pathname.split("/")[2]} />
              : pathname === "/reports" ? <ReportHistoryList
                  initialReports={JSON.parse(sessionStorage.getItem("workspace-harness-reports") || "[]")}
                  pass={JSON.parse(sessionStorage.getItem("workspace-harness-pass") || "null")}
                />
              : pathname.startsWith("/reports/")
                ? <ReportDetailClient reportId={pathname.split("/")[2]} />
                : <><CommandPalette /><WorkspaceClient /></>}
          </>;
        }
        if (cadenceEnabled) document.documentElement.dataset.identity = "cadence";
        createRoot(document.getElementById("root")).render(
          <QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}>
            <HarnessApp />
            <Toaster />
          </QueryClientProvider>);`,
      loader: "tsx", resolveDir: WEB_ROOT, sourcefile: "workspace-handoffs-harness.tsx",
    },
    bundle: true, write: false, platform: "browser", format: "iife", jsx: "automatic",
    outdir: "/tmp/riyp-workspace-handoffs-bundle",
    define: {
      "process.env.NODE_ENV": JSON.stringify("test"),
      "process.env": JSON.stringify({
        NEXT_PUBLIC_ENABLE_CADENCE: process.env.NEXT_PUBLIC_ENABLE_CADENCE,
        NEXT_PUBLIC_ENABLE_BILLING_UNLOCK: "true",
        NEXT_PUBLIC_ENABLE_EXTENSION_SYNC: "true",
        RIYP_BUNDLE_EXTENSION_CONFIGURED: "1",
      }),
    },
    plugins: [{
      name: "workspace-browser-boundaries",
      setup(plugin: HarnessPlugin) {
        plugin.onResolve({ filter: /^(next\/|@\/)/ }, ({ path: modulePath }) => (
          modulePath in mocks ? { path: modulePath, namespace: "workspace-test-mock" } : undefined
        ));
        plugin.onLoad({ filter: /.*/, namespace: "workspace-test-mock" }, ({ path: modulePath }) => ({
          contents: mocks[modulePath], loader: "tsx", resolveDir: WEB_ROOT,
        }));
      },
    }],
  });
  harnessScript = result.outputFiles.find((file: { path: string }) => file.path.endsWith(".js")).text;
  harnessStyles = result.outputFiles.find((file: { path: string }) => file.path.endsWith(".css"))?.text || "";
}

async function installWorkspaceHarness(page: Page) {
  // All workspace state, file parsing, stream consumption, the command palette,
  // scanning screen, and report heading run as production components. The mock
  // boundaries are auth, Next navigation, analytics, and unrelated modal/LinkedIn
  // surfaces. No Next server, generated app build, account, or remote API is used.
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== ORIGIN) {
      await route.abort("blockedbyclient");
      throw new Error(`Unexpected external request in workspace harness: ${url.origin}${url.pathname}`);
    }
    if (["/workspace", "/auth", "/history", "/reports", "/purchase/restore"].includes(url.pathname) || url.pathname.startsWith("/settings/") || url.pathname.startsWith("/reports/")) {
      return route.fulfill({ contentType: "text/html; charset=utf-8", body: `<!doctype html><html><head><meta charset="utf-8">
        <title>Workspace handoffs — browser contract</title><style>${harnessStyles}
          body { font: 16px system-ui; margin: 24px; } #root { max-width: 1050px; margin: auto; }
          button, input, textarea { padding: 8px; margin: 4px; } button { cursor: pointer; }
          svg { width: 20px; height: 20px; } textarea { display: block; width: 90%; min-height: 100px; }
          [role="dialog"] { position: fixed; inset: 12% 20% auto; background: white; padding: 24px;
            border: 1px solid #888; z-index: 100; } [cmdk-item] { padding: 8px; cursor: pointer; }
          .sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden;
            clip: rect(0,0,0,0); white-space: nowrap; border: 0; }
          [hidden] { display: none !important; }
        </style></head><body><main id="root"></main><script src="/workspace-harness.js"></script></body></html>` });
    }
    if (url.pathname === "/workspace-harness.js") return route.fulfill({ contentType: "text/javascript", body: harnessScript });
    if (url.pathname === "/favicon.ico") return route.fulfill({ status: 204 });
    await route.abort("blockedbyclient");
    throw new Error(`Unmocked workspace harness request: ${url.pathname}`);
  });
  await page.route("**/api/free-status", (route) => route.fulfill({ json: { ok: true, free_uses_left: 1 } }));
  // A signed-in workspace asks for the newest saved report so it can offer it back (Nov 6, 2026).
  await page.route("**/api/reports?limit=1", (route) => route.fulfill({ json: { ok: true, reports: [] } }));
  await page.route("**/api/generation-status", (route) => route.fulfill({ json: { ok: true, paused: false } }));
  await page.route("**/api/reports/recovery?*", (route) => route.fulfill({ status: 202, json: { ok: false, status: "pending" } }));
  await page.route(`**/api/extension/saved-jobs/${JOB.id}`, (route) => route.fulfill({ json: { success: true, data: JOB } }));
}

async function openUploadCommand(page: Page) {
  await page.keyboard.press("Control+k");
  const commands = page.getByRole("dialog", { name: "Commands", exact: true });
  await expect(commands).toBeVisible();
  const chooserPromise = page.waitForEvent("filechooser");
  // Recent commands can include Upload Resume too. The Actions group is the
  // canonical command and must remain usable even after a previous upload.
  await commands.locator('[cmdk-group][data-value="Actions"]').getByRole("option", { name: /Upload a resume/ }).click();
  const chooser = await chooserPromise;
  expect(await chooser.element().getAttribute("aria-label")).toBe("Upload a resume file");
  await expect(commands).toHaveCount(0);
  return chooser;
}

async function startReport(page: Page) {
  await page.getByTestId("workspace-paste-mode").click();
  await page.getByTestId("workspace-resume-text").fill(RESUME_TEXT);
  await expect(page.getByTestId("workspace-run-report")).toHaveAccessibleName("Get your free report");
  await page.getByTestId("workspace-run-report").click();
}

async function completeReport(route: Route, report = REPORT) {
  const body = route.request().postDataJSON();
  await route.fulfill({
    headers: { "content-type": "text/event-stream", "cache-control": "no-cache" },
    body: `${JSON.stringify({ type: "complete", ok: true, data: report, report_id: null, report_receipt: null, operation_id: body.recovery_id, free_uses_remaining: 1 })}\n`,
  });
}

function reportHeading(page: Page) { return page.locator("#section-first-impression h1"); }

test.describe("workspace command and completion handoffs", () => {
  let runtimeErrors: string[] = [];
  test.beforeAll(buildWorkspaceHarness);
  test.beforeEach(async ({ page }) => {
    runtimeErrors = [];
    page.on("pageerror", (error) => runtimeErrors.push(error.message));
    await installWorkspaceHarness(page);
  });
  test.afterEach(() => {
    expect(runtimeErrors, "Production workspace components must not throw browser runtime errors").toEqual([]);
  });

  registerActionFailureCases({ origin: ORIGIN, savedReportId: SAVED_REPORT_ID, report: REPORT });

  const owner = { id: "account-a", email: "a@example.test", membership: "credit", paidUsesLeft: 3, postingReads: true };
  const free = { id: "account-b", email: "b@example.test", membership: "free", paidUsesLeft: 0, postingReads: false };
  const onFile = { hasResume: true, matchesReport: true, resumeFilename: "private-a.pdf", resumeText: UPLOADED_TEXT };

  async function changeAccount(page: Page, user: typeof owner | null, isLoading = false) {
    await page.evaluate(detail => {
      window.dispatchEvent(new CustomEvent("workspace-harness-auth", { detail }));
    }, { user, isLoading });
  }

  for (const [destination, next] of [
    ["a free account", free],
    ["another pass holder", { ...owner, id: free.id, email: free.email }],
    ["signed out", null],
  ] as const) {
    test(`a resume on file and the posting stay private when switching to ${destination}`, async ({ page }) => {
      await page.addInitScript(user => sessionStorage.setItem("workspace-harness-user", JSON.stringify(user)), owner);
      let lookups = 0;
      await page.route("**/api/user/default-resume**", route => {
        expect(route.request().method()).toBe("GET");
        lookups++;
        return route.fulfill({ json: { success: true, data: onFile } });
      });
      await page.goto(`${ORIGIN}/workspace?posting=${SAVED_REPORT_ID}`);
      const remove = page.getByTestId("resume-on-file-remove");
      const job = page.getByTestId("workspace-job-description");
      await expect(remove).toBeVisible();
      await job.fill(JOB.jobDescription);
      // A temporary account check must not erase this person's work.
      await changeAccount(page, null, true);
      await expect(remove).toBeHidden();
      await changeAccount(page, owner);
      await expect(remove).toBeVisible();
      await expect(job).toHaveValue(JOB.jobDescription);

      await changeAccount(page, next);
      await expect(page).toHaveURL(`${ORIGIN}/workspace`);
      await expect(remove).toHaveCount(0);
      await expect(page.getByText(onFile.resumeFilename)).toHaveCount(0);
      await page.evaluate(() => window.dispatchEvent(new CustomEvent("command-palette:action", { detail: "run-analysis" })));
      await expect(page.getByText("Add your resume first")).toBeVisible();
      await page.getByTestId("workspace-paste-mode").click();
      const resume = page.getByTestId("workspace-resume-text");
      await expect(resume).toHaveValue("");
      await page.getByTestId("workspace-role-toggle").click();
      await expect(job).toHaveValue("");
      expect(lookups).toBe(1);
      if (!next) {
        await resume.fill(RESUME_TEXT);
        await changeAccount(page, free);
        await expect(resume).toHaveValue(RESUME_TEXT);
      }
    });
  }

  test("a pass change before the first posting check cannot spend a free report", async ({ page }) => {
    await page.addInitScript(user => sessionStorage.setItem("workspace-harness-user", JSON.stringify(user)), owner);
    await page.route("**/api/user/default-resume**", route => route.fulfill({ json: { success: true, data: onFile } }));
    let requests = 0;
    await page.route("**/api/resume-feedback-stream", route => { requests++; return route.abort(); });
    await page.goto(`${ORIGIN}/workspace?posting=${SAVED_REPORT_ID}`);
    await expect(page.getByTestId("resume-on-file-remove")).toBeVisible();
    const job = page.getByTestId("workspace-job-description");
    const run = page.getByTestId("workspace-run-report");
    await job.fill(JOB.jobDescription);
    await expect(run).toBeEnabled();
    await expect(run).toHaveAccessibleName("Check this posting");

    await changeAccount(page, { ...owner, membership: "free", postingReads: false, paidUsesLeft: 0 });
    await expect(run).toBeDisabled();
    await expect(page.getByText("We couldn’t confirm your pass. Check Billing before trying again.")).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("command-palette:action", { detail: "run-analysis" })));
    await expect(page.locator("[data-sonner-toast]").filter({ hasText: "We couldn’t confirm your pass" })).toBeVisible();
    expect(requests).toBe(0);
    await page.getByRole("button", { name: "Switch to a new report" }).click();
    await expect(page).toHaveURL(`${ORIGIN}/workspace`);
    await expect(job).toHaveValue(JOB.jobDescription);
    await expect(run).toBeEnabled();
    expect(requests).toBe(0);
  });

  test("a late resume on file response cannot fill the next account's workspace", async ({ page }) => {
    await page.addInitScript(({ user, data }) => {
      sessionStorage.setItem("workspace-harness-user", JSON.stringify(user));
      const original = window.fetch.bind(window);
      window.fetch = async (input, init) => {
        if (!String(input).includes("/api/user/default-resume")) return original(input, init);
        // Delay the parsed body, even when the request itself has already resolved and is then aborted.
        const response = new Response("{}");
        response.json = () => new Promise(resolve => {
          document.documentElement.dataset.pendingResume = "true";
          window.addEventListener("release-resume", () => resolve({ success: true, data }), { once: true });
        });
        return response;
      };
    }, { user: owner, data: onFile });
    await page.goto(`${ORIGIN}/workspace?posting=${SAVED_REPORT_ID}`);
    await expect(page.locator("html")).toHaveAttribute("data-pending-resume", "true");
    await changeAccount(page, free);
    await expect(page).toHaveURL(`${ORIGIN}/workspace`);
    await page.evaluate(() => window.dispatchEvent(new Event("release-resume")));
    await page.getByTestId("workspace-paste-mode").click();
    await expect(page.getByTestId("workspace-resume-text")).toHaveValue("");
    await expect(page.getByText(onFile.resumeFilename)).toHaveCount(0);
  });

  const saved = {
    id: SAVED_REPORT_ID, isProfile: false, isWorklist: true, score: 75,
    name: "November draft", targetRole: "Customer Success Manager",
    verdict: "The renewals you handled make the case for customer success.",
    createdAt: "2026-11-18T15:00:00Z", progress: { answered: 1, total: 3 },
  };

  test("keeping one edit leaves a private reply out of the return action", async ({ page }) => {
    const notes = careerBreak.cards;
    const kept = mergeLineAnswers({}, worklistPatch(1, notes[1].example, ["interviewing witnesses"], false));
    const answers = mergeLineAnswers(kept, worklistPatch(0, notes[0].example, ["I’d rather keep this private"], false, null, "draft"));
    await page.addInitScript(report => {
      sessionStorage.setItem("workspace-harness-reports", JSON.stringify([report]));
    }, { ...saved, progress: lineProgress(notes, answers) });
    await page.goto(`${ORIGIN}/reports`);
    const latest = page.getByRole("region", { name: "Your latest report" });
    await expect(latest).toContainText("1 saved edit");
    await expect(latest).not.toContainText(/in progress|continue editing|keep this private/i);
    await expect(latest.getByRole("link", { name: "Open the report" })).toHaveAttribute("href", `/reports/${saved.id}`);
    await expect(latest.getByRole("link", { name: "View my edits" })).toHaveAttribute("href", `/reports/${saved.id}#section-finished`);
  });

  test("My reports shows saved edits without listing untouched or skipped lines", async ({ page }) => {
    await page.addInitScript(report => {
      sessionStorage.setItem("workspace-harness-reports", JSON.stringify([
        report,
        { ...report, id: "complete", createdAt: "2026-11-17T15:00:00Z", progress: { answered: 3, total: 3 } },
        { ...report, id: "unstarted", createdAt: "2026-11-16T15:00:00Z", progress: { answered: 0, total: 3 } },
        { ...report, id: "skipped", createdAt: "2026-11-15T15:00:00Z", progress: { answered: 0, skipped: 1, total: 3 } },
      ]));
    }, saved);
    await page.goto(`${ORIGIN}/reports`);
    const latest = page.getByRole("region", { name: "Your latest report" });
    await expect(latest).toContainText(saved.name);
    await expect(latest).toContainText("1 saved edit");
    await expect(latest.getByRole("link", { name: "Open the report" })).toHaveAttribute("href", `/reports/${saved.id}`);
    await expect(latest.getByRole("link", { name: "Continue editing" })).toHaveCount(0);
    const earlier = page.getByRole("region", { name: "Earlier reports" });
    await expect(earlier).toContainText("3 saved edits");
    for (const id of ["unstarted", "skipped"]) {
      const row = earlier.getByRole("listitem").filter({ has: page.locator(`a[href="/reports/${id}"]`) });
      await expect(row).toBeVisible();
      await expect(row).not.toContainText(/saved edits?|in progress|to answer|finished|skipped/i);
      await expect(row.locator('a[href*="#section-"]')).toHaveCount(0);
    }
    await expect(latest.getByRole("link", { name: "View my edits" })).toHaveAttribute("href", `/reports/${saved.id}#section-finished`);
    await expect(earlier.getByRole("link", { name: "View my edits" })).toHaveAttribute("href", "/reports/complete#section-finished");
    if (await page.locator("html").getAttribute("data-identity") === "cadence") {
      await expect(latest.getByRole("heading", { level: 2 })).toHaveText(saved.verdict);
      await expect(latest.getByTestId("report-band")).toHaveText("75 · Mostly clear");
      await expect(latest.getByRole("link", { name: "Overview" })).toHaveAttribute("href", `/reports/${saved.id}`);
    } else {
      await expect(latest.getByRole("link", { name: "Open the report" })).toHaveAttribute("href", `/reports/${saved.id}`);
    }
  });

  test("My reports opens only approved edits from the chosen version, even after a slow load", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const previousId = "55555555-5555-4555-8555-555555555555";
    const approved = "a steady drop in weekly logins";
    const draft = "leading renewal calls";
    const edits = mergeLineAnswers({}, worklistPatch(2, sample.cards[2].example, [approved], false));
    const previous = mergeLineAnswers(edits, worklistPatch(1, sample.cards[1].example, [draft, ""], false));
    await page.addInitScript(({ user, reports }) => {
      sessionStorage.setItem("workspace-harness-user", JSON.stringify(user));
      sessionStorage.setItem("workspace-harness-reports", JSON.stringify(reports));
    }, { user: free, reports: [
      { ...saved, revises: previousId },
      { ...saved, id: previousId, createdAt: "2026-11-17T15:00:00Z", progress: lineProgress(sample.cards, previous) },
    ] });

    let release!: () => void;
    const ready = new Promise<void>(resolve => { release = resolve; });
    await page.route(`**/api/reports/${previousId}`, async route => {
      await ready;
      await route.fulfill({ json: { ok: true, report: { ...sample, report_id: previousId }, lineAnswers: previous } });
    });
    await page.goto(`${ORIGIN}/reports`);
    const current = page.getByTestId("latest-report");
    await current.getByText("1 earlier version").click();
    const row = current.getByTestId("report-version");
    await expect(row.locator("a a")).toHaveCount(0);
    await expect(row.getByRole("link", { name: "Continue editing version 1" })).toHaveAttribute("href", `/reports/${previousId}#section-card-2`);
    const view = row.getByRole("link", { name: "View my edits for version 1" });
    await expect(view).toHaveAttribute("href", `/reports/${previousId}#section-finished`);
    const request = page.waitForRequest(`**/api/reports/${previousId}`);
    await view.press("Enter");
    await request;
    const finished = page.getByTestId("finished-lines");
    await expect(finished).toHaveCount(0);
    release();
    await expect(finished).toBeFocused();
    await expect(finished.getByRole("heading")).toBeInViewport();
    await expect(finished.getByTestId("finished-line")).toHaveCount(1);
    await expect(finished).toContainText(approved);
    await expect(finished).not.toContainText(draft);
    await page.keyboard.press("Tab");
    if (cadenceEnabled) {
      await expect(finished.getByRole("link", { name: /Review this edit/ })).toBeFocused();
      await page.keyboard.press("Tab");
    }
    await expect(finished.getByTestId("finished-copy-all")).toBeFocused();

    // The latest version's saved edits were cleared elsewhere after the list loaded.
    await page.goBack();
    await page.route(`**/api/reports/${saved.id}`, route => route.fulfill({ json: {
      ok: true, report: { ...sample, report_id: saved.id }, lineAnswers: null,
    } }));
    await current.getByRole("link", { name: "View my edits", exact: true }).click();
    await expect(page.locator("#fixes-title")).toBeFocused();
    await expect(page.locator("#fixes-title")).toBeInViewport();
    await expect(finished).toHaveCount(0);
  });

  test("My reports resumes a saved draft in its own version without opening the keyboard", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const previousId = "55555555-5555-4555-8555-555555555555";
    const answer = "They stopped logging in.";
    const previous = mergeLineAnswers({}, worklistPatch(2, sample.cards[2].example, [answer], false));
    const latest = mergeLineAnswers({}, worklistPatch(1, sample.cards[1].example, ["leading renewal calls", ""], false));
    await page.addInitScript((reports) => {
      sessionStorage.setItem("workspace-harness-user", JSON.stringify({
        id: "33333333-3333-4333-8333-333333333333", email: "candidate@example.test", membership: "free", freeUsesLeft: 0,
      }));
      sessionStorage.setItem("workspace-harness-reports", JSON.stringify(reports));
    }, [
      { ...saved, progress: lineProgress(sample.cards, latest), revises: previousId },
      { ...saved, id: previousId, createdAt: "2026-11-17T15:00:00Z", progress: lineProgress(sample.cards, previous) },
    ]);
    await page.route(`**/api/reports/${previousId}`, route => route.fulfill({ json: {
      ok: true, report: { ...sample, report_id: previousId }, lineAnswers: previous,
    } }));
    await page.goto(`${ORIGIN}/reports`);
    const current = page.getByTestId("latest-report");
    await expect(current.getByTestId("report-standing")).toContainText("1 line in progress");
    await expect(current.getByRole("link", { name: "Continue editing", exact: true })).toHaveAttribute("href", `/reports/${saved.id}#section-card-2`);
    await current.getByText("1 earlier version").click();
    const version = current.getByTestId("report-version");
    await expect(version).toContainText("1 line in progress");
    await expect(current.getByRole("link", { name: /View my edits/ })).toHaveCount(0);
    await expect(current).not.toContainText(answer);
    const resume = version.getByRole("link", { name: "Continue editing version 1" });
    await expect(resume).toHaveAttribute("href", `/reports/${previousId}#section-card-3`);
    await resume.press("Enter");
    const card = page.locator("#section-card-3");
    const question = card.locator('[id$="-question"]');
    await expect(question).toBeFocused();
    await expect(question).toBeInViewport();
    await expect(page.locator('button[data-section="section-fixes"]')).toHaveAttribute("aria-current", "location");
    await page.keyboard.press("Tab");
    await expect(card.getByTestId("worklist-blank")).toBeFocused();
    await expect(card.getByTestId("worklist-blank")).toHaveValue(answer);
    await expect(card.getByTestId("worklist-kept")).toContainText("The wording is still a draft.");
    await page.goBack();
    await expect(page).toHaveURL(`${ORIGIN}/reports`);
    await expect(current).toBeVisible();

    // Another tab may have cleared the answer. Focus the next available step
    // without opening the keyboard or silently creating a draft.
    await page.route(`**/api/reports/${saved.id}`, route => route.fulfill({ json: {
      ok: true, report: { ...sample, report_id: saved.id }, lineAnswers: null,
    } }));
    await current.getByRole("link", { name: "Continue editing", exact: true }).click();
    const cleared = page.locator("#section-card-2");
    if (cadenceEnabled) {
      const add = cleared.getByRole("button", { name: "Add a detail" });
      await expect(add).toBeFocused();
      await add.click();
    } else {
      await expect(cleared.locator('[id$="-question"]')).toBeFocused();
    }
    await expect(cleared.getByTestId("worklist-blank").first()).toHaveValue("");
  });

  test("My reports separates an exhausted free allowance from a pass or a pending account check", async ({ page }) => {
    await page.addInitScript(report => sessionStorage.setItem("workspace-harness-reports", JSON.stringify([report])), saved);
    await page.goto(`${ORIGIN}/reports`);
    const cadence = await page.locator("html").getAttribute("data-identity") === "cadence";
    const free = { membership: "free", postingReads: false, freeUsesLeft: 0 };
    const cases = [
      { user: free, label: cadence ? "See options" : "0 free reports left" },
      { user: { ...free, freeUsesLeft: 1 }, label: "1 free report left" },
      { user: { ...free, postingReads: true }, label: "No reports left on your pass" },
      { user: { membership: "credit", paidUsesLeft: 2 }, label: "2 reports left on your pass" },
      { user: { membership: "lifetime" }, label: "Lifetime access" },
      { user: { membership: "monthly" }, label: "Monthly plan" },
      { user: { freeUsesLeft: 0 }, label: cadence ? null : "0 free reports left" },
      { user: { membership: "free", postingReads: false }, label: null },
      { user: free, pass: { usesLeft: 0, expiresAt: null }, label: cadence ? "No reports left on your pass" : "0 free reports left" },
    ];
    for (const { user, pass, label } of cases) {
      await page.evaluate(({ user, pass }) => {
        sessionStorage.setItem("workspace-harness-user", JSON.stringify(user));
        sessionStorage.setItem("workspace-harness-pass", JSON.stringify(pass ?? null));
      }, { user, pass });
      await page.reload();
      await expect(page.getByTestId("latest-report")).toBeVisible();
      const billing = page.locator('a[href="/settings/billing"]');
      if (label) await expect(billing).toHaveAccessibleName(label);
      else await expect(billing).toHaveCount(0);
      const note = page.getByText("You’ve used your free report.", { exact: true });
      if (label === "See options") {
        await expect(note).toBeVisible();
        await expect(billing).toHaveAccessibleDescription("You’ve used your free report.");
      } else {
        await expect(note).toHaveCount(0);
      }
      if (cadence) {
        await expect(page.getByTestId("reports-summary").getByRole("link")).toHaveCount(0);
        await expect(page.locator("body")).not.toContainText("0 free reports left");
      }
    }
  });

  test.describe("My reports with overlapping purchases", () => {
    test.use({ timezoneId: "America/Denver" });
    test("shows the next local deadline and drops it when accounts change", async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 844 });
      await page.addInitScript(report => {
        sessionStorage.setItem("workspace-harness-reports", JSON.stringify([report]));
        sessionStorage.setItem("workspace-harness-user", JSON.stringify({
          id: "owner", membership: "credit", paidUsesLeft: 6, activeCreditPassCount: 2,
          nextReportExpiry: { count: 1, expiresAt: "2099-02-23T00:30:00.000Z" },
        }));
      }, saved);
      await page.goto(`${ORIGIN}/reports`);
      const billing = page.locator('a[href="/settings/billing"]');
      await expect(billing).toHaveAccessibleName("6 reports available");
      await expect(page.getByText("1 report expires Feb 22, 2099, 5:30 PM MST.", { exact: true })).toBeVisible();
      await page.evaluate(() => window.dispatchEvent(new CustomEvent("workspace-harness-auth", {
        detail: { user: { id: "other", membership: "credit", paidUsesLeft: 3 } },
      })));
      await expect(billing).toHaveAccessibleName("3 reports left on your pass");
      await expect(page.locator("body")).not.toContainText("Feb 22, 2099");
    });
  });

  test("only an actual sample report shows the free-report acquisition actions", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("riyp:recent-commands", JSON.stringify([
      { id: "export-pdf", label: "Export PDF", icon: "Download", timestamp: Date.now() },
    ])));
    await page.route("**/sample-report.json", (route) => route.fulfill({ json: REPORT }));
    await page.goto(`${ORIGIN}/workspace?sample=true`);
    await expect(reportHeading(page)).toHaveText(REPORT.first_impression);
    await expect(page.getByTestId("sample-start-report")).toBeVisible();
    await expect(page.getByTestId("sample-terminal-cta")).toBeVisible();
    await page.keyboard.press("Control+k");
    const commands = page.getByRole("dialog", { name: "Commands", exact: true });
    await expect(commands.getByRole("option", { name: "Upload a resume" })).toBeVisible();
    await expect(commands.getByRole("option", { name: "Export PDF" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.getByTestId("sample-start-report").click();
    await expect(page).toHaveURL(`${ORIGIN}/workspace`);
    if (await page.locator("html").getAttribute("data-identity") === "cadence") {
      await expect(page.getByRole("button", { name: "Choose a file", exact: true })).toBeEnabled();
      await expect(page.getByTestId("workspace-paste-mode")).toBeEnabled();
      await expect(page.getByTestId("workspace-run-report")).toHaveCount(0);
    } else {
      await expect(page.getByTestId("workspace-run-report")).toBeVisible();
    }
    await expect(page.getByTestId("sample-start-report")).toHaveCount(0);
  });

  for (const surface of ["saved report", "workspace"] as const) {
    for (const result of ["download", "error"] as const) {
      test(`a late PDF ${result} from the ${surface} stays with the previous account`, async ({ page }) => {
        const workspace = surface === "workspace";
        const report = { ...(workspace ? REPORT : sample), report_id: SAVED_REPORT_ID };
        await page.addInitScript(({ user, report, workspace }) => {
          sessionStorage.setItem("workspace-harness-user", JSON.stringify(user));
          if (workspace) sessionStorage.setItem("riyp_checkout_workspace", JSON.stringify({
            report, resumeText: "", jobDescription: "", timestamp: Date.now(),
          }));
        }, { user: { ...owner, postingReads: false }, report, workspace });
        let switched = false;
        await page.route(`**/api/reports/${SAVED_REPORT_ID}`, route => switched
          ? route.fulfill({ status: 404, json: { ok: false } })
          : route.fulfill({ json: { ok: true, report, lineAnswers: null } }));
        await page.goto(workspace ? `${ORIGIN}/workspace` : `${ORIGIN}/reports/${SAVED_REPORT_ID}`);

        // Deliver the headers, then let the body finish even if fetch has been aborted.
        type PendingPdf = Window & { heldPdf?: { signal?: AbortSignal | null; finish: () => void } };
        await page.evaluate(result => {
          const request = window.fetch.bind(window);
          window.fetch = async (url, init) => {
            if (url !== "/api/export-pdf") return request(url, init);
            const response = new Response(null, { status: result === "download" ? 200 : 409 });
            const body = result === "download" ? new Blob(["%PDF-1.4"]) : { message: "Previous account PDF error" };
            Object.defineProperty(response, result === "download" ? "blob" : "json", {
              value: () => new Promise(resolve => {
                (window as PendingPdf).heldPdf = { signal: init?.signal, finish: () => resolve(body) };
              }),
            });
            return response;
          };
        }, result);
        const downloads: string[] = [];
        page.on("download", file => downloads.push(file.suggestedFilename()));
        await page.getByRole("button", { name: "Export report as PDF", exact: true }).click();
        await page.waitForFunction(() => Boolean((window as PendingPdf).heldPdf));
        switched = true;
        await changeAccount(page, free);
        if (workspace) await expect(page.getByTestId("workspace-paste-mode")).toBeVisible();
        else await expect(page.getByRole("heading", { name: "Report not found" })).toBeVisible();
        const cancelled = await page.evaluate(async () => {
          const held = (window as PendingPdf).heldPdf!;
          held.finish();
          await new Promise(requestAnimationFrame);
          return held.signal?.aborted;
        });
        expect(cancelled).toBe(true);
        await expect(page.locator("[data-sonner-toast]").filter({ hasText: /Previous account PDF error|PDF couldn’t download/ })).toHaveCount(0);
        expect(downloads).toEqual([]);
      });
    }
  }

  test("the keyboard PDF command waits for one download before returning to Actions and Recent", async ({ page }) => {
    const report = { ...REPORT, report_id: SAVED_REPORT_ID };
    await page.addInitScript((report) => {
      sessionStorage.setItem("workspace-harness-user", JSON.stringify({
        id: "33333333-3333-4333-8333-333333333333", email: "candidate@example.test",
        membership: "credit", paidUsesLeft: 2, freeUsesLeft: 1, canExportPdf: true,
      }));
      sessionStorage.setItem("riyp_checkout_workspace", JSON.stringify({
        report, resumeText: "Restored original resume", jobDescription: "", timestamp: Date.now(),
      }));
    }, report);
    await page.route(`**/api/reports/${SAVED_REPORT_ID}`, (route) => route.fulfill({ json: {
      ok: true, report, lineAnswers: null,
    } }));
    const requests: Route[] = [];
    await page.route("**/api/export-pdf", (route) => { requests.push(route); });
    await page.goto(`${ORIGIN}/workspace`);
    const header = page.getByRole("button", { name: "Export report as PDF", exact: true });
    await expect(header).toBeEnabled();
    const commands = page.getByRole("dialog", { name: "Commands", exact: true });
    const exportCommand = commands.getByRole("option", { name: "Export PDF", exact: true });
    await page.keyboard.press("Control+k");
    await expect(exportCommand).toBeVisible();
    await page.keyboard.type("Export PDF");
    await page.keyboard.press("Enter");
    await expect.poll(() => requests.length).toBe(1);
    // A pass lookup can fail while the same signed-in reader waits for a free PDF.
    await page.evaluate(() => {
      const { id, email } = JSON.parse(sessionStorage.getItem("workspace-harness-user")!);
      window.dispatchEvent(new CustomEvent("workspace-harness-auth", { detail: { user: { id, email } } }));
    });
    await expect(page.getByRole("button", { name: "Exporting report as PDF" })).toBeDisabled();
    await page.keyboard.press("Control+k");
    await expect(commands.getByRole("option", { name: "Upload a resume" })).toBeVisible();
    await expect(exportCommand).toHaveCount(0);
    // A late command must not start another PDF while the first response is pending.
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("command-palette:action", { detail: "export-pdf" })));
    await Promise.all([
      page.waitForEvent("download"),
      requests[0].fulfill({ contentType: "application/pdf", body: "%PDF-1.4\n%%EOF" }),
    ]);
    for (const group of ["Actions", "Recent"]) {
      await expect(commands.locator(`[cmdk-group][data-value="${group}"]`).getByRole("option", { name: "Export PDF" })).toBeVisible();
    }
    await page.keyboard.press("Escape");
    await expect(header).toBeEnabled();
    expect(requests).toHaveLength(1);
  });

  test("an operator pause is announced before upload and the run stays off", async ({ page }) => {
    await page.route("**/api/generation-status", (route) => route.fulfill({ json: { ok: true, paused: true } }));
    await page.goto(`${ORIGIN}/workspace`);
    await expect(page.getByRole("status").filter({ hasText: "New reports are paused for now." })).toBeVisible();
    await expect(page.getByRole("link", { name: "Check status", exact: true })).toHaveAttribute("href", "/status");
    await expect(page.getByTestId("workspace-run-report")).toBeDisabled();
    await expect(page.getByTestId("workspace-run-report")).toContainText("Reports are paused");
  });

  test("a restored actual report never inherits sample actions or a late sample response", async ({ page }) => {
    await page.addInitScript((report) => {
      sessionStorage.setItem("riyp_checkout_workspace", JSON.stringify({
        report, resumeText: "Restored original resume", jobDescription: "", timestamp: Date.now(),
      }));
    }, REPORT);
    let sampleRequest: Route | undefined;
    await page.route("**/sample-report.json", (route) => { sampleRequest = route; });
    await page.goto(`${ORIGIN}/workspace?sample=true`);
    await expect(reportHeading(page)).toHaveText(REPORT.first_impression);
    await expect(page.getByText("Your resume report", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => sessionStorage.getItem("riyp_checkout_workspace"))).toBeNull();
    await expect(page.getByTestId("sample-start-report")).toHaveCount(0);
    await expect(page.getByTestId("sample-terminal-cta")).toHaveCount(0);
    await expect.poll(() => Boolean(sampleRequest)).toBe(true);
    const sampleResponse = page.waitForResponse("**/sample-report.json");
    await sampleRequest!.fulfill({ json: { ...REPORT, first_impression: "Late sample response.", first_impression_takeaway: "Late sample response" } });
    await (await sampleResponse).finished();
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await expect(reportHeading(page)).toHaveText(REPORT.first_impression);
    await expect(page.getByRole("button", { name: "Get your free report", exact: true })).toHaveCount(0);
  });

  test("a long source line is quoted by its excerpt and rebuilt whole in the revised line", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    const excerpt = "Coordinated interviews with hiring managers.";
    const fullSource = `Managed recruiting programs across the organization, including candidate communication, interview scheduling, and follow-up with regional teams. ${excerpt} Maintained the shared interview guide and worked with operations to resolve scheduling conflicts and document feedback for the next hiring round.`;
    const report = structuredClone(REPORT);
    report.top_fixes[0].fix = "In the interview coordination bullet, describe the interview materials you prepared, the hiring groups that used them, and the scheduling decisions you handled.";
    report.top_fixes[0].evidence = { excerpt, section: "Work Experience" };
    report.rewrites = [];
    await page.route("**/api/resume-feedback-stream", route => completeReport(route, report));
    await page.goto(`${ORIGIN}/workspace`);
    await page.getByTestId("workspace-paste-mode").click();
    await page.getByTestId("workspace-resume-text").fill(`Alex Rivera\nWork Experience\n${fullSource}`);
    await page.getByTestId("workspace-run-report").click();
    // The page quotes the excerpt the report cites, the same before and after a reload (1.7). The whole
    // resume line appears once the candidate works on it, since the revised line builds on all of it.
    const fix = page.locator("#section-fix-1");
    await expect(fix).toBeVisible();
    await expect(fix.locator("blockquote")).toHaveText(excerpt);
    await expect(fix.getByText(fullSource, { exact: true })).toHaveCount(0);
    const questions = fix.getByTestId("lift-question");
    await questions.first().locator("input").fill("the interview guide for 4 hiring groups");
    for (let index = (await questions.count()) - 1; index > 0; index -= 1) {
      await questions.nth(index).getByRole("button", { name: "I don't know", exact: true }).click();
    }
    await expect(fix.getByTestId("revised-line")).toHaveText(`${fullSource.replace(/\.$/, "")}: the interview guide for 4 hiring groups.`);
    await expect(fix.getByRole("button", { name: "Copy", exact: true })).toBeEnabled();
  });

  test("a long review keeps Stop focused and a manual Retry starts at the heading", async ({ page, browserName }) => {
    await page.clock.install();
    const pending: Route[] = [];
    await page.route("**/api/resume-feedback-stream", route => { pending.push(route); });
    await page.goto(`${ORIGIN}/workspace`);
    await startReport(page);
    await expect.poll(() => pending.length).toBe(1);
    const title = page.getByRole("heading", { name: "Reading your resume." });
    await expect(title).toBeVisible();
    await page.clock.fastForward(90_000);
    await expect(page.getByRole("button", { name: "Retry", exact: true })).toHaveCount(0);
    const stop = page.getByRole("button", { name: "Stop", exact: true });
    await stop.focus();
    await expect(stop).toBeFocused();
    await page.clock.fastForward(31_000);
    const slow = page.getByRole("complementary", { name: "Report still in progress" });
    await expect(slow).toBeVisible();
    await expect(slow).toContainText("This is taking longer than usual.");
    await expect(slow).toContainText("We’d let this one finish. Retry starts the report over.");
    const retry = slow.getByRole("button", { name: "Retry", exact: true });
    await expect(retry).toBeEnabled();
    await expect(stop).toBeFocused();

    // Keep the new run open so a fast response cannot mask a lost focus target.
    await retry.press("Enter");
    await expect.poll(() => pending.length).toBe(2);
    await expect(slow).toHaveCount(0);
    await expect(title).toBeFocused();
    const tab = browserName === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab";
    await page.keyboard.press(tab);
    await expect(stop).toBeFocused();
    await completeReport(pending[1]);
    await expect(reportHeading(page)).toBeFocused();
  });

  test("Upload Resume opens the native picker from paste mode and applies parsed text", async ({ page }) => {
    let parsedFile = false;
    let submittedText: string | undefined;
    await page.route("**/api/resume-feedback-stream", async (route) => {
      submittedText = route.request().postDataJSON().text;
      await completeReport(route);
    });
    await page.route("**/api/parse-resume", (route) => {
      expect(route.request().method()).toBe("POST");
      expect(route.request().headers()["content-type"]).toContain("multipart/form-data");
      expect(route.request().postDataBuffer()?.toString()).toContain('filename="updated-resume.pdf"');
      parsedFile = true;
      return route.fulfill({ json: { ok: true, text: UPLOADED_TEXT } });
    });
    await page.goto(`${ORIGIN}/workspace`);
    await expect(page).toHaveTitle("Workspace handoffs — browser contract");
    await page.getByTestId("workspace-paste-mode").click();
    await page.getByTestId("workspace-resume-text").fill("Existing pasted draft");
    const chooser = await openUploadCommand(page);
    await chooser.setFiles({ name: "updated-resume.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-harness") });
    await expect(page.getByText("updated-resume.pdf", { exact: true })).toBeVisible();
    await expect(page.getByTestId("workspace-run-report")).toHaveAccessibleName("Get your free report");
    expect(parsedFile).toBe(true);
    await page.getByTestId("workspace-run-report").click();
    await expect(reportHeading(page)).toBeVisible();
    expect(submittedText).toBe(UPLOADED_TEXT);
  });

  test("cancelled and failed uploads preserve a completed report; a successful upload starts a clean report", async ({ page }) => {
    const submissions: Array<{ text: string; savedJobId?: string; jobDescription?: string }> = [];
    await page.route("**/api/resume-feedback-stream", async (route) => {
      submissions.push(route.request().postDataJSON());
      await completeReport(route);
    });
    const parseRequests: Route[] = [];
    await page.route("**/api/parse-resume", (route) => { parseRequests.push(route); });
    await page.goto(`${ORIGIN}/workspace?job=${JOB.id}`);
    await expect(page.getByText(JOB.title, { exact: true })).toBeVisible();
    await startReport(page);
    await expect(reportHeading(page)).toHaveText(REPORT.first_impression);
    expect(submissions[0].savedJobId).toBe(JOB.id);

    const cancelled = await openUploadCommand(page);
    await cancelled.setFiles([]);
    await expect(reportHeading(page)).toBeVisible();
    await expect(page).toHaveURL(`${ORIGIN}/workspace?job=${JOB.id}`);
    expect(parseRequests).toHaveLength(0);

    const failed = await openUploadCommand(page);
    await failed.setFiles({ name: "unreadable.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-invalid") });
    await expect.poll(() => parseRequests.length).toBe(1);
    await expect(reportHeading(page)).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Reading your resume file." })).toHaveCount(1);
    await parseRequests[0].fulfill({ json: { ok: false, message: "This PDF did not contain readable text." } });
    await expect(page.getByText("We couldn’t read this resume", { exact: true })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Reading your resume file." })).toHaveCount(0);
    await expect(reportHeading(page)).toHaveText(REPORT.first_impression);
    await expect(page).toHaveURL(`${ORIGIN}/workspace?job=${JOB.id}`);

    const successful = await openUploadCommand(page);
    await successful.setFiles({ name: "replacement.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", buffer: Buffer.from("harness-docx") });
    await expect.poll(() => parseRequests.length).toBe(2);
    await expect(reportHeading(page)).toBeVisible();
    await parseRequests[1].fulfill({ json: { ok: true, text: UPLOADED_TEXT } });
    await expect(page).toHaveURL(`${ORIGIN}/workspace`);
    await expect(reportHeading(page)).toHaveCount(0);
    await expect(page.getByText(JOB.title, { exact: true })).toHaveCount(0);
    await expect(page.getByText("replacement.docx", { exact: true })).toBeVisible();
    await page.getByTestId("workspace-role-toggle").click();
    await expect(page.getByTestId("workspace-job-description")).toHaveValue("");
    await expect(page.getByTestId("workspace-run-report")).toHaveAccessibleName("Get your free report");
    await page.getByTestId("workspace-run-report").click();
    await expect(reportHeading(page)).toBeVisible();
    expect(submissions).toHaveLength(2);
    expect(submissions[1]).toMatchObject({ text: UPLOADED_TEXT });
    expect(submissions[1].savedJobId).toBeUndefined();
    expect(submissions[1].jobDescription).toBeUndefined();
  });

  test("report completion announces readiness and moves focus from Stop to the actual report heading", async ({ page }) => {
    let pendingReport: Route | undefined;
    await page.route("**/api/resume-feedback-stream", (route) => { pendingReport = route; });
    await page.goto(`${ORIGIN}/workspace`);
    await startReport(page);
    await expect.poll(() => Boolean(pendingReport)).toBe(true);
    await expect(page.getByRole("region", { name: "Reading your resume." })).toHaveAttribute("aria-busy", "true");
    const stop = page.getByRole("button", { name: "Stop", exact: true });
    await stop.focus();
    await expect(stop).toBeFocused();
    await completeReport(pendingReport!);
    await expect(reportHeading(page)).toBeVisible();
    await expect(reportHeading(page)).toBeFocused();
    await expect(page.getByTestId("sample-start-report")).toHaveCount(0);
    await expect(page.getByTestId("sample-terminal-cta")).toHaveCount(0);
    await expect(reportHeading(page)).toHaveAttribute("tabindex", "-1");
    const announcement = page.getByRole("status").filter({ hasText: "Your report is ready." });
    await expect(announcement).toHaveCount(1);
    await expect(announcement).toHaveAttribute("aria-live", "polite");
    await expect(announcement).toHaveAttribute("aria-atomic", "true");
    await expect(stop).toHaveCount(0);

    await page.getByRole("button", { name: "Compare my revision", exact: true }).click();
    await expect(page).toHaveURL(`${ORIGIN}/workspace?revision=1`);
    await expect(page.getByRole("heading", { name: "Now let’s see what changed." })).toBeVisible();
    await page.getByTestId("workspace-paste-mode").click();
    await page.getByTestId("workspace-resume-text").fill(UPLOADED_TEXT);
    await expect(page.getByTestId("workspace-run-report")).toHaveAccessibleName("Compare my revision");
    await expect(announcement).toHaveCount(0);
  });

  test("report completion preserves a control the reader focused outside the progress screen", async ({ page }) => {
    let pendingReport: Route | undefined;
    await page.route("**/api/resume-feedback-stream", (route) => { pendingReport = route; });
    await page.goto(`${ORIGIN}/workspace`);
    await startReport(page);
    await expect.poll(() => Boolean(pendingReport)).toBe(true);
    await page.getByRole("button", { name: "Stop", exact: true }).focus();
    const unrelated = page.getByTestId("outside-workspace-control");
    await unrelated.focus();
    await completeReport(pendingReport!);
    await expect(reportHeading(page)).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Your report is ready." })).toHaveCount(1);
    await expect(unrelated).toBeFocused();
    await expect(reportHeading(page)).not.toBeFocused();
  });

  test("a saved report opens a revision workspace and compares the original with the newly generated read", async ({ page }) => {
    await page.addInitScript(() => {
      sessionStorage.setItem("workspace-harness-user", JSON.stringify({
        id: "33333333-3333-4333-8333-333333333333", email: "candidate@example.test",
        membership: "credit", paidUsesLeft: 2, freeUsesLeft: 1, canExportPdf: true,
      }));
    });
    let savedReportRequests = 0;
    await page.route(`**/api/reports/${SAVED_REPORT_ID}`, (route) => {
      expect(route.request().method()).toBe("GET");
      savedReportRequests += 1;
      return route.fulfill({ json: {
        ok: true,
        report: { ...REPORT, report_id: SAVED_REPORT_ID, saved_job_id: JOB.id },
        resumePreview: RESUME_TEXT,
        jdPreview: JOB.jobDescription,
      } });
    });
    const revisedReport = ResumeFeedbackResponseSchema.parse({
      ...REPORT,
      first_impression: "Customer scale now reads clearly.",
      first_impression_takeaway: "Customer scale now reads clearly",
      gaps: ["The time saved still needs context.", ...REPORT.gaps.slice(1)],
      top_fixes: [{ ...REPORT.top_fixes[0], fix: "Add the time saved by the workflow." }],
    });
    let submission: { text: string; savedJobId?: string; jobDescription?: string } | undefined;
    await page.route("**/api/resume-feedback-stream", async (route) => {
      submission = route.request().postDataJSON();
      await completeReport(route, revisedReport);
    });

    await page.goto(`${ORIGIN}/reports/${SAVED_REPORT_ID}`);
    await expect(reportHeading(page)).toHaveText(REPORT.first_impression);
    await expect(page.getByTestId("sample-start-report")).toHaveCount(0);
    await expect(page.getByTestId("sample-terminal-cta")).toHaveCount(0);
    await page.evaluate((oldReport) => {
      sessionStorage.setItem("riyp_checkout_workspace", JSON.stringify({
        report: oldReport, resumeText: "Unrelated old resume", jobDescription: "Unrelated old role", timestamp: Date.now(),
      }));
    }, { ...REPORT, first_impression: "Unrelated old checkout report.", first_impression_takeaway: "Unrelated old checkout report" });
    await page.getByRole("button", { name: "Compare my revision", exact: true }).click();
    await expect(page).toHaveURL(`${ORIGIN}/workspace?revision=${SAVED_REPORT_ID}`);
    await expect(page.getByRole("heading", { name: "Now let’s see what changed." })).toBeVisible();
    await expect.poll(() => savedReportRequests).toBe(2);
    await expect(page.getByText("Your report is back", { exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => sessionStorage.getItem("riyp_checkout_workspace"))).toBeNull();
    await page.getByTestId("workspace-paste-mode").click();
    await expect(page.getByTestId("workspace-resume-text")).toHaveValue("");
    await page.getByTestId("workspace-role-toggle").click();
    await expect(page.getByTestId("workspace-job-description")).toHaveValue("");
    await page.getByTestId("workspace-resume-text").fill(UPLOADED_TEXT);
    await expect(page.getByTestId("workspace-run-report")).toHaveAccessibleName("Compare my revision");
    await page.getByTestId("workspace-run-report").click();

    const comparison = page.getByRole("region", { name: "What each report flagged.", exact: true });
    await expect(comparison).toBeVisible();
    const previous = comparison.getByRole("article", { name: "Last time" });
    const current = comparison.getByRole("article", { name: "Now" });
    await expect(previous).toContainText(REPORT.first_impression);
    await expect(previous).toContainText(REPORT.top_fixes[0].fix);
    await expect(current).toContainText(revisedReport.first_impression);
    await expect(current).toContainText(revisedReport.top_fixes[0].fix);
    await expect(reportHeading(page)).toHaveText(revisedReport.first_impression);
    expect(submission?.text).toBe(UPLOADED_TEXT);
    expect(submission?.savedJobId).toBeUndefined();
    expect(submission?.jobDescription).toBeUndefined();
  });

  for (const tab of ["account", "matching", "billing"] as const) {
    test(`settings sign-in returns to the requested ${tab} page`, async ({ page }) => {
      await page.goto(`${ORIGIN}/settings/${tab}`);
      await expect(page.getByText("Sign in to open settings", { exact: true })).toBeVisible();
      const signIn = page.getByRole("link", { name: "Sign in", exact: true });
      await expect(signIn).toHaveAttribute("href", `/auth?from=settings&next=${encodeURIComponent(`/settings/${tab}`)}`);
    });
  }
});
