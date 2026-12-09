const test = require("node:test");
const assert = require("node:assert/strict");
const { main, parseLookbackMinutes } = require("../scripts/sentry-github-backup.cjs");

test("scheduled checks span long gaps and deduplicate across both providers' pages", async (t) => {
  const before = { ...process.env };
  t.after(() => { process.env = before; });
  Object.assign(process.env, {
    GITHUB_EVENT_NAME: "workflow_dispatch", RIYP_ALERT_LOOKBACK_MINUTES: "120",
    RIYP_SENTRY_READ_TOKEN: "synthetic", GITHUB_TOKEN: "synthetic", GITHUB_REPOSITORY: "example/test",
  });
  assert.equal(parseLookbackMinutes(), 120);
  process.env.GITHUB_EVENT_NAME = "schedule";
  assert.equal(parseLookbackMinutes(), 2880);
  const issue = (id, hours) => ({
    id, shortId: `APP-${id}`, level: "error", title: "private diagnostic data",
    lastSeen: new Date(Date.now() - hours * 3600000).toISOString(),
    permalink: `https://sentry.io/issues/${id}/`,
  });
  const created = [];
  t.mock.method(globalThis, "fetch", async (input, options) => {
    const url = new URL(input);
    if (url.hostname === "sentry.io") {
      if (url.searchParams.has("cursor")) {
        assert.equal(url.searchParams.get("cursor"), "page2");
        return Response.json([issue("2", 27), issue("3", 50)]);
      }
      return Response.json([issue("1", 1)], { headers: {
        link: '<https://example.invalid/>; rel="next"; results="true"; cursor="page2"',
      } });
    }
    assert.equal(url.hostname, "api.github.com");
    if (options.method === "POST") {
      created.push(JSON.parse(options.body));
      return Response.json({});
    }
    return Response.json(url.searchParams.get("page") === "1"
      ? Array.from({length: 100}, () => ({ title: "Unrelated change", pull_request: {} }))
      : [{ title: "[Sentry APP-1] Production error detected" }]);
  });
  await main();
  assert.deepEqual(created.map(x => x.title), ["[Sentry APP-2] Production error detected"]);
  assert.doesNotMatch(created[0].body, /private diagnostic data/);
});
