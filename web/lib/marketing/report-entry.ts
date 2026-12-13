import type { AuthUser } from "@/components/providers/AuthProvider";
import { accountBalanceLine, isBalanceKnown } from "@/lib/billing/accountPassStatus";
import { isUnlimitedPassTier } from "@/lib/billing/entitlements";
import { NEW_REPORT_HREF } from "@/lib/navigation";

/** A guest may have a report to recover. Only a deliberate new start bypasses it. */
export function reportEntry(user: AuthUser | null, checking: boolean) {
  // A free allowance can arrive even when the separate pass lookup failed.
  // A paid pass takes priority, so the allowance alone cannot promise a free run.
  const missingPass = user && (!user.membership || (user.membership === "credit" && !user.paidUsesLeft));
  if (checking || missingPass || (user && !isBalanceKnown(user))) {
    return { href: "/workspace", label: "Open workspace", compact: "Workspace", free: false, known: false };
  }
  if (!user || (user.membership === "free" && Number(user.freeUsesLeft) > 0)) {
    return { href: "/workspace", label: "Get your free report", compact: "Free report", free: true, known: true };
  }
  return { href: NEW_REPORT_HREF, label: "New report", compact: "New report", free: false, known: true };
}

/** Someone who can revisit a report but has no new reviews should land in My reports. */
export function reportOffer(user: AuthUser | null, checking: boolean) {
  const entry = reportEntry(user, checking);
  const account = entry.known && !entry.free ? user : null;
  const history = account?.membership === "free";
  const followUp = history
    ? account.postingReads ? "You can still check the same resume against job postings from My reports." : "You can still open a saved report, edit a line or download the PDF."
    : "Bring a new resume or see how your edits changed the first impression.";
  return {
    ...entry,
    ...(history ? { href: "/reports", label: "My reports", compact: "My reports" } : {}),
    balance: history && !account.postingReads ? "You’ve used your free report" : accountBalanceLine(account),
    unlimited: isUnlimitedPassTier(account?.membership),
    freeTitle: user ? "You have a free report." : "Your first report is free.",
    followUp,
  };
}
