import { hasPdfExportAccess, isPassActive, isUnlimitedPassTier, passIncludesPostingReads } from "./entitlements";

export type AuthoritativePassAccess = {
  membership: "monthly" | "lifetime" | "credit" | "free";
  canExportPdf: boolean;
  daysLeft?: number;
  paidUsesLeft?: number;
  activeCreditPassCount?: number;
  /** Only the credits ending at the first instant, even if several purchases end together. */
  nextReportExpiry?: { count: number; expiresAt: string };
  /** A pass still in its term, with or without reports left: posting reads on an already-read resume are included. */
  postingReads: boolean;
};

/**
 * A pass still in its term with every report used. The account is not "on the free report": it paid, its
 * posting reads still run, and nothing it sees should call its reports free (live test, November 12, 2026).
 */
export function isPassSpent(user: { membership?: string | null; postingReads?: boolean | null; freeUsesLeft?: number | null } | null | undefined): boolean {
  if (!user || user.postingReads !== true) return false;
  if (user.membership && user.membership !== "free") return false;
  return Number(user.freeUsesLeft || 0) <= 0;
}

/** What a spent pass is called wherever the balance is shown. */
export const PASS_SPENT_LABEL = "No reports left on your pass";

type BalanceUser = { membership?: string | null; paidUsesLeft?: number | null; activeCreditPassCount?: number; freeUsesLeft?: number | null; postingReads?: boolean | null };

/**
 * The session hook learns who is signed in a moment before it learns what they have left. Until one of the
 * two reads has answered, there is no balance to state: a pass holder was shown "0 free reports left" for
 * about a second on every load of My reports (live check, November 13, 2026).
 */
export function isBalanceKnown(user: BalanceUser | null | undefined): boolean {
  return user?.freeUsesLeft != null || Boolean(user?.membership && user.membership !== "free");
}

/** What a signed-in account has left, in the words My reports and Settings both use. Null while it isn't known. */
export function accountBalanceLine(user: BalanceUser | null | undefined): string | null {
  if (!user || !isBalanceKnown(user)) return null;
  if (user.membership === "lifetime") return "Lifetime access";
  if (user.membership === "monthly") return "Monthly plan";
  if (user.membership === "credit") {
    const paid = Number(user.paidUsesLeft || 0);
    if ((user.activeCreditPassCount ?? 0) > 1) return `${paid} reports available`;
    return `${paid} ${paid === 1 ? "report" : "reports"} left on your pass`;
  }
  if (isPassSpent(user)) return PASS_SPENT_LABEL;
  const free = Number(user.freeUsesLeft || 0);
  return `${free} free report${free === 1 ? "" : "s"} left`;
}

/** Show the actual cutoff with its zone, including when local time falls on the previous day. */
export function formatPassExpiry(value: string, timeZone?: string): string | null {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return new Intl.DateTimeFormat("en-US", {
    month: "short", day: "numeric", year: "numeric",
    hour: "numeric", minute: "2-digit", timeZone, timeZoneName: "short",
  }).format(date);
}

export function nextReportExpiryLine(expiry: AuthoritativePassAccess["nextReportExpiry"], timeZone?: string): string | null {
  if (!expiry || expiry.count <= 0) return null;
  const end = formatPassExpiry(expiry.expiresAt, timeZone);
  return end ? `${expiry.count === 1 ? "1 report expires" : `${expiry.count} reports expire`} ${end}.` : null;
}

export function readAuthoritativePassAccess(
  httpOk: boolean,
  payload: { ok?: unknown; passes?: unknown },
  now: Date = new Date()
): AuthoritativePassAccess {
  if (!httpOk || payload?.ok !== true || !Array.isArray(payload.passes)) {
    throw new Error("Paid pass status is unavailable");
  }
  // /api/passes answers only a signed-in account, and every signed-in report can be exported.
  const canExportPdf = hasPdfExportAccess({ userId: "signed-in" });
  const postingReads = payload.passes.some((pass) => passIncludesPostingReads(pass, now));
  const activePasses = payload.passes.filter((pass) => isPassActive(pass, now));
  const lifetimePass = activePasses.find((pass) => pass.tier === "lifetime");
  if (lifetimePass) return { membership: "lifetime", canExportPdf, postingReads };

  const monthlyPass = activePasses.find((pass) => pass.tier === "monthly");
  if (monthlyPass) {
    const diffTime = new Date(monthlyPass.expires_at).getTime() - now.getTime();
    return {
      membership: "monthly",
      canExportPdf,
      postingReads,
      daysLeft: Math.max(0, Math.ceil(diffTime / (1000 * 60 * 60 * 24))),
    };
  }

  const creditPasses = activePasses.filter((pass) => !isUnlimitedPassTier(pass.tier));
  if (creditPasses.length === 0) return { membership: "free", canExportPdf, postingReads };
  // The API orders purchases by creation date. Neither the newest purchase nor
  // the first pass that still covers job comparisons sets every credit's end.
  let paidUsesLeft = 0;
  let earliest = Infinity;
  let expiring = 0;
  for (const pass of creditPasses) {
    const count = Number(pass.uses_remaining);
    const end = Date.parse(pass.expires_at);
    paidUsesLeft += count;
    if (end < earliest) {
      earliest = end;
      expiring = count;
    } else if (end === earliest) {
      expiring += count;
    }
  }
  return {
    membership: "credit",
    canExportPdf,
    postingReads,
    paidUsesLeft,
    activeCreditPassCount: creditPasses.length,
    nextReportExpiry: { count: expiring, expiresAt: new Date(earliest).toISOString() },
  };
}
