import type { BrowserContext } from "@playwright/test";

/** WebKit authorizes writing on the button click itself. Playwright only
 * exposes its read permission. Exercise the native clipboard in both engines. */
export async function allowClipboardCheck(context: BrowserContext) {
  const engine = context.browser()?.browserType().name();
  await context.grantPermissions(engine === "webkit" ? ["clipboard-read"] : ["clipboard-read", "clipboard-write"]);
}
