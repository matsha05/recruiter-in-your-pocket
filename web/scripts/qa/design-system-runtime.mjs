import fs from "node:fs";
import path from "node:path";
import { CADENCE_COLORS, validateCadenceCss } from "./design-system-cadence.mjs";

const ROOT = process.cwd();

const MARKER_ASSET_BUDGETS = [
  { file: "public/assets/brand/citron-marker-shallow-v3.webp", maxBytes: 50 * 1024 },
  { file: "public/assets/brand/citron-marker-bold-v3.webp", maxBytes: 200 * 1024 },
];

function validateCanonicalPalette(globalsSource) {
  const rootSource = globalsSource.match(/:root\s*\{([\s\S]*?)\n\s*\}/)?.[1] ?? "";
  const tokens = new Map([...rootSource.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((match) => [match[1], match[2].trim()]));
  const expected = {
    "--background": "f4f4f1",
    "--surface-page": "f4f4f1",
    "--card": "ffffff",
    "--secondary": "e9eae6",
    "--foreground": "111513",
    // The main action wears the pen since Nov 11, 2026 (design-system.md §4).
    "--primary": "1f5a46",
    "--text-muted": "5a605c",
    "--muted-foreground": "5a605c",
    // Oct 30, 2026: aqua retired; the pen is the one accent and brass marks the Critical Miss.
    "--pen": "1f5a46",
    "--brand": "1f5a46",
    "--ring": "1f5a46",
    "--brand-tint": "e6f0eb",
    "--surface-sky": "e6f0eb",
    "--highlight": "ffe14d",
    "--brass": "6b5400",
    "--line": "dfe0dc",
    "--control-line": "808983",
    "--input": "808983",
  };
  return validateChannels(tokens, expected);
}

function validateChannels(tokens, expected) {
  const errors = [];
  for (const [token, hex] of Object.entries(expected)) {
    let value = tokens.get(token) ?? "";
    const visited = new Set([token]);
    while (/^var\((--[\w-]+)\)$/.test(value)) {
      const reference = value.slice(4, -1);
      if (visited.has(reference)) break;
      visited.add(reference);
      value = tokens.get(reference) ?? "";
    }
    const match = value.match(/^([\d.]+)\s+([\d.]+)%\s+([\d.]+)%$/);
    if (!match || !match.slice(1).every(value => Number.isFinite(Number(value)))) {
      errors.push(`${token} must resolve to HSL channels compatible with hsl(var(...)).`);
      continue;
    }
    const hue = Number(match[1]) / 60;
    const saturation = Number(match[2]) / 100;
    const lightness = Number(match[3]) / 100;
    const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
    const secondary = chroma * (1 - Math.abs(hue % 2 - 1));
    const offset = lightness - chroma / 2;
    const sectors = [[chroma, secondary, 0], [secondary, chroma, 0], [0, chroma, secondary], [0, secondary, chroma], [secondary, 0, chroma], [chroma, 0, secondary]];
    const rgb = sectors[Math.floor(hue) % 6].map((channel) => Math.round((channel + offset) * 255));
    const target = hex.match(/../g).map((channel) => parseInt(channel, 16));
    if (rgb.some((channel, index) => Math.abs(channel - target[index]) > 1)) {
      errors.push(`${token} must represent the approved color #${hex}.`);
    }
  }

  return errors;
}

export function validateCadence(css) {
  const { errors, aliases } = validateCadenceCss(css);
  const expected = {
    background: "paper", foreground: "ink", primary: "ink", "primary-foreground": "surface",
    secondary: "mist", highlight: "citron", pen: "spruce", ring: "spruce", card: "surface",
    "text-muted": "secondary", line: "rule", "control-line": "control", input: "control", destructive: "danger",
  };
  const hslTargets = Object.fromEntries(Object.entries(expected).map(([name, token]) => ["--" + name, CADENCE_COLORS[token].slice(1)]));
  errors.push(...validateChannels(aliases, hslTargets).map(issue => "Cadence " + issue));
  return errors;
}

export function validateIdentitySwitch(flags, layout, button) {
  const errors = [];
  if (!/export const cadenceEnabled\s*=\s*process\.env\.NEXT_PUBLIC_ENABLE_CADENCE\s*===\s*["']true["']\s*;/.test(flags)) {
    errors.push("Cadence must require an explicit NEXT_PUBLIC_ENABLE_CADENCE=true.");
  }
  if (!/<html\b[^>]*data-identity=\{cadenceEnabled\s*\?\s*["']cadence["']\s*:\s*undefined\}/.test(layout) ||
      !/import ["']\.\/globals\.css["'][\s\S]*import ["']\.\/cadence\.css["']/.test(layout)) {
    errors.push("The root layout must scope Cadence by build and import its CSS after globals.");
  }
  for (const hook of ['data-button={variant ?? "primary"}', 'data-button-size={size ?? "md"}', "disabled={disabled || isLoading}", "aria-busy={isLoading || undefined}", "data-loading={isLoading || undefined}"]) {
    if (!button.includes(hook)) errors.push("Missing shared Button state: " + hook);
  }
  return errors;
}

export function validateRuntimeSystem() {
  const globalsSource = fs.readFileSync(path.join(ROOT, "app", "globals.css"), "utf8");
  const tailwindSource = fs.readFileSync(path.join(ROOT, "tailwind.config.js"), "utf8");
  const errors = validateCanonicalPalette(globalsSource);
  const source = file => fs.readFileSync(path.join(ROOT, file), "utf8");
  errors.push(...validateCadence(source("app/cadence.css")));
  errors.push(...validateIdentitySwitch(source("lib/launch/flags.ts"), source("app/layout.tsx"), source("components/ui/button.tsx")));

  const requiredTokenDefinitions = [
    '--font-brand-sans: "Schibsted Grotesk"',
    '--font-editorial: "Literata"',
    "--font-display: var(--font-brand-sans)",
    "--font-body: var(--font-brand-sans)",
    "--font-mono: var(--font-brand-sans)",
    "--weight-display: 800",
    "--weight-heading: 800",
    "--weight-title: 600",
    "--weight-body: 400",
    "--weight-control: 600",
    "--weight-label: 600",
    "--brand-strong:",
    "--brand-tint:",
    "--surface-sky:",
    "--surface-proof:",
    "--accent-apricot:",
    "--accent-butter:",
    "--text-muted:",
    "--line:",
    "--control-line:",
    "--radius-sheet:",
    "--radius-inset:",
    "--success-surface:",
    "--warning-surface:",
    "--destructive-surface:",
    "--disabled-surface:",
  ];

  for (const token of requiredTokenDefinitions) {
    if (!globalsSource.includes(token)) errors.push(`globals.css missing ${token}`);
  }

  const forbiddenRuntimeClaims = [
    "Brand: Teal",
    "V2.1 Brand: Teal",
    "Sentient (Display)",
    '--font-brand-sans: "Satoshi Variable"',
    "--font-editorial: Georgia",
  ];
  for (const claim of forbiddenRuntimeClaims) {
    if (globalsSource.includes(claim)) errors.push(`globals.css contains stale claim: ${claim}`);
  }

  for (const token of ["brand", "paper", "line", "iris", "surface-sky", "accent-apricot", "accent-butter", "control-line", "error-surface", "success-surface", "warning-surface", "disabled-surface"]) {
    if (!tailwindSource.includes(`${token}:`) && !tailwindSource.includes(`'${token}':`)) {
      errors.push(`tailwind.config.js missing ${token} semantic alias`);
    }
  }

  if (/citron-marker-(?:shallow|bold)-v3\.png/.test(globalsSource)) {
    errors.push("globals.css must use the optimized WebP marker assets");
  }
  for (const { file, maxBytes } of MARKER_ASSET_BUDGETS) {
    // Retired artwork may remain for historical surfaces, but the active
    // visual system must not require a neon marker to be wired into CSS.
    const publicHref = `/${file.replace(/^public\//, "")}`;
    if (!globalsSource.includes(publicHref)) continue;
    const assetPath = path.join(ROOT, file);
    if (!fs.existsSync(assetPath)) {
      errors.push(`missing marker asset: ${file}`);
      continue;
    }
    if (fs.statSync(assetPath).size > maxBytes) {
      errors.push(`${file} exceeds its ${Math.round(maxBytes / 1024)} KB transfer budget`);
    }
  }

  return errors;
}

export function validateFontStack() {
  const layoutPath = path.join(ROOT, "app", "layout.tsx");
  const layoutSource = fs.readFileSync(layoutPath, "utf8");
  const globalsSource = fs.readFileSync(path.join(ROOT, "app", "globals.css"), "utf8");
  const layoutErrors = [];
  const dependencyErrors = [];

  if (/@fontsource-variable\/space-grotesk/.test(layoutSource) || /Satoshi Variable/.test(layoutSource)) {
    layoutErrors.push("The browser layout still imports a retired branded font.");
  }

  const fontFaces = globalsSource.match(/@font-face\s*\{[^}]*\}/g) ?? [];
  const requiredFaces = [
    { family: "Schibsted Grotesk", href: "/fonts/schibsted-grotesk/SchibstedGrotesk-Variable.woff2", weights: "400 900" },
    { family: "Literata", href: "/fonts/literata/Literata-Variable.woff2", weights: "200 900" },
  ];
  const cadenceSource = fs.readFileSync(path.join(ROOT, "app", "cadence.css"), "utf8");
  const cadenceFaces = cadenceSource.match(/@font-face\s*\{[^}]*\}/g) ?? [];
  for (const [family, slug, weights] of [["Hanken Grotesk", "hanken-grotesk", "100 900"], ["Source Serif 4", "source-serif-4", "200 900"]]) {
    const license = path.join(ROOT, "public/fonts/cadence", slug + "-OFL.txt");
    if (!fs.existsSync(license) || !/SIL OPEN FONT LICENSE/i.test(fs.readFileSync(license, "utf8"))) dependencyErrors.push("Missing font license for " + family);
    for (const suffix of ["", "-latin-ext"]) requiredFaces.push({ family, href: "/fonts/cadence/" + slug + suffix + ".woff2", weights });
  }
  for (const { family, href, weights } of requiredFaces) {
    const faces = href.startsWith("/fonts/cadence/") ? cadenceFaces : fontFaces;
    const fontFace = faces.find(face => face.includes(href)) ?? "";
    if (href.includes("-latin-ext") && !/unicode-range:\s*U\+0100-02BA,[^;]+U\+20AD-20C4/.test(fontFace)) {
      layoutErrors.push("Check extended Latin coverage for " + family);
    }
    if (!href.includes("-latin-ext") && !layoutSource.includes(href)) layoutErrors.push("Missing layout preload for " + family);
    for (const declaration of [
      `font-family: "${family}"`,
      `url("${href}")`,
      'format("woff2")',
      `font-weight: ${weights}`,
      "font-style: normal",
      "font-display: swap",
    ]) {
      if (!fontFace.includes(declaration)) {
        layoutErrors.push(`The local ${family} @font-face is missing ${declaration}.`);
      }
    }

    const fontAsset = path.join(ROOT, "public", href.replace(/^\//, ""));
    if (!fs.existsSync(fontAsset) || fs.readFileSync(fontAsset).toString("ascii", 0, 4) !== "wOF2") {
      dependencyErrors.push(`Missing local font asset: public${href}`);
    }
  }
  if (fontFaces.some((face) => /font-family:\s*["']Satoshi Variable["']/.test(face))) {
    layoutErrors.push("globals.css still declares the retired Satoshi face.");
  }

  return { dependencyErrors, layoutErrors };
}
