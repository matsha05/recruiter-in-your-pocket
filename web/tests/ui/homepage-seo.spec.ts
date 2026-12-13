import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { cadenceEnabled, isLaunchFlagEnabled } from "../../lib/launch/flags";
import { JORDAN_EXAMPLE, JORDAN_RECHECK } from "../../lib/marketing/jordan-example";

const shareDescription = "See what a recruiter sees, line by line. Your first report is free. No account or card.";
const homepageDescription = "A free resume report that shows what a recruiter takes from your resume, the lines they’d stop on, and what to add to each one before you apply.";

async function assertOriginalHomepage(page: Page, homepage: Locator) {
  // The pile: the number is in the heading's name; the ticking digit flaps are hidden from assistive technology.
  await expect(page.getByRole("heading", { level: 1 })).toHaveAccessibleName("244 people applied for the job you wanted.");
  await expect(homepage).toContainText("Eighteen got called back. The other 226 have no idea why the recruiter passed.");
  await expect(homepage).toContainText("Greenhouse, The Hire Standard, March 2026");

  await expect(homepage.getByTestId("landing-primary-cta")).toHaveText("Get your free report");
  await expect(homepage.getByTestId("landing-primary-cta")).toHaveAttribute(
    "href",
    "/workspace",
  );
  await expect(page.getByRole("link", { name: "See Jordan’s report", exact: true })).toHaveAttribute(
    "href",
    "/sample-report",
  );
  // The read: the sentence, then the recruiter's two choices and the ending once the pen has run.
  const read = homepage.getByTestId("landing-read");
  await expect(read.getByRole("heading", { level: 2 })).toHaveText("By the time you finish reading this sentence, a recruiter has finished reading your resume.");
  await expect(read).toContainText("Move forward");
  await expect(read).toContainText("Reject");
  await expect(read).toContainText("Nobody tells you why.");
  await expect(read).toContainText("We do, before you apply for the next one.");
  // The note Jordan never saw: one clipping, one link. The report's own sentence and questions stay on the sample report.
  const example = homepage.locator("#how-it-works");
  await expect(example.getByRole("heading", { level: 2, name: "Here’s the note Jordan never saw." })).toBeVisible();
  await expect(example.getByText("Fictional example", { exact: true })).toBeVisible();
  // The clipping is requoted from the sample report (lib/marketing/jordan-example.ts), so it follows the sample.
  await expect(example).toContainText(JORDAN_EXAMPLE.line);
  await expect(example).toContainText(JORDAN_EXAMPLE.note);
  await expect(example).not.toContainText("What factors did you review");
  await expect(example).not.toContainText("Jordan’s answer");
  await expect(example).not.toContainText("Blank on purpose");
  await expect(example.getByRole("link", { name: "See Jordan’s full report" })).toHaveAttribute("href", "/sample-report");
  // The silence beat was cut on Nov 4, 2026: the pile tells it.
  await expect(homepage).not.toContainText("Not even a reply.");
  const progress = homepage.getByTestId("landing-progress-beat");
    await expect(progress.getByRole("heading", { level: 2, name: "One answer changes the line." })).toBeVisible();
    const original = progress.getByRole("figure", { name: "Jordan’s original line" });
    await expect(original).toContainText(JORDAN_EXAMPLE.line);
    await expect(original).toContainText(JORDAN_EXAMPLE.asks[0].question);
    const edit = progress.getByRole("figure", { name: "One possible edit" });
    await expect(edit).toContainText(JORDAN_RECHECK.after);
    await expect(edit).toContainText(JORDAN_RECHECK.note);
    await expect(edit.getByText(JORDAN_RECHECK.answer, { exact: true })).toBeVisible();
  await expect(edit.locator(".sr-only")).toHaveText('The line: ' + JORDAN_RECHECK.after);
    await expect(progress.getByText("Fictional example", { exact: true })).toBeVisible();
    await expect(progress).not.toContainText(/up [0-9]/i);
  await expect(progress).not.toContainText("fixed");
  const truths = homepage.locator("#what-we-look-for");
  await expect(truths.getByRole("heading", { level: 2 })).toHaveText("What we fix, line by line.");
  await expect(truths).toContainText("We show you where. The lines a recruiter would stop on, in the order they’d read them.");
  await expect(truths).toContainText("Nobody can score you against an ATS or tell you your interview odds.");

  // The founder note (Nov 4, 2026): a drawing and a signed note, no name, no photograph, no profile link, no employer names.
  const founder = homepage.locator("#about");
  await expect(founder).toContainText("I’ve passed on more people than I can count. A few seconds a resume, fifteen years, at companies you’ve heard of and small ones around the world. The reasons were almost always the same, and nobody told you. I wrote them down.");
  await expect(founder.getByRole("img", { name: /drawing of the recruiter/ })).toBeVisible();
  await expect(founder.locator("img")).toHaveAttribute("src", /founder-mark/);
  await expect(founder.getByRole("link", { name: "How the report works" })).toHaveAttribute("href", "/methodology");
  await expect(founder).not.toContainText("Who built this");
  // The AI disclosure moved off the homepage on Nov 4, 2026; it lives on How the report works and in the legal content.
  await expect(founder).not.toContainText("AI applies");
  await expect(page.getByRole("heading", { level: 2, name: "Before you apply for the next one." })).toBeVisible();
  await expect(homepage).not.toContainText("Good work deserves a good read.");
  await expect(homepage).not.toContainText("OpenAI");
}

