// Offline renderer for the homepage's share image. Run from web/ with
// node scripts/brand-assets.mjs --cadence after changing the artwork or sample.
import { readFileSync } from "node:fs";
import { chromium } from "@playwright/test";

export async function renderHomepage() {
  const outlines = JSON.parse(readFileSync("components/icons/cadence-outlines.json", "utf8"));
  const { cards } = JSON.parse(readFileSync("public/sample-report.json", "utf8"));
  const rows = [
    "Responsible for managing customer relationships and renewals",
    "Managed 32 B2B SaaS accounts with $2.4M in annual recurring revenue",
  ];
  if (!rows.every((line) => cards.some((card) => card.line === line))) {
    throw new Error("Update the share image to match Jordan’s sample resume.");
  }
  // Resolve the production theme and font files locally so the image cannot drift to a fallback.
  const theme = readFileSync("app/cadence.css", "utf8").replace(
    /url\("(\/fonts\/cadence\/[-a-z0-9]+\.woff2)"\)/g,
    (_, file) => `url("data:font/woff2;base64,${readFileSync("public" + file, "base64")}")`,
  );
  const html = `<!doctype html><html data-identity="cadence"><meta charset="utf-8"><style>
    ${theme}
    body{background:var(--riyp-ink);color:var(--riyp-paper);margin:0;font:var(--riyp-weight-prose) 24px/1.35 var(--riyp-interface)}
    .brand{display:block;width:280px;margin:35px auto 28px}
    h1{font:var(--riyp-weight-display) 61px/1.06 var(--riyp-reading);font-variation-settings:"opsz" 49;letter-spacing:var(--riyp-tracking-display);text-align:center;margin:0}
    article{position:absolute;left:65px;top:244px;width:480px;padding:32px 38px 35px;border-radius:8px;background:var(--riyp-surface);color:var(--riyp-ink)}
    header{display:flex;justify-content:space-between;align-items:baseline;border-bottom:1px solid var(--riyp-rule);padding-bottom:14px}
    .name{font:var(--riyp-weight-emphasis) 36px/1.1 var(--riyp-reading);letter-spacing:var(--riyp-tracking-display)}
    small{font-size:18px;color:var(--riyp-secondary)}
    h2{font:var(--riyp-weight-strong) 22px/1.32 var(--riyp-interface);letter-spacing:var(--riyp-tracking-control);margin:16px 0 0}
    ul{padding-left:23px;margin:0;font:var(--riyp-weight-resume) 23px/1.35 var(--riyp-reading);font-variation-settings:"opsz" 17}
    li{padding-left:2px;margin-top:10px}
    li::marker{color:var(--riyp-spruce);font-size:.8em}
    mark{background:var(--riyp-citron);color:var(--riyp-ink);box-shadow:0 0 0 2px var(--riyp-citron);border-radius:2px;font-weight:var(--riyp-weight-emphasis)}
    aside{position:absolute;left:730px;right:45px;top:290px}
    .pin{display:flex;align-items:center;gap:14px;margin-left:-46px;color:var(--riyp-on-ink);font:var(--riyp-weight-control) 21px/1 var(--riyp-interface)}
    p{font:var(--riyp-weight-action) 44px/1.1 var(--riyp-interface);letter-spacing:var(--riyp-tracking-heading);text-wrap:balance;margin:22px 0 16px}
    .detail{font-size:29px;color:var(--riyp-on-ink)}
    .line{position:absolute;inset:0}
  </style>
  <svg class="brand" viewBox="${outlines.viewBox}" fill="var(--riyp-paper)">
    <g transform="${outlines.transform}">${outlines.letters.map(({ transform, d }) => `<path transform="${transform}" d="${d}"/>`).join("")}</g>
  </svg>
  <h1>Your resume through a recruiter’s eyes.</h1>
  <article>
    <header><span class="name">Jordan Miller</span><small>Sample resume</small></header>
    <h2>Customer Success Manager</h2>
    <ul>${rows.map((line) => `<li>${line.replace("$2.4M", "<mark>$2.4M</mark>")}</li>`).join("")}</ul>
  </article>
  <svg class="line" width="1200" height="630"><path stroke="var(--riyp-use-connector)" stroke-width="2" fill="none"/><circle fill="var(--riyp-spruce)" r="5"/></svg>
  <aside>
    <div class="pin">
      <svg viewBox="0 0 40 40" width="32" height="32"><circle cx="20" cy="20" r="20" fill="var(--riyp-citron)"/><path fill="var(--riyp-ink)" transform="${outlines.pin.transform}" d="${outlines.pin.d}"/></svg>
      Recruiter’s note
    </div>
    <p>You’ve already written your opening line.</p>
    <span class="detail">It’s the second one.</span>
  </aside>`;

  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, offline: true });
    await page.setContent(html);
    await page.evaluate(async () => {
      await document.fonts.ready;
      const loaded = new Set([...document.fonts].filter((face) => face.status === "loaded").map((face) => face.family));
      if (loaded.size !== 2) throw new Error("Share fonts unavailable");
      const box = (selector) => document.querySelector(selector).getBoundingClientRect();
      if (box("article").bottom > 602 || box("aside").bottom > 602 || box("h1").bottom > 220) {
        throw new Error("Check the share image for clipped text.");
      }
      const mark = box("mark");
      const y = mark.top + mark.height / 2;
      const pin = box(".pin svg");
      const end = pin.x + pin.width / 2;
      const top = pin.y + pin.height / 2;
      const start = box("article").right - 19;
      const dot = document.querySelector(".line circle");
      dot.setAttribute("cx", start);
      dot.setAttribute("cy", y);
      document.querySelector(".line path").setAttribute("d", `M${start} ${y} C${start + 59} ${y},${end - 58} ${top},${end} ${top}`);
    });
    return await page.screenshot();
  } finally {
    await browser.close();
  }
}
