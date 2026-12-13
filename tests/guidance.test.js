const assert = require("node:assert/strict");
const { existsSync, readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const read = (file) => readFileSync(path.join(root, file), "utf8");

// Resolve commands from each guide’s package, honoring explicit npm prefixes.
const guides = {
  "AGENTS.md": ".",
  "README.md": ".",
  "web/AGENTS.md": "web",
  "web/README.md": "web",
  "extension/AGENTS.md": "extension",
};

for (const [file, cwd] of Object.entries(guides)) {
  test(`${file} links and npm commands resolve`, () => {
    const text = read(file);
    for (const [, href] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^(?:https?:|#)/.test(href)) continue;
      const target = decodeURIComponent(href.split("#")[0]);
      assert.ok(existsSync(path.resolve(root, path.dirname(file), target)), href);
    }
    for (const [, command, prefix] of text.matchAll(/\bnpm (?:run ([\w:-]+)|test)\b(?: --prefix ([\w./-]+))?/g)) {
      const manifest = path.join(cwd, prefix || ".", "package.json");
      const { scripts } = JSON.parse(read(manifest));
      assert.ok(scripts[command || "test"], `${manifest} lacks ${command || "test"}`);
    }
  });
}

for (const file of [".env.example", "web/env.example"]) {
  test(`${file} defines each setting once`, () => {
    const seen = new Set();
    for (const [, key] of read(file).matchAll(/^([A-Z_][A-Z_0-9]*)=/gm)) {
      assert.ok(!seen.has(key), `Duplicate ${key}`);
      seen.add(key);
    }
  });
}
