// Run with --measure URL [--identity cadence|highlighter] [--routes /,/pricing] [--json out.json].
// Expected styles come from the requested build and its viewport, never an arbitrary size range.
import fs from "node:fs";
import { STYLE_BUDGETS } from "./design-system-budgets.mjs";
import { CADENCE_COLORS, CADENCE_ROLES, CADENCE_WEIGHTS, cadenceComponentsAt, cadenceRoleAt } from "./design-system-cadence.mjs";

export const DEFAULT_ROUTES = [
  "/", "/pricing", "/sample-report", "/workspace", "/research", "/research/how-recruiters-read",
  "/research/quantifying-impact", "/research/spelling-errors-impact", "/research/referral-advantage",
  "/research/writing-quality-hire-probability", "/guides", "/guides/offer-negotiation", "/guides/tools/comp-calculator",
  "/methodology", "/privacy", "/terms", "/help", "/status", "/auth", "/this-page-does-not-exist",
];

// Read the phone and desktop steps directly from the shared type scale.
const globals = fs.readFileSync(new URL("../../app/globals.css", import.meta.url), "utf8");
export const ROLE_SIZES = [...new Set(
  [...globals.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/--type-[a-z-]+-size:\s*([\d.]+)(rem|px)\s*;/g)]
    .map(([, size, unit]) => Number(size) * (unit === "rem" ? 16 : 1))
    .filter(Number.isInteger),
)];
export const RUNTIME_BUDGETS = {
  textStyles: 40,
  primaryBuildsPerSize: 1,
};

