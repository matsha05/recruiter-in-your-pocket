const { spawn } = require("child_process");
const path = require("path");
const { startHistoryFixture } = require("../tests/helpers/history-supabase.cjs");

const { startNextServer, withLaunchTestDefaults } = require(path.resolve(process.cwd(), "..", "scripts", "next_server"));

async function main() {
  // The production build is gated separately. Mock journeys use Next dev so
  // the explicitly local anonymous ledger remains available while production
  // continues to fail closed when Redis is unavailable.
  const fixture = await startHistoryFixture();
  let next;
  try {
    next = await startNextServer({ ensureBuild: false, dev: true, testSupabasePort: fixture.port });
    // Finish the first development page compilation before the browser requests
    // its chunks. A healthy API route alone does not establish page readiness.
    const homepage = await fetch(next.baseUrl);
    if (!homepage.ok) throw new Error(`Red-team homepage readiness failed: ${homepage.status}`);
    await homepage.arrayBuffer();

    const playwrightBin = path.join(process.cwd(), "node_modules", ".bin", "playwright");
    const child = spawn(playwrightBin, ["test", "tests/ui/redteam-journeys.spec.ts", "--workers=1"], {
      cwd: process.cwd(),
      env: {
        // Match the test server even when the calling shell normally offers checkout.
        ...withLaunchTestDefaults(process.env),
        PLAYWRIGHT_SKIP_WEB_SERVER: "1",
        PLAYWRIGHT_TEST_BASE_URL: next.baseUrl,
        RIYP_HISTORY_FIXTURE: `http://127.0.0.1:${fixture.port}`,
      },
      stdio: "inherit",
    });

    const exitCode = await new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("exit", (code, signal) => {
        if (signal) {
          console.error(`Red-team browser exited on signal ${signal}.`);
          resolve(1);
          return;
        }
        resolve(code ?? 1);
      });
    });

    process.exitCode = exitCode;
  } finally {
    fixture.close();
    await next?.stop();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
