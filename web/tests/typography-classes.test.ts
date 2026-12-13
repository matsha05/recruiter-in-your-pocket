import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { cn } from "../lib/utils";

// Read the configured scale only in the test. The client utility must not
// pull Tailwind or its plugins into the browser to resolve class names.
const config = createRequire(__filename)("../tailwind.config.js");
for (const role of Object.keys(config.theme.extend.fontSize)) {
  const size = `md:text-${role}`;
  const color = "md:text-foreground";
  assert.equal(cn(size, color), `${size} ${color}`);
  assert.equal(cn("md:text-base", color, size), `${color} ${size}`);
  assert.equal(cn(size, color, "md:text-small"), `${color} md:text-small`);
}

// Real component combinations must retain both type size and semantic color.
assert.equal(cn("text-report-title", "text-foreground"), "text-report-title text-foreground");
assert.equal(cn("text-muted-foreground", "text-data"), "text-muted-foreground text-data");
assert.equal(cn("text-sm", "text-report-title", "text-brand"), "text-report-title text-brand");
assert.equal(cn("md:text-verdict-lead", "md:text-foreground"), "md:text-verdict-lead md:text-foreground");
assert.equal(cn("text-report-title", "text-base"), "text-base");
assert.equal(cn("text-brand", "text-foreground"), "text-foreground");
assert.equal(cn("max-w-lg", "max-w-auth"), "max-w-auth");
assert.equal(cn("rounded-sheet", "rounded-md"), "rounded-md");

console.log("Semantic typography composition passed.");
