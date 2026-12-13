"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowClockwise, ArrowRight } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { cadenceEnabled, isLaunchFlagEnabled } from "@/lib/launch/flags";
import PurchaseRestoreClient from "./PurchaseRestoreClient";
import { usePaymentConfirmation } from "@/hooks/usePaymentConfirmation";
import { saveUnlockContext, scheduleCheckoutWorkspaceExpiry, type UnlockSection } from "@/lib/unlock/unlockContext";
import Footer from "@/components/landing/Footer";
import { useAuth } from "@/components/providers/AuthProvider";
import { getCheckoutPricingHref, getCheckoutRestoreHref, normalizeCheckoutReturnTo } from "@/lib/billing/checkoutReturn";

export default function PurchaseConfirmedClient() {
  useEffect(() => {
    scheduleCheckoutWorkspaceExpiry();
  }, []);

  // Pausing new sales alone still allows confirmation and recovery of earlier purchases.
  return isLaunchFlagEnabled("billingUnlock") ? <PaymentConfirmation /> : <PurchaseRestoreClient fromCheckout />;
}

function PaymentConfirmation() {
  const { user, isLoading: authLoading, refreshUser } = useAuth();
  const refreshedEntitlementRef = useRef(false);
  const [entitlementRefreshing, setEntitlementRefreshing] = useState(false);
  const [accountCheckComplete, setAccountCheckComplete] = useState(false);
  const searchParams = useSearchParams();
  const getSearchParam = searchParams.get.bind(searchParams);
  const sessionId = getSearchParam("session_id");
  const tier = getSearchParam("tier");
  const source = getSearchParam("source");
  const unlock = getSearchParam("unlock");
  const returnTo = normalizeCheckoutReturnTo(getSearchParam("returnTo"));
  const workspaceHref = returnTo || "/workspace";
  const restoreHref = getCheckoutRestoreHref(returnTo);

  const { state, sessionSuffix } = usePaymentConfirmation({
    sessionId,
    tier,
    source,
  });

  useEffect(() => {
    if (!unlock) return;
    const normalized = unlock.trim().toLowerCase() as UnlockSection;
    const allowed: UnlockSection[] = [
      "evidence_ledger",
      "bullet_upgrades",
      "missing_wins",
      "job_alignment",
      "export_pdf",
    ];
    if (!allowed.includes(normalized)) return;
    saveUnlockContext({ section: normalized });
  }, [unlock]);

  useEffect(() => {
    if (
      state.status !== "unlocked" ||
      authLoading ||
      !user ||
      refreshedEntitlementRef.current
    ) return;
    refreshedEntitlementRef.current = true;
    setEntitlementRefreshing(true);
    void refreshUser().finally(() => {
      setEntitlementRefreshing(false);
      setAccountCheckComplete(true);
    });
  }, [authLoading, refreshUser, state.status, user]);

  const isProblem = state.status === "error" || state.status === "missing";
  const hasPaidAccess = Boolean(user?.membership && user.membership !== "free");
  const paymentConfirmed = state.status === "unlocked";
  const checkingAccountAccess = paymentConfirmed && (
    authLoading || entitlementRefreshing || Boolean(user && !accountCheckComplete)
  );
  // Confirmation describes this checkout. Account access can come from a different purchase.
  const passUsed = paymentConfirmed && state.passUsed;
  const pageTitle = checkingAccountAccess ? "Checking your account" : state.title;
  const confirmationMessage = !paymentConfirmed ? state.message
    : checkingAccountAccess ? "Your purchase is confirmed. We’re checking your account balance."
    : passUsed ? "This pass has no reports left. It still covers job comparisons for resumes we’ve reviewed until it expires."
    : !user ? "Sign in with the email you used at checkout. Your pass is tied to that address."
    : hasPaidAccess ? "You can run a report on this account. Check Billing to see purchases linked to your sign-in email."
    : "Check for your pass with the email you used at checkout. You don’t need to buy it again.";
  const signInHref = `/auth?next=${encodeURIComponent(workspaceHref)}&from=paywall`;

  return (
    <>
      <div
        data-visual-anchor="purchase-confirmed"
        className="bg-background px-[var(--marketing-gutter)] pb-20 pt-28 text-foreground selection:bg-brand/15 md:pt-36"
      >
        <section className="mx-auto max-w-column [&>*]:max-w-form" aria-labelledby="purchase-confirmed-title">
          <header className="border-b border-border pb-8" role="status" aria-live="polite">
            <h1
              id="purchase-confirmed-title"
              className={cadenceEnabled ? "riyp-type-verdict max-w-xl text-balance" : "max-w-xl text-balance font-sans text-title"}
            >
              {pageTitle}
            </h1>
            <p className={cadenceEnabled ? "riyp-type-body mt-4 text-pretty text-muted-foreground"
              : "mt-4 max-w-2xl text-pretty text-base text-muted-foreground"}>{confirmationMessage}</p>
            {isProblem && state.status !== "missing" && sessionSuffix ? (
              <p className="mt-3 text-sm text-muted-foreground">Confirmation reference {sessionSuffix}. Include it if you write to us.</p>
            ) : null}
          </header>

          <div className="flex flex-col gap-3 py-8 sm:flex-row sm:flex-wrap">
            {checkingAccountAccess ? (
              <Button type="button" variant="primary" disabled isLoading>
                Checking access…
              </Button>
            ) : passUsed ? (
              <Button asChild variant="primary">
                <Link href={user ? "/settings/billing" : "/auth?next=%2Fsettings%2Fbilling&from=paywall"}>
                  {user ? "Billing settings" : "Sign in to see Billing"} <ArrowRight className="size-4" weight="bold" />
                </Link>
              </Button>
            ) : paymentConfirmed && hasPaidAccess ? (
              <Button asChild variant="primary">
                <Link href={workspaceHref}>{returnTo ? "Compare my revision" : "Open workspace"} <ArrowRight className="size-4" weight="bold" /></Link>
              </Button>
            ) : paymentConfirmed && user ? (
              <Button asChild variant="primary">
                <Link href={restoreHref}>Check for my pass <ArrowRight className="size-4" weight="bold" /></Link>
              </Button>
            ) : paymentConfirmed ? (
              <Button asChild variant="primary">
                <Link href={signInHref}>Sign in to use your pass <ArrowRight className="size-4" weight="bold" /></Link>
              </Button>
            ) : (
              <Button type="button" variant="primary" onClick={() => window.location.reload()}>
                <ArrowClockwise className="size-4" weight="bold" /> Check again
              </Button>
            )}

            {passUsed && !checkingAccountAccess && returnTo && (
              <Button asChild variant="secondary">
                <Link href={user ? returnTo : signInHref}>Back to my comparison</Link>
              </Button>
            )}
            {(!paymentConfirmed || (!checkingAccountAccess && !passUsed && !user)) && (
              <Button asChild variant="secondary">
                <Link href={restoreHref}>Restore access</Link>
              </Button>
            )}
            {user && !checkingAccountAccess && !passUsed && ((paymentConfirmed && hasPaidAccess) || isProblem) && (
              <Button asChild variant="quiet">
                <Link href="/settings/billing">Billing settings</Link>
              </Button>
            )}
            {state.status === "error" ? (
              <Button asChild variant="quiet">
                <Link href={getCheckoutPricingHref(returnTo)}>Back to pricing</Link>
              </Button>
            ) : null}
          </div>

          <p className="border-t border-line pt-6 text-sm text-muted-foreground">
            Need help? Email{" "}
            <a href="mailto:support@recruiterinyourpocket.com" className="font-medium text-foreground riyp-link">
              support@recruiterinyourpocket.com
            </a>{" "}
            from the address used at checkout.
          </p>
        </section>
      </div>
      <Footer />
    </>
  );
}
