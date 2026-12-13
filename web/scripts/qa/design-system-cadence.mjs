import postcss from "postcss";

// Independent expectations keep accidental edits to both the token and its use visible.
// The default identity's twelve roles and 400/600/800 checks remain in design-system-budgets.
export const CADENCE_WEIGHTS = { resume: 420, prose: 435, display: 460, caption: 475, emphasis: 520, action: 565, control: 610, strong: 650 };
const tracking = { prose: -.005, control: -.012, excerpt: -.018, subhead: -.024, display: -.036, heading: -.04, digit: -.05, normal: 0, overline: .155 };
export const CADENCE_COLORS = {
  ink: "#102c26", paper: "#fafbf7", spruce: "#21634f", mist: "#e5ece6", citron: "#d5f86a", surface: "#ffffff",
  secondary: "#465f55", rule: "#cfdad2", control: "#71867b", danger: "#913d29", hover: "#edf3ea", "on-ink": "#c8d9cf",
  "ink-line": "#82998d", "ink-hover": "#204238", "ink-warn": "#ffcfbb", bright: "#e1ff82", remainder: "#dce5dc", thread: "#518e77",
};
const semantic = {
  page: "paper", document: "surface", text: "ink", "text-secondary": "secondary", evidence: "citron", link: "spruce",
  action: "ink", "action-text": "surface", "action-hover": "spruce", selection: "mist", divider: "rule",
  "field-edge": "control", focus: "spruce", error: "danger", "dark-background": "ink", "dark-text": "paper",
  "dark-secondary": "on-ink", "dark-action": "citron", "dark-action-text": "ink", "dark-hover": "bright",
  "dark-field": "ink-line", "dark-focus": "citron", "dark-error": "ink-warn", connector: "thread",
};
const tokens = {
  ...CADENCE_COLORS, reading: '"Source Serif 4", Georgia, serif', interface: '"Hanken Grotesk", Arial, sans-serif',
  detail: "1.5px", marker: "0 0 0 1.5px var(--riyp-use-evidence)", sheet: "6px", field: "8px", pill: "999px", target: "44px", primary: "48px", "primary-compact": "46px",
  "focus-width": "3px", "focus-offset": "4px", "layout-compactMax": "820px",
  "layout-gutter": "clamp(20px,5.25vw,80px)", "layout-rail": "1152px", "layout-prose": "66ch",
  "layout-mastCompact": "66px", "layout-mastWide": "90px",
  "layout-wordmarkCompact": "clamp(146px,45.5vw,186px)", "layout-wordmarkWide": "clamp(202px,16vw,234px)",
  wash: "linear-gradient(120deg,#fff 25%,#fefefb)",
  shadow: "0 0 0 1px #173e2917, 0 2px 4px #15372507, 0 7px 18px -8px #143a2b1c",
  overlay: "0 12px 44px -12px #0d251b35",
  "motion-hover": "180ms", "motion-arrow": "220ms", "motion-ease": "cubic-bezier(.2,.72,.22,1)",
  "motion-score-delay": "120ms", "motion-score-time": "1100ms", "motion-edit-home": "590ms",
  "motion-edit-row": "435ms", "motion-trace": "480ms", "motion-band-start": "0.84",
};
const spaces = { unit: 4, icon: 8, label: 12, related: 16, gutter: 20, action: 24, inset: 28, group: 32, break: 40, section: 48, chapter: 64 };
for (const [name, size] of Object.entries(spaces)) tokens["space-" + name] = size + "px";
for (const [name, color] of Object.entries(semantic)) tokens["use-" + name] = "var(--riyp-" + color + ")";
for (const [name, weight] of Object.entries(CADENCE_WEIGHTS)) tokens["weight-" + name] = String(weight);
for (const [name, spacing] of Object.entries(tracking)) tokens["tracking-" + name] = spacing + "em";

