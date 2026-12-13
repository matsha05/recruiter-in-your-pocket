import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import { CADENCE_ROLES, cadenceComponentsAt, cadenceFontShorthand, cadenceModuleErrors, cadenceRoleAt } from "../scripts/qa/design-system-cadence.mjs";
import { validateCadence, validateIdentitySwitch } from "../scripts/qa/design-system-runtime.mjs";
import { shadowUtilities } from "../scripts/qa/design-system-budgets.mjs";
import { evaluateMeasurements } from "../scripts/qa/design-system-measure.mjs";

test("shadow checks distinguish classes from code and comments", () => {
  const source = [
    "// shadow-lg",
    "const [primary, shadow] = keys;",
    "const script = `local shadow = redis.call('GET', KEYS[2])`;",
    'const view = <div className={cn("hover:shadow-sm", `p-2 ${extra} shadow-[0_1px_2px_black]`)} />;',
  ].join("\n");
  assert.deepEqual(shadowUtilities(source, "example.tsx"), ["shadow-sm", "shadow-[0_1px_2px_black]"]);
  assert.deepEqual(shadowUtilities('<div className="data-[state=open]:shadow" />', "plain.tsx"), ["shadow"]);
});

test("rendered text accepts current role sizes and flags off-scale values", () => {
  const styles = ["22px", "60px", "52px"].map((size) => ({ size, weight: "400", tag: "p", text: "Example" }));
  const { errors } = evaluateMeasurements([{ route: "/", width: 390, styles, prose: [], primaries: [] }]);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /Off-scale size 52px/);
});

test("primary buttons follow their local theme and share one shape", () => {
  const regular = { h: 60, size: "18px", weight: "600", radius: "9999px", color: "white", expectedColor: "white", background: "green", expectedBackground: "green" };
  const inverted = { ...regular, color: "green", expectedColor: "green", background: "white", expectedBackground: "white" };
  const check = (other) => evaluateMeasurements([{ route: "/", width: 390, styles: [], prose: [], primaries: [regular, other] }]).errors;
  assert.deepEqual(check(inverted), []);
  assert.match(check({ ...inverted, color: "white" })[0], /colors differ/);
  assert.match(check({ ...inverted, radius: "5px" })[0], /2 builds/);
});

const read = path => fs.readFileSync(new URL("../" + path, import.meta.url), "utf8");
const css = read("app/cadence.css");

test("Cadence is explicitly opt-in and shared controls expose busy and disabled states", () => {
  const flags = read("lib/launch/flags.ts");
  const layout = read("app/layout.tsx");
  const button = read("components/ui/button.tsx");
  assert.deepEqual(validateIdentitySwitch(flags, layout, button), []);
  assert.match(validateIdentitySwitch(flags.replace("NEXT_PUBLIC_ENABLE_CADENCE", "OTHER"), layout, button)[0], /explicit/);
  assert.match(validateIdentitySwitch(flags, layout.replace("data-identity=", "data-theme="), button)[0], /root layout/);
  assert.match(validateIdentitySwitch(flags, layout, button.replace("disabled || isLoading", "disabled"))[0], /disabled/);
});