test.describe("homepage feedback and SEO contract", () => {
  test("the homepage explains the report and keeps a short footer", async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.locator("html")).toHaveAttribute("data-app-hydrated", "true", { timeout: 30_000 });

    const homepage = page.locator("[data-visual-anchor='landing-home']");
    await expect(homepage).toBeVisible();
    if (cadenceEnabled) {
      await expect(page.locator("html")).toHaveAttribute("data-identity", "cadence");
      await expect(page.getByRole("heading", { level: 1 })).toHaveAccessibleName("Your resume through a recruiter’s eyes.");
      await expect(page.getByTestId("landing-primary-cta")).toHaveAccessibleName("Get your free report");
      await expect(page.getByTestId("landing-primary-cta")).toHaveAttribute("href", "/workspace");
      await expect(homepage).toContainText("A recruiter wrote the criteria. AI reviews each line.");
      await expect(homepage.locator("#review").getByRole("link", { name: "Read sample report" })).toHaveAttribute("href", "/sample-report");
      await expect(homepage.getByRole("tabpanel").getByRole("link", { name: "Open Jordan’s report" })).toHaveAttribute("href", "/sample-report");
      await expect(homepage.locator("#about a")).toHaveAttribute("href", "/methodology");
      await expect(homepage.locator("#about")).not.toContainText("OpenAI");
      await expect(homepage.locator("#pricing")).toContainText("OpenAI processes the text for your report.");
      await expect(homepage.locator("#pricing")).toContainText("It won’t renew.");
      await expect(homepage.locator("#pricing")).toContainText("Do I have to answer every question?");
      await expect(homepage.locator("#pricing")).toContainText("You get the whole report first.");
      await expect(homepage.locator("#pricing a[href='/workspace']")).toHaveAccessibleName("Get your free report");
      await expect(homepage.locator("#pricing a[href='/pricing']")).toBeVisible();
      await expect(homepage).not.toContainText("244 people applied");
    } else {
      await assertOriginalHomepage(page, homepage);
    }
    const hero = homepage.locator("section[aria-labelledby='hero-title']");
    // The button already says the report is free; the hero carries no fine print under it.
    await expect(hero).not.toContainText("No account or card");
    // Free-report limits live on pricing and in the FAQ, not on the homepage.
    await expect(homepage).not.toContainText("Free report limits");
    await expect(homepage).not.toContainText("per calendar month");
    await expect(homepage).not.toContainText("Trusted by people at");
    await expect(page.locator('a[href*="linkedin.com/in"]')).toHaveCount(0);
    for (const identifying of ["Matt", "Shaw", "Google", "Meta"]) {
      await expect(homepage).not.toContainText(identifying);
    }
    await expect(homepage).not.toContainText("hired hundreds");
    await expect(homepage).not.toContainText("led hiring globally");
    await expect(homepage).not.toContainText("14 years");

    const footer = page.locator("footer");
    const resources = cadenceEnabled ? footer : page.locator("header");
    await expect(resources.getByRole("link", { name: "After the offer", exact: true }).first()).toHaveAttribute("href", "/resources");
    await expect(page.getByRole("heading", { name: "Comparing job offers?" })).toHaveCount(0);
    await expect(footer.getByRole("link")).toHaveCount((cadenceEnabled ? 12 : 8) + Number(isLaunchFlagEnabled("extensionSync")));
    await expect(footer.getByRole("link", { name: "Compared with other tools", exact: true })).toHaveAttribute("href", "/compare");

    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      "https://www.recruiterinyourpocket.com",
    );
    await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", homepageDescription);
    // A shared link leads with the hero's story; search keeps the plain description.
    await expect(page.locator('meta[property="og:description"]')).toHaveAttribute("content", shareDescription);
    await expect(page.locator('meta[name="twitter:description"]')).toHaveAttribute("content", shareDescription);
    // The layout adds the site's Organization and WebSite; this is the homepage's own graph.
    const structuredData = JSON.parse(
      (await page.locator('script[type="application/ld+json"]').allTextContents())
        .find((text) => text.includes("SoftwareApplication")) || "{}",
    );
    const graph = structuredData["@graph"] as Array<Record<string, unknown>>;
    const applicationData = graph.find((entry) => entry["@type"] === "SoftwareApplication");
    expect(graph.some((entry) => entry["@type"] === "Person")).toBe(false);
    expect(JSON.stringify(structuredData)).not.toMatch(/Matt|Shaw|linkedin\.com\/in/);
    expect(applicationData).toMatchObject({ description: homepageDescription });
    expect(JSON.stringify(structuredData)).not.toContain("the three most important changes");
    expect(applicationData?.offers).toEqual(expect.arrayContaining([
      expect.objectContaining({ price: "0" }),
      expect.objectContaining({
        price: "29",
        description: expect.stringContaining("over 90 days"),
      }),
    ]));
    const title = cadenceEnabled ? "Your resume through a recruiter’s eyes" : "You’re qualified. Your resume isn’t saying so.";
    await expect(page).toHaveTitle(title);
    const path = cadenceEnabled ? "/og/home?v=cadence1" : "/og/home?v=20261104";
    for (const [attr, network] of [["property", "og"], ["name", "twitter"]]) {
      await expect(page.locator(`meta[${attr}="${network}:title"]`)).toHaveAttribute("content", title);
      await expect(page.locator(`meta[${attr}="${network}:image"]`)).toHaveAttribute("content", `https://www.recruiterinyourpocket.com${path}`);
    }
    await expect(page.locator('meta[property="og:image:alt"]')).toHaveAttribute("content", cadenceEnabled ? /Jordan’s sample resume/ : /244 sheets/);
    await expect(page.locator('meta[property="og:image:width"]')).toHaveAttribute("content", "1200");
    await expect(page.locator('meta[property="og:image:height"]')).toHaveAttribute("content", "630");
    const card = await page.request.get(path);
    expect(card.status()).toBe(200);
    expect(card.headers()["content-type"]).toBe("image/png");
    const image = await card.body();
    expect([image.readUInt32BE(16), image.readUInt32BE(20)]).toEqual([1200, 630]);
    if (cadenceEnabled) expect(image.equals(await readFile(join(__dirname, "../../public/brand/cadence/home.png")))).toBe(true);
  });

  test("the browser and installed app receive the active identity’s icons", async ({ request }) => {
    const directory = cadenceEnabled ? "/brand/cadence" : "/brand";
    const manifest = await request.get("/manifest.webmanifest");
    expect(manifest.status()).toBe(200);
    const app = await manifest.json();
    expect(app).toMatchObject({
      name: "Recruiter in Your Pocket", start_url: "/", display: "standalone",
      theme_color: cadenceEnabled ? "#102c26" : "#111513",
      background_color: cadenceEnabled ? "#fafbf7" : "#f4f4f1",
    });
    expect(app.icons.map((icon: { src: string }) => icon.src)).toEqual([
      cadenceEnabled ? "/brand/cadence/icon.svg" : "/icon.svg",
      `${directory}/icon-192.png`, `${directory}/icon-512.png`, `${directory}/icon-512.png`,
    ]);
    // File-based metadata routes retain the same public URLs across builds.
    for (const file of ["icon.svg", "apple-icon.png", "favicon.ico"]) {
      const served = await request.get(`/${file}`);
      expect(served.status()).toBe(200);
      const intended = await readFile(join(__dirname, "../..", cadenceEnabled ? "public/brand/cadence" : "app", file));
      expect((await served.body()).equals(intended), file).toBe(true);
    }
  });

  test("terms and FAQ state the anonymous calendar-month eligibility boundary", async ({ page }) => {
    const assertAnonymousBoundary = async () => {
      const main = page.getByRole("main");
      await expect(main).toContainText("Your first complete report is free. No card required.");
      await expect(main).toContainText("Anonymous use is limited to one free report per calendar month.");
      await expect(main).toContainText("Repeat use across browsers or shared networks can affect eligibility");
      await expect(main).toContainText("Daily capacity limits apply");
    };

    await page.goto("/terms");
    await assertAnonymousBoundary();

    // Help shows every answer under its question (Nov 4, 2026): nothing to open.
    await page.goto("/help");
    await expect(page.getByRole("heading", { name: "Is the first report really free?", exact: true })).toBeVisible();
    await assertAnonymousBoundary();
  });

  test("Help FAQ matches the available reviews in both the page and search data", async ({ page }) => {
    await page.goto("/help");
    const help = page.locator('[data-visual-anchor="legal-help"]');
    const schema = JSON.parse(await help.locator('script[type="application/ld+json"]').textContent() || "{}");
    expect(schema["@type"]).toBe("FAQPage");
    const visible = await help.locator("h3:visible").evaluateAll(headings => headings.map(heading => ({
      name: heading.textContent ?? "",
      text: heading.nextElementSibling?.textContent,
    })));
    expect(schema.mainEntity).toEqual(visible.map(({ name, text }) => ({
      "@type": "Question", name, acceptedAnswer: { "@type": "Answer", text },
    })));
    const enabled = isLaunchFlagEnabled("linkedInReview");
    expect(visible.some(({ name }) => name.includes("LinkedIn"))).toBe(enabled);
    const coverage = visible.find(({ name }) => name === "What does the report cover?");
    expect(coverage?.text).toContain("read the whole report without answering a question");
    const pass = visible.find(({ name }) => name === "What is the Job Search Pass?");
    expect(pass?.text?.includes("LinkedIn")).toBe(enabled);
  });

  test("pricing and sample publish canonical social previews", async ({ page }) => {
    const version = cadenceEnabled ? "cadence1" : "20261104";
    const image = `https://www.recruiterinyourpocket.com/opengraph-image?v=${version}`;
    for (const path of ["/pricing", "/sample-report"]) {
      await page.goto(path, { waitUntil: "domcontentloaded" });
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
        "href",
        `https://www.recruiterinyourpocket.com${path}`,
      );
      await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
        "content",
        image,
      );
      await expect(page.locator('meta[name="twitter:image"]')).toHaveAttribute(
        "content",
        image,
      );
    }
  });

  test("the public and workspace headers keep the same extension links after hydration", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/api/free-status", route => route.fulfill({ json: { ok: true, free_uses_left: 1 } }));
    const expected = Number(isLaunchFlagEnabled("extensionSync"));
    for (const path of ["/", "/workspace"]) {
      const response = await page.goto(path, { waitUntil: "domcontentloaded" });
      expect(response?.ok()).toBe(true);
      const selector = 'header nav a[href="/extension"]';
      const initial = await page.evaluate(({ html, selector }) => (
        new DOMParser().parseFromString(html, "text/html").querySelectorAll(selector).length
      ), { html: await response!.text(), selector });
      expect(initial, path).toBe(expected);
      await expect(page.locator("html")).toHaveAttribute("data-app-hydrated", "true");
      await expect(page.locator(selector), path).toHaveCount(initial);
    }
    expect(errors).toEqual([]);
  });

  test("the sitemap publishes the calculator, omits the workspace, and dates pages by their content", async ({ request }) => {
    const response = await request.get("/sitemap.xml");
    expect(response.status()).toBe(200);

    const xml = await response.text();
    expect(xml).toContain(
      "<loc>https://www.recruiterinyourpocket.com/resources/tools/comp-calculator</loc>",
    );
    expect(xml).toContain(
      "<loc>https://www.recruiterinyourpocket.com/sample-report</loc>",
    );
    expect(xml).not.toContain("<loc>https://www.recruiterinyourpocket.com/workspace</loc>");
    // lastmod comes from PUBLIC_PAGES, never the build date.
    const today = new Date().toISOString().slice(0, 10);
    const lastmods = [...xml.matchAll(/<lastmod>([^<]+)<\/lastmod>/g)].map((match) => match[1]);
    expect(lastmods.length).toBe((xml.match(/<url>/g) ?? []).length);
    expect(lastmods.every((value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && value <= today)).toBe(true);
  });
});