// Weight, wide size/leading, compact size/leading, tracking, serif optical sizes.
const roles = {
  title: ["display", "clamp(44px,5.08vw,76px)/1.06", "clamp(33px,9.75vw,52px)/1.055", "display", 49, 38],
  name: ["emphasis", "clamp(32px,2.82vw,44px)/1.11", "28px/1.11", "display", 34],
  excerpt: ["resume", "clamp(17px,1.28vw,19px)/1.435", "16px/1.36", "prose", 17, 16],
  verdict: ["display", "clamp(47px,4.55vw,65px)/1.085", "clamp(29px,8.83vw,42px)/1.095", "display", 46, 36],
  quote: ["prose", "clamp(22px,1.95vw,28px)/1.32", "clamp(19px,5vw,23px)/1.32", "excerpt", 24],
  article: ["prose", "clamp(18px,1.48vw,20px)/1.6", "clamp(18px,4.7vw,20px)/1.54", "prose", 18],
  observation: ["action", "clamp(29px,2.92vw,43px)/1.12", "clamp(26px,7.45vw,34px)/1.12", "heading"],
  question: ["action", "clamp(29px,2.55vw,40px)/1.125", "clamp(24px,6.6vw,31px)/1.13", "heading"],
  explanation: ["prose", "clamp(17px,1.35vw,20px)/1.51", "16.5px/1.43", "prose"],
  body: ["prose", "clamp(17px,1.35vw,20px)/1.5", "16.5px/1.45", "prose"],
  caption: ["caption", "14px/1.42", null, "normal"],
  label: ["strong", "15px/22px", "14px/22px", "normal"],
  action: ["action", "16px/1.24", "15px/1.24", "control"],
  input: ["prose", "16px/1.45", null, "normal"],
  navigation: ["action", "15px/1.32", "14px/1.32", "control"],
  control: ["control", "15.5px/1.24", "15px/1.24", "control"],
  number: ["emphasis", "clamp(42px,4.2vw,62px)/1", "clamp(23px,7.1vw,30px)/1", "digit"],
  "figure-title": ["control", "clamp(23px,2.2vw,29px)/1.15", "24px/1.14", "display"],
  "figure-caption": ["display", "15px/1.47", "14px/1.47", "normal"],
};
export const CADENCE_ROLES = Object.keys(roles);
const sizes = {
  "size-price": ["clamp(35px,3vw,48px)"], "size-prompt": ["clamp(21px,1.74vw,27px)"],
  "size-subhead": ["clamp(23px,2vw,31px)", "clamp(22px,6.2vw,28px)"],
  "size-passage": ["clamp(49px,4.8vw,71px)", "clamp(27px,7.48vw,43px)"],
  "size-summary": ["clamp(17px,1.35vw,20px)"], "size-signature": ["clamp(26px,2.8vw,42px)"],
  "size-entry-title": ["clamp(48px,4.88vw,74px)", "clamp(34px,10.9vw,55px)"],
  "size-entry-lead": ["clamp(18px,1.48vw,23px)", "18px"], "size-entry-quote": ["clamp(21px,1.6vw,25px)", "19px"],
  "size-entry-role": ["18px", "16px"], "size-byline": ["clamp(19px,1.57vw,23px)", "16.5px"],
  "size-section-title": ["clamp(36px,4.05vw,60px)", "clamp(32px,8.7vw,44px)"],
  "type-score-sample-size": ["clamp(38px,3.27vw,54px)"], "type-score-band-size": ["20px", "16px", "14px"],
  "type-score-sample-band-size": ["17px"], "type-score-print-size": ["20pt"],
  "size-overline": ["11px"], "size-caption": ["14px"], "size-label": ["15px"], "size-input": ["16px"],
  "size-role": ["18px"], "size-name-compact": ["26px"], "size-name-small": ["23px"],
};
export function isCadenceSize(value) {
  const token = value.match(/^var\(--riyp-([\w-]+)\)$/)?.[1];
  return Object.hasOwn(sizes, token) || token === "action-size";
}
export function cadenceFontShorthand(value) {
  const font = value.match(/^var\(--riyp-weight-([a-z]+)\)\s+(var\(--riyp-[\w-]+\))\s*\/\s*([\d.]+)\s+var\(--riyp-(reading|interface)\)$/);
  return Boolean(font && Object.hasOwn(CADENCE_WEIGHTS, font[1]) && isCadenceSize(font[2]) && Number(font[3]) >= 1);
}