test("Cadence pins the opt-in palette, fallback aliases, fluid roles, control states and motion", () => {
  assert.deepEqual(validateCadence(css), []);
  for (const [original, replacement, message] of [
    [/#102c26/i, "#032115", /--riyp-ink/],
    [/--pen:\s*[^;]+/, "--pen: 0 0% 50%", /--pen/],
    ["--riyp-weight-display: 460", "--riyp-weight-display: 600", /--riyp-weight-display/],
    [/clamp\(33px,\s*9.75vw,\s*52px\)/, "clamp(33px,2vw,52px)", /riyp-type-title font/],
    ['"opsz" 49', '"opsz" 32', /font-variation-settings/],
    ["[data-button]:disabled", "[data-button]:hover", /disabled/],
    ["[data-button]):focus-visible", "[data-button]):focus", /focus-visible/],
    ["--riyp-motion-score-time: 1100ms", "--riyp-motion-score-time: 0ms", /motion-score-time/],
    ["prefers-reduced-motion: reduce", "prefers-reduced-motion: no-preference", /prefers-reduced-motion/],
  ]) {
    const mutated = css.replace(original, replacement);
    assert.notEqual(mutated, css, "Update the fixture for " + original);
    assert.match(validateCadence(mutated).join("\n"), message);
  }
  assert.deepEqual(validateCadence(css + '\nhtml[data-identity="cadence"]:has(.note) body {padding-bottom: 0}'), []);
  assert.match(validateCadence(css + '\nhtml[data-identity="cadence"] .note, .leaked {color: inherit}').join("\n"), /Unscoped/);
  assert.match(validateCadence(css + '\nhtml[data-identity="cadence"] .note {color: #102c26}').join("\n"), /Hardcoded/);
});

const page = { route: "/", identity: "cadence", width: 390, styles: [], primaries: [], prose: [] };
const title = {
  role: "title", family: "Source Serif 4", weight: "460", size: "38.025px",
  leading: "40.1164px", spacing: "-1.3689px", tag: "h1", text: "Example",
};

test("Cadence checks a complete role at its own viewport, including the 820px boundary", () => {
  assert.equal(cadenceRoleAt("title", 820).size, 52);
  assert.equal(cadenceRoleAt("title", 821).size, 44);
  assert.equal(cadenceRoleAt("label", 390).leading, 22);
  assert.equal(cadenceRoleAt("input", 320).size, 16);
  assert.equal(cadenceRoleAt("number", 1440, true).size.toFixed(3), "47.088");
  const check = edits => evaluateMeasurements([{ ...page, styles: [{ ...title, ...edits }] }]).errors;
  assert.deepEqual(check({}), []);
  for (const [field, value] of Object.entries({ weight: "565", size: "38px", leading: "38px", spacing: "normal", family: "Georgia" })) {
    assert.match(check({ [field]: value })[0], new RegExp("title " + field));
  }
  assert.match(evaluateMeasurements([{ ...page, styles: [title], loadedFonts: [] }]).errors[0], /failed to load/);
  assert.match(evaluateMeasurements([page], "highlighter").errors[0], /expected highlighter/);
  assert.match(evaluateMeasurements([{ ...page, identity: "highlighter", styles: [title] }]).errors[0], /Unexpected Cadence/);
});

test("Cadence primaries use the local surface, minimum target, disabled state and motion preference", () => {
  const primary = { h: 46, minHeight: "46px", step: "lg", weight: "565", size: "15px", radius: "999px", color: "#ffffff", background: "#102c26" };
  const ink = { ...primary, dark: true, color: "#102c26", background: "#d5f86a" };
  const disabled = { ...ink, busy: true, disabled: true, color: "#c8d9cf", background: "#204238" };
  const check = (...primaries) => evaluateMeasurements([{ ...page, primaries }]).errors;
  assert.deepEqual(check(primary, ink, disabled), []);
  assert.match(check({ ...ink, color: primary.color })[0], /colors differ/);
  assert.match(check({ ...primary, busy: true })[0], /must be disabled/);
  assert.match(check({ ...primary, minHeight: "44px" })[0], /46px minimum/);
  assert.match(evaluateMeasurements([{ ...page, motion: true }]).errors[0], /reduced motion/);
});

test("Cadence font shorthand requires named weights, steps and families", () => {
  const shorthand = "var(--riyp-weight-prose) var(--riyp-size-entry-title)/1.04 var(--riyp-reading)";
  assert.equal(cadenceFontShorthand(shorthand), true);
  for (const bad of [shorthand.replace("prose", "bold"), shorthand.replace("entry-title", "unplanned"), shorthand.replace("var(--riyp-size-entry-title)", "32px"), shorthand.replace("reading", "brand")]) {
    assert.equal(cadenceFontShorthand(bad), false);
  }
});

test("Component CSS cannot silently redefine Cadence or use missing tokens", () => {
  const known = new Set(["--riyp-paper", "--riyp-pill"]);
  assert.deepEqual(cadenceModuleErrors(".note { color: var(--riyp-paper) }", known), []);
  const invalid = ".note { --riyp-pill: 30px; color: var(--riyp-pper) }";
  assert.deepEqual(cadenceModuleErrors(invalid, known), ["Redefined system token --riyp-pill", "Undefined token --riyp-pper"]);
});

test("Child text inherits its complete recipe and still detects a local override", () => {
  const child = { ...title, tag: "span" };
  const sample = styles => evaluateMeasurements([{ ...page, styles }]);
  assert.equal(sample([title, child]).summary.textStyles, 1);
  assert.match(sample([title, { ...child, leading: "42px" }]).errors[0], /title leading/);
});

test("A named role cannot be silently overridden by a second declaration", () => {
  const override = '\nhtml[data-identity="cadence"] .riyp-type-title {font-weight: var(--riyp-weight-strong)}';
  assert.match(validateCadence(css + override).join("\n"), /riyp-type-title.*font-weight/);
});

test("HTTP failures and wrong builds fail the run without contributing phantom styles", () => {
  const rejected = {
    ...page, width: 1440, identity: "highlighter", styles: [{ ...title, size: "99px" }],
    primaries: [{ h: 12 }], prose: [{ inRail: true, cpl: 120 }], motion: true,
  };
  const valid = { ...page, status: 200, styles: [title] };
  const result = evaluateMeasurements([
    { ...rejected, route: "/pricing", status: 503 },
    { ...rejected, route: "/workspace", status: 200 },
    valid,
  ], "cadence");
  assert.deepEqual(result.errors, [
    "/pricing @1440: expected HTTP 200, got HTTP 503",
    "/workspace @1440: expected cadence but loaded highlighter",
  ]);
  assert.deepEqual(result.summary, evaluateMeasurements([valid]).summary);
});

test("Only the intentional not-found probe expects and measures HTTP 404", () => {
  const missing = { ...page, route: "/this-page-does-not-exist", status: 404, styles: [title] };
  const result = evaluateMeasurements([missing]);
  assert.deepEqual(result.errors, []);
  assert.equal(result.summary.textStyles, 1);
  assert.match(evaluateMeasurements([{ ...missing, route: "/help" }]).errors[0], /expected HTTP 200, got HTTP 404/);
  assert.match(evaluateMeasurements([{ ...missing, status: 200 }]).errors[0], /expected HTTP 404, got HTTP 200/);
  assert.match(evaluateMeasurements([{ ...missing, status: null }]).errors[0], /no response/);
});

test("Cadence can only group complete, responsive component treatments", () => {
  const measured = [390, 1440].map(width => {
    const recipe = "section-title";
    const { family, weight, size, leading, spacing } = cadenceComponentsAt(width)[recipe];
    return {
      ...page, width, styles: [{ recipe, family, weight, size: size + "px", leading: leading + "px", spacing: spacing + "px", text: "Section", tag: "h2" }],
    };
  });
  const valid = evaluateMeasurements(measured);
  assert.deepEqual(valid.errors, []);
  assert.equal(valid.summary.rawTextStyles, 2);
  assert.equal(valid.summary.cadenceRecipes, 1);
  assert.equal(valid.summary.inheritedTextStyles, 0);
  measured[1].styles[0].leading = "55px";
  assert.match(evaluateMeasurements(measured).errors[0], /section-title leading/);
  const anonymous = { ...title, surface: true, role: undefined };
  assert.match(evaluateMeasurements([{ ...page, styles: [anonymous] }]).errors[0], /Unreviewed/);
  assert.match(evaluateMeasurements([{ ...page, styles: [{ ...anonymous, recipe: "my-title" }] }]).errors[0], /my-title/);
});

test("Each build retains its own type limit and the raw total stays visible", () => {
  const inherited = Array.from({ length: 40 }, (_, i) => ({
    tag: "p", text: "Shared", size: "16px", family: "Hanken Grotesk", weight: "435", leading: (20 + i) + "px",
  }));
  const trial = styles => evaluateMeasurements([{ ...page, styles }]);
  const mixed = trial([...inherited, title]);
  assert.deepEqual(mixed.errors, []);
  assert.equal(mixed.summary.textStyles, 41);
  assert.equal(mixed.summary.rawTextStyles, 41);
  assert.equal(mixed.summary.inheritedTextStyles, 40);
  assert.equal(mixed.summary.cadenceRecipes, 1);
  const extra = [...inherited, { ...inherited[0], leading: "62px" }];
  assert.match(trial([...extra, title]).errors[0], /41 distinct text styles exceed the budget of 40/);
  const original = extra.map(s => ({ ...s, family: "Schibsted Grotesk", weight: "400" }));
  assert.match(evaluateMeasurements([{ ...page, identity: "highlighter", styles: original }]).errors[0], /exceed the budget of 40/);
  assert.ok(CADENCE_ROLES.length + Object.keys(cadenceComponentsAt(390)).length <= 40);
  assert.match(trial([{ ...inherited[0], family: "Arial" }]).errors[0], /Unexpected inherited font/);
  assert.match(trial([{ ...inherited[0], size: "15.5px" }]).errors[0], /Off-scale/);
});

test("Selected tabs, compact buttons and separate score bands are checked at their local sizes", () => {
  const style = { family: "Hanken Grotesk", tag: "button", surface: true, weight: "565", text: "Action" };
  const check = edits => evaluateMeasurements([{ ...page, styles: [{ ...style, ...edits }] }]).errors;
  const idle = { role: "navigation", selected: false, size: "14px", leading: "18.48px", spacing: "-0.168px" };
  const header = { button: "secondary", inHeader: true, size: "14px", leading: "17.36px", spacing: "-0.168px" };
  assert.deepEqual(check(idle), []);
  assert.match(check({ ...idle, selected: true })[0], /selected/);
  assert.deepEqual(check(header), []);
  assert.match(check({ ...header, weight: "610" })[0], /compact-action weight/);
  assert.equal(cadenceComponentsAt(390)["sample-band"].size, 17);
  assert.equal(cadenceComponentsAt(390)["score-band"].size, 16);
  assert.equal(cadenceComponentsAt(320)["score-band"].size, 14);
});
