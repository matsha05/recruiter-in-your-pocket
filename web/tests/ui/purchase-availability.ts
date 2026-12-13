import { isLaunchFlagEnabled } from "../../lib/launch/flags";

// Set both switches on the server and the test runner. A sales pause
// leaves purchase recovery, billing history and existing access enabled.
export const billingEnabled = isLaunchFlagEnabled("billingUnlock");
export const purchasesEnabled = billingEnabled && !/^(true|yes|on|1)$/i.test(
  (process.env.RIYP_DISABLE_NEW_PURCHASES ?? "").trim(),
);