function collect() {
  const identity = document.documentElement.dataset.identity ?? "highlighter";
  const cadence = identity === "cadence";
  const visible = (el) => {
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return false;
    const style = getComputedStyle(el);
    return style.visibility !== "hidden" && style.display !== "none";
  };
  // Illustrations are hidden from assistive technology and may draw their own document type; the wordmark
  // is outlined SVG, not text.
  const exempt = (el) => el.closest("[aria-hidden='true'], svg, script, style, noscript, template, .site-wordmark, [data-wordmark]");
  const canvas = document.createElement("canvas").getContext("2d");
  const styles = [];
  const primaries = [];
  const prose = [];
  for (const el of document.body.querySelectorAll("*")) {
    if (!visible(el)) continue;
    const score = el.closest("[data-score]");
    const band = score && el.matches('[data-score] > span:not([role]) > span[aria-hidden="true"]:first-child');
    const digit = score && el.matches(".riyp-type-number");
    if (!digit && !band && !el.matches('[data-cadence-type="signature"]') && exempt(el)) continue;
    const ownText = [...el.childNodes].filter(node => node.nodeType === 3).map(node => node.textContent).join("").trim();
    // A shared footer or form may carry dormant Cadence classes in the default
    // build. Always measure its actual Highlighter output against the old scale.
    const owner = cadence && el.closest('[data-cadence-type], [class*="riyp-type-"], [data-button]');
    const button = owner && owner.dataset.button;
    const role = owner && [...owner.classList].find(name => /^riyp-type-[a-z]/.test(name))?.slice("riyp-type-".length);
    const recipe = band ? (score.dataset.score === "sample" ? "sample-band" : "score-band")
      : owner && owner.dataset.cadenceType;
    const surface = cadence && !!el.closest('[data-visual-anchor="landing-home"], [data-cadence-input], footer[data-ink], header[data-ink], header.site-header, header.app-shell-header, [data-button], [data-score]');
    const style = getComputedStyle(el);
    if (ownText || (owner === el && (role || recipe))) {
      styles.push({
        family: style.fontFamily.split(",")[0].replace(/["']/g, "").trim(),
        size: style.fontSize, weight: style.fontWeight, leading: style.lineHeight,
        ...(cadence && {
          surface, role: role || undefined, recipe: recipe || undefined, spacing: style.letterSpacing,
          sampleScore: score?.dataset.score === "sample", opening: !!el.closest("#review"),
          interactive: !!el.closest("button, input, textarea, select, a, [role=button]"),
          ...(button && { button, step: owner.dataset.buttonSize, inHeader: !!el.closest("header") }),
          ...(el.matches('[role="tab"]') && { selected: el.getAttribute("aria-selected") === "true" }),
        }),
        text: (ownText || el.textContent).trim().slice(0, 48), tag: el.tagName.toLowerCase(),
      });
    }
    const tag = el.tagName.toLowerCase();
    // Match the shared Button variant across themes, including links rendered via asChild.
    const disabled = el.matches(":disabled, [aria-disabled=true]");
    if (el.matches('a.bg-primary, button.bg-primary, [data-button="primary"]') && (cadence || !disabled)) {
      const rect = el.getBoundingClientRect();
      // The homepage closing section inverts both tokens. Resolve them in the
      // button's own theme and normalize HSL and RGB through the same canvas.
      const color = (value) => {
        canvas.fillStyle = value;
        return canvas.fillStyle;
      };
      primaries.push({
        h: Math.round(rect.height), size: style.fontSize, weight: style.fontWeight,
        ...(cadence && { step: el.dataset.buttonSize, dark: !!el.closest("[data-ink]"), disabled,
          busy: el.getAttribute("aria-busy") === "true", minHeight: style.minHeight }),
        color: color(style.color), background: color(style.backgroundColor),
        expectedColor: color(`hsl(${style.getPropertyValue("--primary-foreground")})`),
        expectedBackground: color(`hsl(${style.getPropertyValue("--primary")})`),
        radius: style.borderTopLeftRadius, text: (el.textContent || "").trim().slice(0, 40),
      });
    }
    if (tag === "p" && el.closest("main") && !el.closest("figure, table, aside, [data-measure-exempt]")) {
      const text = (el.textContent || "").trim();
      if (text.length >= 160) {
        canvas.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        const advance = canvas.measureText(text).width / text.length;
        const width = el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        const inRail = Boolean(el.closest(".riyp-prose, .max-w-reading"));
        prose.push({ cpl: Math.round(width / advance), size: style.fontSize, text: text.slice(0, 60), advanceEm: advance / parseFloat(style.fontSize), inRail });
      }
    }
  }
  const loadedFonts = [...document.fonts].filter(font => font.status === "loaded").map(font => font.family.replace(/["']/g, ""));
  return { identity, height: window.innerHeight, styles, primaries, prose, loadedFonts };
}

function responseIssue(route, status) {
  const expected = route.split(/[?#]/)[0] === "/this-page-does-not-exist" ? 404 : 200;
  if (status === expected) return null;
  return "expected HTTP " + expected + ", got " + (status == null ? "no response" : "HTTP " + status);
}

export async function measureSite(base, routes = DEFAULT_ROUTES, widths = [1440, 390]) {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch();
  const pages = [];
  try {
    for (const width of widths) {
      const context = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
      await context.addInitScript(() => { try { localStorage.setItem("riyp:analytics-consent:v1", "declined"); } catch { /* storage may be blocked */ } });
      for (const route of routes) {
        const page = await context.newPage();
        try {
          const response = await page.goto(base + route, { waitUntil: "networkidle", timeout: 90000 });
          const status = response?.status() ?? null;
          const error = responseIssue(route, status);
          if (error) {
            pages.push({ route, width, status, error });
            continue;
          }
          await page.evaluate(async () => {
            for (let y = 0; y < document.body.scrollHeight; y += 700) { window.scrollTo(0, y); await new Promise((resolve) => setTimeout(resolve, 40)); }
            window.scrollTo(0, 0);
          });
          await page.waitForTimeout(500);
          await page.evaluate(() => document.fonts.ready.then(() => true));
          const measured = await page.evaluate(collect);
          if (measured.identity === "cadence") {
            await page.emulateMedia({ reducedMotion: "reduce" });
            measured.motion = await page.evaluate(() => {
              // globals.css uses 0.01ms to preserve transitionend for reduced motion.
              const runs = value => value.split(",").some(d => parseFloat(d) * (d.endsWith("ms") ? 1 : 1000) > .01);
              return [...document.querySelectorAll("[data-button]")].some(el => {
                const css = getComputedStyle(el);
                return (css.transitionProperty !== "none" && runs(css.transitionDuration)) ||
                  (css.animationName !== "none" && runs(css.animationDuration));
              });
            });
          }
          pages.push({ route, width, status, ...measured });
        } catch (error) {
          pages.push({ route, width, error: String(error.message).slice(0, 160) });
        } finally {
          await page.close();
        }
      }
      await context.close();
    }
  } finally {
    await browser.close();
  }
  return pages;
}

const close = (value, goal) => Math.abs(parseFloat(value) - goal) <= .02;
const namedWeights = Object.values(CADENCE_WEIGHTS).map(String);

// Every new treatment must resolve to a reviewed recipe, including child
// text inside a role. A near match never earns another spot on the scale.
function measureCadenceStyle(style, page, components, errors, label) {
  const { width, height = 900 } = page;
  let { role, recipe } = style;
  if (style.button && !role && !recipe) {
    if (style.step === "lg") role = "action";
    else recipe = "compact-action";
  }
  if (style.selected !== undefined && role !== (style.selected ? "label" : "navigation")) {
    errors.add("Check the selected and idle sample tab roles: " + label);
  }
  if ((role && recipe) || (role && !CADENCE_ROLES.includes(role)) ||
      (!role && !Object.hasOwn(components, recipe))) {
    errors.add("Unreviewed Cadence type " + (role || recipe || "without a role") + " (" +
      [style.family, style.weight, style.size, style.leading].join(" ") + "): " + label);
    return "unreviewed-" + [style.family, style.size, style.weight, style.leading].join("|");
  }
  const expected = role ? cadenceRoleAt(role, width, style.sampleScore) : { ...components[recipe] };
  if (style.opening && role === "name" && width <= 385) {
    expected.size = width <= 368 ? 23 : 26;
    expected.leading = expected.size * 1.11;
    expected.spacing = expected.size * -.036;
  }
  if (style.opening && role === "explanation" && width <= 820 && height <= 810) {
    expected.size = 16;
    expected.leading = 16 * 1.43;
    expected.spacing = 16 * -.005;
  }
  if (recipe === "compact-action" && ((style.inHeader && width <= 820) || (style.opening && width <= 1130))) {
    expected.size = 14;
    expected.leading = 14 * 1.24;
    expected.spacing = 14 * -.012;
  }
  if (recipe === "overline" && (style.interactive || style.text.length > 32 || width <= 820)) {
    errors.add("Reserve small overlines for short, noninteractive desktop labels: " + label);
  }
  for (const [field, target] of Object.entries(expected)) {
    const actual = field === "spacing" && style[field] === "normal" ? "0px" : style[field];
    const matches = typeof target === "number" ? close(actual, target) : actual === target;
    if (!matches) errors.add("Cadence " + (role || recipe) + " " + field + " " + actual + " should be " + target + ": " + label);
  }
  return role || recipe;
}

function validateStyle(style, page, components, errors) {
  const label = page.route + " @" + page.width + " <" + style.tag + '> "' + style.text + '"';
  const cadence = page.identity === "cadence";
  if (cadence && (style.role || style.recipe || style.surface || style.button)) {
    return measureCadenceStyle(style, page, components, errors, label);
  }
  const cadenceFace = ["Source Serif 4", "Hanken Grotesk"].includes(style.family);
  if (cadence && !cadenceFace) errors.add("Unexpected inherited font " + style.family + ": " + label);
  if (!cadence && (style.role || style.recipe || cadenceFace)) {
    errors.add("Unexpected Cadence role or font on " + label);
  }
  // Inherited surfaces still use the twelve-step size scale. Only mapped
  // weights may change while the rest of the Cadence rollout is pending.
  if (!ROLE_SIZES.includes(Number(parseFloat(style.size).toFixed(2)))) errors.add("Off-scale size " + style.size + ": " + label);
  if (!["400", "600", "800"].includes(style.weight) && !(cadence && namedWeights.includes(style.weight))) {
    errors.add("Weight " + style.weight + ": " + label);
  }
  return null;
}

function validateCadenceButton(button, errors) {
  const { width, route, step, dark, disabled, busy } = button;
  const label = route + " @" + width + ' "' + button.text + '"';
  const c = CADENCE_COLORS;
  const color = disabled ? (dark ? c["on-ink"] : c.secondary) : (dark ? c.ink : c.surface);
  const background = disabled ? (dark ? c["ink-hover"] : c.mist) : (dark ? c.citron : c.ink);
  if (button.color !== color || button.background !== background) errors.add("Cadence primary colors differ from theme: " + label);
  if (busy && !disabled) errors.add("Pending primary action must be disabled: " + label);
  const height = step === "lg" ? (width <= 820 ? 46 : 48) : 44;
  const size = step === "lg" && width > 820 ? "16px" : "15px";
  if (!["sm", "md", "lg", "icon"].includes(step) || button.h < height || !close(button.minHeight, height) ||
      button.size !== size || button.weight !== String(CADENCE_WEIGHTS.action) || button.radius !== "999px") {
    errors.add("Cadence primary expected " + step + " (" + height + "px minimum, " + size + " label, 565, pill): " + label);
  }
  return height;
}

export function evaluateMeasurements(pages, requestedIdentity) {
  const errors = new Set();
  const loaded = [];
  let expected = requestedIdentity;
  const styles = [];
  const builds = new Map();
  const reviewed = new Set();
  const legacy = new Set();
  const styleKey = style => [style.family, style.size, style.weight, style.leading].join("|");
  for (const page of pages) {
    const { route, width } = page;
    // Keep older saved measurements readable when no status was captured.
    const issue = page.error || ("status" in page && responseIssue(route, page.status));
    if (issue) {
      errors.add(route + " @" + width + ": " + issue);
      continue;
    }
    const identity = page.identity ?? "highlighter";
    expected ??= identity;
    if (identity !== expected || !["highlighter", "cadence"].includes(identity)) {
      errors.add(route + " @" + width + ": expected " + expected + " but loaded " + identity);
      continue;
    }
    loaded.push(page);
    if (page.motion) errors.add("Cadence controls animate with reduced motion: " + route + " @" + width);
    const components = cadenceComponentsAt(width, page.height);
    const families = new Set();
    for (const style of page.styles) {
      const name = validateStyle(style, page, components, errors);
      if (name) {
        reviewed.add(name);
        families.add(style.family);
      } else {
        legacy.add(styleKey(style));
      }
      styles.push(style);
    }
    for (const family of families) {
      if (page.loadedFonts && !page.loadedFonts.includes(family)) errors.add("Font failed to load: " + family + " on " + route + " @" + width);
    }
    for (const button of page.primaries) {
      let height = button.h;
      if (identity === "cadence") {
        height = validateCadenceButton({ ...button, route, width }, errors);
      } else {
        if (button.color !== button.expectedColor || button.background !== button.expectedBackground) {
          errors.add("Primary action colors differ from theme: " + route + " @" + width + ' "' + button.text + '"');
        }
        if (![44, 48, 60].includes(height)) errors.add("Primary action at " + height + "px (sizes are 44/48/60): " + route + " @" + width);
      }
      if (!builds.has(height)) builds.set(height, new Set());
      builds.get(height).add([button.size, button.weight, button.radius].join("|"));
    }
  }
  const raw = new Set(styles.map(styleKey));
  const total = legacy.size + reviewed.size;
  if (legacy.size > RUNTIME_BUDGETS.textStyles) {
    errors.add(legacy.size + " distinct text styles exceed the budget of " + RUNTIME_BUDGETS.textStyles + " on inherited surfaces.");
  }
  if (reviewed.size > RUNTIME_BUDGETS.textStyles) {
    errors.add(reviewed.size + " Cadence recipes exceed the budget of " + RUNTIME_BUDGETS.textStyles + ".");
  }
  const sizes = new Set(styles.map(style => style.size));
  const weights = new Set(styles.map(style => style.weight));
  for (const [height, variants] of builds) {
    if (variants.size > RUNTIME_BUDGETS.primaryBuildsPerSize) errors.add(variants.size + " builds of the " + height + "px primary action: " + [...variants].join(", "));
  }

  const prose = loaded.flatMap((page) => page.prose.map((p) => ({ ...p, route: page.route, width: page.width })));
  // A paragraph inside a shared reading rail must fit the measure. Paragraphs a page lays out on its own are
  // reported so the page can move them onto the rail (audit item 3.6).
  const wide = prose.filter((p) => p.width === 1440 && p.cpl > STYLE_BUDGETS.proseMeasure);
  const warnings = [];
  for (const p of wide) {
    const line = `Prose at ${p.cpl} characters per line (budget ${STYLE_BUDGETS.proseMeasure}): ${p.route} "${p.text}"`;
    if (p.inRail) errors.add(line);
    else warnings.push(line);
  }

  const advances = prose.filter((p) => p.size === "18px").map((p) => p.advanceEm);
  return {
    errors: [...errors],
    warnings,
    summary: {
      identity: expected ?? "unavailable",
      routes: loaded.length,
      textStyles: total,
      rawTextStyles: raw.size,
      cadenceRecipes: reviewed.size,
      inheritedTextStyles: legacy.size,
      fontSizes: [...sizes.keys()].sort((a, b) => parseFloat(a) - parseFloat(b)),
      weights: [...weights].sort(),
      sizeLeadingPairs: new Set(styles.map((s) => `${s.size}/${s.leading}`)).size,
      primaryBuilds: [...builds.entries()].map(([height, variants]) => `${height}px x${variants.size}`),
      prose: { paragraphs: prose.filter((p) => p.width === 1440).length, overInRail: wide.filter((p) => p.inRail).length, overOutsideRail: wide.filter((p) => !p.inRail).length, maxCpl: Math.max(0, ...prose.filter((p) => p.width === 1440).map((p) => p.cpl)) },
      proseAdvanceEm: advances.length ? Number((advances.reduce((a, b) => a + b, 0) / advances.length).toFixed(3)) : null,
    },
  };
}

export async function runMeasure(argv) {
  const at = (flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined);
  const base = at("--measure");
  const routes = at("--routes")?.split(",") ?? DEFAULT_ROUTES;
  const pages = await measureSite(base, routes);
  const result = evaluateMeasurements(pages, at("--identity"));
  if (routes === DEFAULT_ROUTES && result.summary.routes && !result.summary.primaryBuilds.length) {
    result.errors.push("No primary actions found across the default routes. Check the shared Button selector.");
  }
  if (result.summary.identity === "cadence") {
    const { rawTextStyles, cadenceRecipes, inheritedTextStyles, textStyles } = result.summary;
    const limit = RUNTIME_BUDGETS.textStyles;
    console.log("Raw computed text styles: " + rawTextStyles + ". After responsive checks: " + textStyles +
      " total (" + cadenceRecipes + "/" + limit + " Cadence, " + inheritedTextStyles + "/" + limit + " inherited).");
  }
  const out = at("--json");
  if (out) fs.writeFileSync(out, JSON.stringify(pages));
  return result;
}
