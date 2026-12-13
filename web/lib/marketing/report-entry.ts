import type { AuthUser } from "@/components/providers/AuthProvider";
import { isBalanceKnown } from "@/lib/billing/accountPassStatus";
import { NEW_REPORT_HREF } from "@/lib/navigation";

/** A guest may have a report to recover. Only a deliberate new start bypasses it. */
export function reportEntry(user: AuthUser | null, checking: boolean) {
  if (checking || (user && !isBalanceKnown(user))) {
    return { href: "/workspace", label: "Open workspace", compact: "Workspace", free: false };
  }
  if (!user || ((!user.membership || user.membership === "free") && Number(user.freeUsesLeft) > 0)) {
    return { href: "/workspace", label: "Get your free report", compact: "Free report", free: true };
  }
  return { href: NEW_REPORT_HREF, label: "New report", compact: "New report", free: false };
}
