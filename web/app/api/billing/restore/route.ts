import { NextResponse } from "next/server";
import Stripe from "stripe";
import { createSupabaseServerClient } from "@/lib/supabase/serverClient";
import { createSupabaseAdminClient } from "@/lib/supabase/adminClient";
import { isPassActive } from "@/lib/billing/entitlements";
import {
  isCheckoutPaymentSettled,
  paymentIntentIdForSession,
} from "@/lib/billing/checkoutFulfillment";
import { buildCheckoutPassInput, fulfillCheckoutPass } from "@/lib/billing/passLifecycle";
import { isLaunchFlagEnabled } from "@/lib/launch/flags";
import { hashForLogs, logError, logWarn } from "@/lib/observability/logger";
import { recordCheckoutResponse, restoreStepFor } from "@/lib/observability/launchSignals";
import { createStripeClient } from "@/lib/billing/stripeClient";
import { getSubscriptionPeriodEndUnix } from "@/lib/billing/subscriptionPeriod";
import {
  STRIPE_CHECKOUT_SESSION_EXPAND,
  getLaunchStripeOffer,
  validateStripeCheckoutSession,
} from "@/lib/billing/stripeOffers";
import { rateLimitAsync } from "@/lib/security/rateLimit";

const stripe = createStripeClient();
const ALREADY_ACTIVE = "This account already has access.";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function restorePurchases() {
  try {
    if (!isLaunchFlagEnabled("billingUnlock")) {
      return NextResponse.json(
        { ok: false, restored: 0, message: "Purchase recovery is temporarily unavailable. Try again later or contact support." },
        { status: 503 }
      );
    }

    const supabase = await createSupabaseServerClient();
    const { data: authData } = await supabase.auth.getUser();
    const user = authData.user;

    if (!user?.id || !user.email) {
      return NextResponse.json(
        { ok: false, restored: 0, message: "Sign in first." },
        { status: 401 }
      );
    }

    const restoreLimit = await rateLimitAsync(
      `user:${hashForLogs(user.id)}:billing-restore`,
      3,
      60 * 60 * 1000,
    );
    if (!restoreLimit.ok) {
      const response = NextResponse.json(
        { ok: false, restored: 0, message: "Too many restore attempts. Try again later." },
        { status: 429 },
      );
      response.headers.set("retry-after", String(Math.ceil(restoreLimit.resetMs / 1000)));
      return response;
    }

    const admin = createSupabaseAdminClient();
    if (!admin) {
      return NextResponse.json(
        { ok: false, restored: 0, message: "Could not check your purchases. Try again later or contact support." },
        { status: 500 }
      );
    }

    if (!stripe) {
      return NextResponse.json(
        { ok: false, restored: 0, message: "Could not check your purchases. Try again later or contact support." },
        { status: 500 }
      );
    }

    if (!getLaunchStripeOffer()) {
      return NextResponse.json(
        { ok: false, restored: 0, message: "Could not check your purchases. Try again later or contact support." },
        { status: 500 }
      );
    }

    const { data: existingForUser, error: existingError } = await admin
      .from("passes")
      .select("id, tier, uses_remaining, expires_at, revoked_at")
      .eq("user_id", user.id);

    if (existingError) {
      return NextResponse.json(
        { ok: false, restored: 0, message: "Could not check your current pass. Try again." },
        { status: 500 }
      );
    }

    const activeBefore = (existingForUser || []).filter((pass: any) => isPassActive(pass)).length;

    // Find Stripe customer(s) for this signed-in email.
    const customers = await stripe.customers.list({ email: user.email.toLowerCase(), limit: 5 });
    if (customers.data.length === 0) {
      return NextResponse.json({
        ok: true,
        restored: 0,
        active_before: activeBefore,
        active_after: activeBefore,
        message: activeBefore > 0
          ? ALREADY_ACTIVE
          : "We couldn’t find a purchase for this email. If your receipt went to another address, sign in with that one."
      });
    }

    const sessionsById = new Map<string, Stripe.Checkout.Session>();
    let lookupIncomplete = false;
    for (const customer of customers.data) {
      try {
        const sessions = await stripe.checkout.sessions.list({
          customer: customer.id,
          status: "complete",
          limit: 25
        });
        for (const session of sessions.data) {
          if (session.id) sessionsById.set(session.id, session);
        }
      } catch (err: any) {
        lookupIncomplete = true;
        logWarn({
          msg: "billing.restore.sessions_failed",
          stripe: { customer_id: hashForLogs(customer.id) },
          outcome: "provider_error",
          err: { name: err?.name || "StripeError", message: err?.message || "Failed to list checkout sessions" }
        });
      }
    }

    const sessionIds = [...sessionsById.keys()];
    if (sessionIds.length === 0) {
      if (lookupIncomplete) throw new Error("Checkout session lookup was incomplete");
      return NextResponse.json({
        ok: true,
        restored: 0,
        active_before: activeBefore,
        active_after: activeBefore,
        message: activeBefore > 0
          ? ALREADY_ACTIVE
          : "We couldn’t find a completed purchase for this email. If your receipt went to another address, sign in with that one."
      });
    }


    const { data: blockedSessions, error: blockedSessionsError } = await admin
      .from("billing_entitlement_blocks")
      .select("checkout_session_id")
      .in("checkout_session_id", sessionIds);
    if (blockedSessionsError) {
      return NextResponse.json(
        { ok: false, restored: 0, message: "Could not confirm which purchases can be restored. Try again or contact support." },
        { status: 500 },
      );
    }
    const blockedSessionIds = new Set(
      (blockedSessions || []).map((row: any) => row.checkout_session_id),
    );

    const { data: existingPasses, error: existingPassesError } = await admin
      .from("passes")
      .select("checkout_session_id")
      .in("checkout_session_id", sessionIds);
    if (existingPassesError) throw existingPassesError;

    const existingSessionIds = new Set(
      (existingPasses || [])
        .map((p: any) => p.checkout_session_id)
        .filter((v: unknown): v is string => typeof v === "string" && v.length > 0)
    );

    let restored = 0;
    for (const sessionId of sessionIds) {
      if (existingSessionIds.has(sessionId)) continue;
      if (blockedSessionIds.has(sessionId)) continue;

      const sessionSummary = sessionsById.get(sessionId);
      if (!sessionSummary) continue;

      let session: Stripe.Checkout.Session;
      try {
        session = await stripe.checkout.sessions.retrieve(sessionId, {
          expand: [...STRIPE_CHECKOUT_SESSION_EXPAND],
        });
      } catch (err: any) {
        lookupIncomplete = true;
        logWarn({
          msg: "billing.restore.session_lookup_failed",
          stripe: { session_id: hashForLogs(sessionId) },
          outcome: "provider_error",
          err: { name: err?.name || "StripeError", message: err?.message || "Failed to retrieve checkout session" }
        });
        continue;
      }

      if (!isCheckoutPaymentSettled(session.payment_status)) continue;

      const validation = validateStripeCheckoutSession(session);
      if (!validation.ok) {
        logWarn({
          msg: "billing.restore.session_rejected",
          stripe: { session_id: hashForLogs(sessionId) },
          outcome: "validation_error",
          err: { name: "UnapprovedCheckoutSession", message: validation.reason }
        });
        continue;
      }

      let subscriptionId: string | null = null;
      let subscriptionPeriodEndUnix: number | null = null;
      if (session.mode === "subscription") {
        subscriptionId = typeof session.subscription === "string"
          ? session.subscription
          : session.subscription?.id || null;
        if (!subscriptionId) continue;

        try {
          const subscription = await stripe.subscriptions.retrieve(subscriptionId);
          if (subscription.status !== "active" && subscription.status !== "trialing") {
            continue;
          }
          subscriptionPeriodEndUnix = getSubscriptionPeriodEndUnix(subscription, validation.offer);
        } catch {
          lookupIncomplete = true;
          continue;
        }

        if (!subscriptionPeriodEndUnix || subscriptionPeriodEndUnix * 1000 <= Date.now()) continue;
      }

      if (validation.offer.tier === "monthly" && session.mode !== "subscription") continue;

      const paymentIntentId = paymentIntentIdForSession(session);
      if (paymentIntentId) {
        try {
          const paymentIntent = await stripe.paymentIntents.retrieve(paymentIntentId, {
            expand: ["latest_charge"],
          });
          const latestCharge = paymentIntent.latest_charge;
          if (
            latestCharge &&
            typeof latestCharge !== "string" &&
            (latestCharge.refunded || latestCharge.disputed)
          ) {
            continue;
          }
        } catch {
          // Restoration must fail closed when reversal state cannot be checked.
          lookupIncomplete = true;
          continue;
        }
      }

      const input = buildCheckoutPassInput(session, validation.offer, user.id, {
        id: subscriptionId,
        periodEndUnix: subscriptionPeriodEndUnix,
      });
      if (Date.parse(input.expiresAt) <= Date.now()) continue;

      // The grant transition decides atomically: a webhook or another restore
      // that already granted this session, or a reversal that landed since the
      // checks above, both end here without a second pass.
      let grant;
      try {
        grant = await fulfillCheckoutPass(admin, input);
      } catch (err: any) {
        logError({
          msg: "billing.restore.insert_failed",
          supabase: { table: "passes", op: "rpc", error_code: err?.code ?? null },
          outcome: "provider_error",
          err: { name: err?.name || "PassLifecycleError", message: err?.message || "Fulfillment failed" }
        });
        return NextResponse.json(
          { ok: false, restored: 0, message: "Could not restore your purchases. Try again or contact support." },
          { status: 500 }
        );
      }
      if (grant.outcome === "created" || grant.outcome === "renewed") restored += 1;
    }

    const { data: updatedPasses, error: updatedPassesError } = await admin
      .from("passes")
      .select("id, tier, uses_remaining, expires_at, revoked_at")
      .eq("user_id", user.id);
    if (updatedPassesError) throw updatedPassesError;
    const activeAfter = (updatedPasses || []).filter((pass: any) => isPassActive(pass)).length;

    if (lookupIncomplete) {
      return NextResponse.json({
        ok: false,
        restored,
        active_before: activeBefore,
        active_after: activeAfter,
        message: "Some purchases could not be checked. Try again or contact support before paying again."
      }, { status: 503 });
    }

    return NextResponse.json({
      ok: true,
      restored,
      active_before: activeBefore,
      active_after: activeAfter,
      message: activeAfter === 0
        ? "We couldn’t find a purchase to restore. If you’re missing a pass, contact support before paying again."
        : restored > 0
          ? "We restored your access."
          : ALREADY_ACTIVE
    });
  } catch (err: any) {
    logError({
      msg: "billing.restore.failed",
      outcome: "provider_error",
      err: { name: err?.name || "BillingRestoreError", message: err?.message || "Failed to restore access" }
    });
    return NextResponse.json(
      { ok: false, restored: 0, message: "Could not restore your purchases. Try again or contact support." },
      { status: 500 }
    );
  }
}

export async function POST() {
  const res = await restorePurchases();
  await recordCheckoutResponse(res, restoreStepFor);
  return res;
}