// These are reviewed local treatments, not alternate free-form size and
// weight scales. Each is tied to a component marker, control or score band.
export function cadenceComponentsAt(width, height = 900) {
  const compact = width <= 820;
  const size = name => {
    const [wide, narrow, tiny] = sizes[name];
    return pixels((width <= 370 && tiny) || (compact && narrow) || wide, width);
  };
  const make = (family, weight, px, leading, track) => ({
    family, weight: String(CADENCE_WEIGHTS[weight]), size: px, leading: px * leading,
    ...(track && { spacing: px * tracking[track] }),
  });
  const sans = (...args) => make("Hanken Grotesk", ...args);
  const serif = (...args) => make("Source Serif 4", ...args);
  return {
    byline: sans("prose", compact && height <= 810 ? 16 : size("size-byline"), 1.42, "control"),
    "section-title": serif("display", size("size-section-title"), 1.08, "display"),
    overline: sans("strong", size("size-overline"), 1.3, "overline"),
    "resume-role": sans("strong", width <= 368 ? 15 : width <= 1130 ? 16 : 18, 1.26, "subhead"),
    "resume-mark": serif("emphasis", cadenceRoleAt("excerpt", width).size, 1.2, "prose"),
    "quote-mark": serif("emphasis", cadenceRoleAt("quote", width).size, 1.08, "excerpt"),
    prompt: sans("action", size("size-prompt"), 1.22, "subhead"),
    subhead: sans("action", size("size-subhead"), 1.2, "subhead"),
    passage: serif("prose", size("size-passage"), compact ? 1.18 : 1.12, "display"),
    "passage-mark": serif("display", size("size-passage"), 1.07, "display"),
    price: serif("display", size("size-price"), 1, "display"),
    summary: sans("action", size("size-summary"), 1.34, "excerpt"),
    signature: serif("display", size("size-signature"), 1.18, "display"),
    "entry-title": serif("prose", size("size-entry-title"), 1.04, "digit"),
    "entry-lead": sans("prose", size("size-entry-lead"), 1.45),
    "entry-quote": serif("prose", size("size-entry-quote"), 1.37, "excerpt"),
    picker: sans("control", width <= 376 ? 15 : size("size-entry-role"), 1.3, "excerpt"),
    "entry-role": sans("strong", size("size-entry-role"), 1.3, "excerpt"),
    "compact-action": sans("action", 15, 1.24, "control"),
    "score-band": sans("control", size("type-score-band-size"), 1.22, "subhead"),
    "sample-band": sans("control", size(compact ? "type-score-sample-band-size" : "type-score-band-size"), 1.45, "subhead"),
  };
}


