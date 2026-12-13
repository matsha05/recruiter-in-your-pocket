// Presentation only. A separate build can revert the identity without changing
// the report, storage format, access rules or analysis model.
export const cadenceEnabled = process.env.NEXT_PUBLIC_ENABLE_CADENCE === "true";

const TRUE_VALUES = new Set(["1", "true", "yes", "on"]);
const FALSE_VALUES = new Set(["0", "false", "no", "off"]);

function parseFlag(value: string | undefined, defaultValue: boolean) {
  if (!value) return defaultValue;
  const normalized = value.trim().toLowerCase();
  if (TRUE_VALUES.has(normalized)) return true;
  if (FALSE_VALUES.has(normalized)) return false;
  return defaultValue;
}

export function getConfiguredExtensionOrigins() {
  return (process.env.RIYP_EXTENSION_ORIGINS || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

export const requestedLaunchFlags = {
  analytics: parseFlag(process.env.NEXT_PUBLIC_ENABLE_ANALYTICS, false),
  billingUnlock: parseFlag(process.env.NEXT_PUBLIC_ENABLE_BILLING_UNLOCK, false),
  linkedInReview: parseFlag(process.env.NEXT_PUBLIC_ENABLE_LINKEDIN_REVIEW, false),
  extensionSync: parseFlag(process.env.NEXT_PUBLIC_ENABLE_EXTENSION_SYNC, false),
  guestReportSave: parseFlag(process.env.NEXT_PUBLIC_ENABLE_GUEST_REPORT_SAVE, false),
  publicShareLinks: parseFlag(process.env.NEXT_PUBLIC_ENABLE_PUBLIC_SHARE_LINKS, false),
  errorReplay: parseFlag(process.env.NEXT_PUBLIC_ENABLE_ERROR_REPLAY, false),
} as const;

// The browser only receives a build-time yes/no. Server routes still require
// their own configured origins, including when serving a prebuilt bundle.
const extensionConfigured = typeof window === "undefined"
  ? getConfiguredExtensionOrigins().length > 0
  : process.env.RIYP_BUNDLE_EXTENSION_CONFIGURED === "1";

export const launchFlags = {
  ...requestedLaunchFlags,
  extensionSync: requestedLaunchFlags.extensionSync && extensionConfigured,
} as const;

export type LaunchFlagName = keyof typeof launchFlags;

export function isLaunchFlagEnabled(name: LaunchFlagName) {
  return launchFlags[name];
}