const scope = 'html[data-identity="cadence"]';
export function cadenceRoleSelector(selector) {
  return selector.match(/^html\[data-identity=["']cadence["']\]\s+\.riyp-type-([\w-]+)$/)?.[1];
}

function roleAt(name, compact) {
  const [weight, wide, narrow, spacing, wideOpsz, narrowOpsz] = roles[name];
  const measure = (compact && narrow) || wide;
  const opsz = compact && narrowOpsz ? narrowOpsz : wideOpsz;
  const track = name === "question" && compact ? "display" : spacing;
  return { weight, measure, opsz, track };
}

export function pixels(value, width) {
  if (/^[\d.]+px$/.test(value)) return parseFloat(value);
  const match = value.match(/^clamp\(([\d.]+)px,\s*([\d.]+)vw,\s*([\d.]+)px\)$/);
  if (!match) return NaN;
  const [, min, vw, max] = match.map(Number);
  return Math.min(max, Math.max(min, width * vw / 100));
}

export function cadenceRoleAt(name, width, sampleScore = false) {
  const { weight, measure, opsz, track } = roleAt(name, width <= 820);
  const [size, leading] = measure.split("/");
  const px = pixels(sampleScore && name === "number" && width > 820 ? sizes["type-score-sample-size"][0] : size, width);
  return {
    family: opsz ? "Source Serif 4" : "Hanken Grotesk", weight: String(CADENCE_WEIGHTS[weight]), size: px,
    leading: leading.endsWith("px") ? parseFloat(leading) : px * Number(leading), spacing: px * tracking[track],
  };
}

function normalize(value) {
  return value.replaceAll("'", '"').replace(/\s+/g, " ").replace(/\s*([,/])\s*/g, "$1").replace(/#[a-f\d]+/ig, hex => hex.toLowerCase());
}

// Components may change local action colors on Ink but cannot redefine the
// palette, typography, geometry or motion behind a shared token.
export function cadenceModuleErrors(source, definitions) {
  if (!source.includes("--riyp-")) return [];
  const issues = new Set();
  const sheet = postcss.parse(source);
  sheet.walkDecls(({ prop, value }) => {
    const token = prop.slice("--riyp-".length);
    if (prop.startsWith("--riyp-") && (Object.hasOwn(tokens, token) || Object.hasOwn(sizes, token))) {
      issues.add("Redefined system token " + prop);
    }
    for (const [, name] of value.matchAll(/var\(\s*(--riyp-[\w-]+)/g)) {
      if (!definitions.has(name)) issues.add("Undefined token " + name);
    }
  });
  return [...issues];
}

// Every selector in a comma list has its own scope. Compact rules can inherit
// values from the wide recipe, but never from unrelated media queries.
export function validateCadenceCss(css) {
  const errors = [];
  const rules = new Map();
  if (CADENCE_ROLES.length + Object.keys(cadenceComponentsAt(1440)).length > 40) {
    errors.push("Cadence must remain within 40 named text roles and component recipes.");
  }
  const compact = "(max-width:820px)";
  const sheet = postcss.parse(css, { from: "app/cadence.css" });
  sheet.walkRules(rule => {
    const media = rule.parent.type === "atrule" ? rule.parent.params.replace(/\s/g, "") : "";
    for (const raw of rule.selectors) {
      const selector = raw.replaceAll("'", '"');
      if (!selector.startsWith(scope)) {
        errors.push("Unscoped Cadence selector: " + selector);
        continue;
      }
      const name = selector.slice(scope.length).trim();
      const key = media + name;
      if (!rules.has(key)) rules.set(key, new Map());
      if (name.startsWith(".riyp-type-") && !CADENCE_ROLES.includes(cadenceRoleSelector(selector))) {
        errors.push("Unexpected Cadence role: " + name);
      }
      rule.walkDecls(({ prop, value }) => {
        if (name.startsWith(".riyp-type-") && (/^(font-weight|font-size|line-height|font-family)$/.test(prop) || (media && media !== compact))) {
          errors.push(name + " has an unexpected " + prop + " override");
        }
        const token = prop.startsWith("--riyp-") && prop.slice("--riyp-".length);
        const pinned = Object.hasOwn(tokens, token);
        if (pinned && (name || media)) {
          errors.push(prop + " must be " + tokens[token] + " at the Cadence root");
        }
        if (!pinned && /#[\da-f]{3,8}\b/i.test(value)) errors.push("Hardcoded Cadence color on " + prop);
        if (prop.startsWith("--riyp-size-") && !Object.hasOwn(sizes, token)) errors.push("Unknown Cadence size: " + prop);
        rules.get(key).set(prop, normalize(value));
      });
    }
  });

  const requireValue = (name, prop, value, media = "") => {
    const actual = rules.get(media + name)?.get(prop);
    if (actual !== normalize(value)) {
      errors.push("Cadence " + [media, name, prop].filter(Boolean).join(" ") + " should be " + value + " (got " + (actual ?? "missing") + ")");
    }
  };
  for (const [name, value] of Object.entries(tokens)) requireValue("", "--riyp-" + name, value);
  for (const [name, values] of Object.entries(sizes)) {
    values.forEach((value, index) => requireValue("", "--riyp-" + name, value, ["", compact, "(max-width:370px)"][index]));
  }
  for (const name of CADENCE_ROLES) {
    const selector = ".riyp-type-" + name;
    for (const media of ["", compact]) {
      if (media && !roles[name][2] && !rules.has(media + selector)) continue;
      const { weight, measure, opsz, track } = roleAt(name, Boolean(media));
      const font = "var(--riyp-weight-" + weight + ") " + measure + " var(--riyp-" + (opsz ? "reading" : "interface") + ")";
      requireValue(selector, "font", font, media);
      requireValue(selector, "letter-spacing", "var(--riyp-tracking-" + track + ")", media);
      requireValue(selector, "font-synthesis", "none", media);
      if (opsz) requireValue(selector, "font-variation-settings", '"opsz" ' + opsz, media);
      if (name === "number") requireValue(selector, "font-variant-numeric", "tabular-nums", media);
      if (name === "title") requireValue(selector, "word-spacing", media ? "0.022em" : "0.034em", media);
    }
  }

  const faces = { "brand-sans": "interface", body: "interface", display: "reading", editorial: "reading", document: "reading" };
  for (const [name, family] of Object.entries(faces)) requireValue("", "--font-" + name, "var(--riyp-" + family + ")");
  const weights = { display: "display", marketing: "display", heading: "emphasis", title: "control", body: "prose", control: "action", label: "strong" };
  for (const [name, weight] of Object.entries(weights)) requireValue("", "--weight-" + name, "var(--riyp-weight-" + weight + ")");

  const button = "[data-button]";
  for (const dark of [false, true]) {
    const panel = dark ? "[data-ink]" : "";
    const use = dark ? "var(--riyp-use-dark-" : "var(--riyp-use-";
    requireValue(panel, "--riyp-focus", use + "focus)");
    requireValue(panel, "--riyp-button-surface", use + "action)");
    requireValue(panel, "--riyp-button-text", use + "action-text)");
    requireValue(panel, "--riyp-button-hover", use + (dark ? "hover)" : "action-hover)"));
    for (const state of [":disabled", '[aria-disabled="true"]']) {
      const selector = (dark ? panel + " " : "") + button + state;
      requireValue(selector, "color", dark ? "var(--riyp-on-ink)" : "var(--riyp-secondary)");
      requireValue(selector, "background-color", dark ? "var(--riyp-ink-hover)" : "var(--riyp-mist)");
    }
  }
  requireValue("", "--riyp-action-height", "var(--riyp-primary)");
  requireValue("", "--riyp-action-height", "var(--riyp-primary-compact)", compact);
  requireValue("", "--riyp-action-size", "var(--riyp-size-input)");
  requireValue("", "--riyp-action-size", "var(--riyp-size-label)", compact);
  requireValue(button, "min-height", "var(--riyp-target)");
  requireValue(button, "border-radius", "var(--riyp-pill)");
  requireValue(button, "font", "var(--riyp-weight-action) var(--riyp-size-label)/1.24 var(--riyp-interface)");
  requireValue('[data-button-size="lg"]', "min-height", "var(--riyp-action-height)");
  requireValue('[data-button-size="lg"]', "font-size", "var(--riyp-action-size)");
  requireValue('[data-button="primary"]', "color", "var(--riyp-button-text)");
  requireValue('[data-button="primary"]', "background-color", "var(--riyp-button-surface)");
  requireValue('[data-button="primary"]:hover', "background-color", "var(--riyp-button-hover)");
  requireValue('[data-button="secondary"]', "border-color", "var(--riyp-button-edge)");
  requireValue('[data-button="quiet"]', "color", "var(--riyp-button-quiet)");
  requireValue('[data-button][data-loading="true"]', "cursor", "wait");
  const focus = [...rules.keys()].find(selector => selector.endsWith(":focus-visible") && selector.includes(button));
  requireValue(focus ?? ":focus-visible", "outline", "var(--riyp-focus-width) solid var(--riyp-focus)");
  requireValue(focus ?? ":focus-visible", "outline-offset", "var(--riyp-focus-offset)");
  requireValue(button, "transition-duration", "var(--riyp-motion-hover)");
  requireValue(button, "transition-timing-function", "var(--riyp-motion-ease)");
  requireValue(button, "transition", "none", "(prefers-reduced-motion:reduce)");
  requireValue(button, "transform", "none", "(prefers-reduced-motion:reduce)");
  return { errors, aliases: rules.get("") ?? new Map() };
}
