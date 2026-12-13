import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import { NextRequest } from "next/server";
import { isPassActive } from "../lib/billing/entitlements";
import { areNewPurchasesDisabled } from "../lib/launch/serverFlags";

type RuntimeModule = typeof Module & {
  _load: (request: string, parent: NodeModule | null, isMain: boolean) => unknown;
};

async function run() {
  const testEnv = {
    STRIPE_PRICE_ID_30D: "price_pass",
    STRIPE_PRODUCT_ID_30D: "prod_pass",
    STRIPE_PRICE_ID_MONTHLY: "price_monthly",
    STRIPE_PRODUCT_ID_MONTHLY: "prod_monthly",
    STRIPE_WEBHOOK_SECRET: "whsec_subscription_test",
    RIYP_DISABLE_NEW_PURCHASES: "false",
  };
  const originalEnv = Object.fromEntries(Object.keys(testEnv).map((key) => [key, process.env[key]]));
  Object.assign(process.env, testEnv);
  const runtimeModule = Module as RuntimeModule;
  const originalLoad = runtimeModule._load;
  const checkoutSteps: string[] = [];
  const sentry = require("@sentry/nextjs") as { metrics: { count: (...args: any[]) => void } };
  sentry.metrics.count = (name: string, _value: number, options: { attributes: Record<string, string> }) => {
    if (name === "riyp.checkout.step") checkoutSteps.push(options.attributes.step);
  };
  const nowUnix = Math.floor(Date.now() / 1000);
  const periodEnd = nowUnix + 14 * 86_400;
  const expectedExpiry = new Date(periodEnd * 1000).toISOString();
  const user = { id: "user_monthly", email: "monthly@example.com" };
  const approvedItem = {
    id: "si_monthly",
    object: "subscription_item",
    price: { id: "price_monthly", product: "prod_monthly" },
    current_period_start: nowUnix - 16 * 86_400,
    current_period_end: periodEnd,
  };
  const modernSubscription = {
    id: "sub_monthly", object: "subscription", status: "active",
    items: { object: "list", has_more: false, data: [
      { ...approvedItem, id: "si_other", price: { id: "price_other", product: "prod_other" }, current_period_end: periodEnd + 365 * 86_400 },
      approvedItem,
    ] },
  };
  let subscription: any = modernSubscription;
  let lookupFails = false;
  let sessionListFails = false;
  let sessionRetrieveFails = false;
  let paymentIntentFails = false;
  let passReadFailsAt = 0;
  let passReads = 0;
  let passes: any[] = [];
  let blocks = new Map<string, string>();
  let mutations = 0;
  let failedEvents = 0;
  let rejectedEvents = 0;
  let eventType = "customer.subscription.updated";
  let session: any;
  let beforePassUpdate: (() => void) | null = null;
  const monthlySession = {
    id: "cs_test_monthly1234", mode: "subscription", status: "complete", payment_status: "paid",
    subscription: "sub_monthly", created: nowUnix - 16 * 86_400, customer: "cus_monthly",
    metadata: { user_id: user.id, email: user.email, tier: "monthly" },
    line_items: { has_more: false, data: [{ quantity: 1, price: approvedItem.price }] },
  };
  const passSession = {
    ...monthlySession, mode: "payment", subscription: null, created: nowUnix,
    metadata: { user_id: user.id, email: user.email, tier: "30d" },
    line_items: { has_more: false, data: [{ quantity: 1, price: { id: "price_pass", product: "prod_pass", currency: "usd", unit_amount: 2_900 } }] },
  };
  const admin = {
    // Mirrors migration 025's grant transition: block check, idempotent
    // replay, subscription renewal that never revives a revoked pass, insert.
    async rpc(functionName: string, args: Record<string, any>) {
      assert.equal(functionName, "fulfill_checkout_pass", `unexpected rpc ${functionName}`);
      const sessionId = args.p_checkout_session_id as string;
      if (blocks.has(sessionId)) return { data: { outcome: "blocked", reason: blocks.get(sessionId) }, error: null };
      const existing = passes.find((row) => row.checkout_session_id === sessionId);
      if (existing) return { data: { outcome: "existing", pass: existing }, error: null };
      const fields = {
        user_id: args.p_user_id, tier: args.p_tier, uses_remaining: args.p_uses_remaining,
        purchased_at: args.p_purchased_at, expires_at: args.p_expires_at, price_id: args.p_price_id,
        stripe_subscription_id: args.p_stripe_subscription_id, checkout_session_id: sessionId,
        stripe_payment_intent_id: args.p_stripe_payment_intent_id, stripe_customer_id: args.p_stripe_customer_id,
      };
      if (args.p_stripe_subscription_id) {
        const renewal = passes.find((row) => row.user_id === args.p_user_id && row.stripe_subscription_id === args.p_stripe_subscription_id);
        if (renewal) {
          if (renewal.revoked_at) return { data: { outcome: "blocked", reason: renewal.revocation_reason || "revoked" }, error: null };
          mutations += 1;
          Object.assign(renewal, fields);
          return { data: { outcome: "renewed", pass: renewal }, error: null };
        }
      }
      mutations += 1;
      const pass = { id: `pass_${passes.length + 1}`, revoked_at: null, revocation_reason: null, ...fields };
      passes.push(pass);
      return { data: { outcome: "created", pass }, error: null };
    },
    from(table: string) {
      let operation = "select";
      let values: any;
      const filters: Array<(row: any) => boolean> = [];
      const execute = () => {
        assert.ok(table === "passes" || table === "billing_entitlement_blocks", `unexpected table ${table}`);
        if (table === "passes" && operation === "select") {
          passReads += 1;
          if (passReads === passReadFailsAt) return { data: [], error: { code: "08006", message: "Database unavailable" } };
        }
        if (table === "passes" && operation === "update") beforePassUpdate?.();
        const rows = table === "passes" ? passes.filter((row) => filters.every((filter) => filter(row))) : [];
        if (operation === "insert") { mutations += 1; passes.push(values); }
        if (operation === "update") { mutations += 1; for (const row of rows) Object.assign(row, values); }
        return { data: rows, error: null };
      };
      const query: any = {
        select: () => query,
        eq: (key: string, value: unknown) => { filters.push((row) => row[key] === value); return query; },
        is: (key: string, value: null) => { filters.push((row) => (row[key] ?? null) === value); return query; },
        in: (key: string, values: unknown[]) => { filters.push((row) => values.includes(row[key])); return query; },
        limit: () => query,
        insert: (payload: unknown) => { operation = "insert"; values = payload; return query; },
        update: (payload: unknown) => { operation = "update"; values = payload; return query; },
        maybeSingle: async () => { const result = execute(); return { ...result, data: result.data[0] || null }; },
        then: (resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) => Promise.resolve().then(execute).then(resolve, reject),
      };
      return query;
    },
  };
  const stripe = {
    subscriptions: { retrieve: async () => { if (lookupFails) throw new Error("Stripe unavailable"); return subscription; } },
    customers: { list: async () => ({ data: [{ id: "cus_monthly" }] }), update: async () => ({}) },
    checkout: { sessions: {
      list: async () => { if (sessionListFails) throw new Error("Stripe unavailable"); return { data: [session] }; },
      retrieve: async () => { if (sessionRetrieveFails) throw new Error("Stripe unavailable"); return session; },
    } },
    paymentIntents: { retrieve: async () => { if (paymentIntentFails) throw new Error("Stripe unavailable"); return { latest_charge: { refunded: false, disputed: false } }; } },
    webhooks: { constructEvent: () => ({
      id: "evt_monthly", type: eventType,
      data: { object: eventType.startsWith("checkout.") ? session : subscription },
    }) },
  };
  runtimeModule._load = function loadBillingMocks(request, parent, isMain) {
    if (request === "@/lib/billing/stripeClient") return { createStripeClient: () => stripe };
    if (request === "@/lib/supabase/adminClient") return { createSupabaseAdminClient: () => admin };
    if (request === "@/lib/supabase/serverClient") return { createSupabaseServerClient: async () => ({ auth: { getUser: async () => ({ data: { user } }) } }) };
    if (request === "@/lib/launch/flags") return { isLaunchFlagEnabled: () => true };
    if (request === "@/lib/security/rateLimit") return { rateLimitAsync: async () => ({ ok: true }) };
    if (request === "@/lib/observability/logger") return { hashForLogs: () => "hash", logInfo() {}, logWarn() {}, logError() {} };
    if (request === "@/lib/observability/operations") return { captureOperationalError() {} };
    if (request === "@/lib/observability/requestContext") return { getRequestId: () => "request_test", routeLabel: () => ({ method: "POST", path: "/api/stripe/webhook" }) };
    if (request === "@/lib/auth/otpEmail") return { sendAuthOtpEmail: async () => { throw new Error("Unexpected email attempt"); } };
    if (request === "@/lib/billing/stripeEventLease") return {
      claimStripeEvent: async () => ({ claimed: true, leaseToken: "lease_test" }),
      completeStripeEvent: async () => {},
      failStripeEvent: async () => { failedEvents += 1; },
      rejectStripeEvent: async () => { rejectedEvents += 1; },
    };
    if (request.startsWith("@/")) return originalLoad(path.join(process.cwd(), request.slice(2)), parent, isMain);
    return originalLoad(request, parent, isMain);
  };

  const reset = () => {
    session = structuredClone(monthlySession);
    subscription = structuredClone(modernSubscription);
    lookupFails = false;
    sessionListFails = false;
    sessionRetrieveFails = false;
    paymentIntentFails = false;
    passReadFailsAt = 0;
    passReads = 0;
    passes = [];
    blocks = new Map();
    mutations = 0;
    failedEvents = 0;
    rejectedEvents = 0;
    eventType = "customer.subscription.updated";
    beforePassUpdate = null;
  };
  const existingPass = () => ({
    id: "pass_monthly", user_id: user.id, tier: "monthly", price_id: "price_monthly",
    stripe_subscription_id: "sub_monthly", expires_at: new Date((nowUnix + 86_400) * 1000).toISOString(), uses_remaining: 9_999,
  });

  try {
    const restore = require("../app/api/billing/restore/route").POST as () => Promise<Response>;
    const confirm = require("../app/api/billing/confirm/route").POST as (req: NextRequest) => Promise<Response>;
    const webhook = require("../app/api/stripe/webhook/route").POST as (req: NextRequest) => Promise<Response>;
    const confirmRequest = () => new NextRequest("http://localhost/api/billing/confirm", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sessionId: session.id }),
    });
    const webhookRequest = () => new NextRequest("http://localhost/api/stripe/webhook", {
      method: "POST", headers: { "stripe-signature": "test_signature" }, body: "{}",
    });
    // Stripe can finish checkout before the payment settles.
    reset();
    session.payment_status = "unpaid";
    const waiting = await confirm(confirmRequest());
    const pending = await waiting.json();
    assert.equal(waiting.status, 202);
    assert.equal(pending.state, "fulfillment_pending");
    assert.match(pending.message, /waiting for confirmation/i);
    assert.doesNotMatch(pending.message, /payment received|purchase is confirmed|pass is ready|turning on your pass/i);
    assert.equal(mutations, 0);

    for (const route of ["restore", "confirm", "checkout webhook"] as const) {
      const call = async () => {
        if (route === "restore") return restore();
        if (route === "confirm") return confirm(confirmRequest());
        eventType = "checkout.session.completed";
        return webhook(webhookRequest());
      };
      reset();
      session.subscription = { id: "sub_monthly" }; // Expanded session references also work.
      checkoutSteps.splice(0);
      assert.equal((await call()).status, 200, `${route} accepts modern subscription data`);
      assert.deepEqual(checkoutSteps.splice(0), {
        restore: ["restore_restored"],
        confirm: ["confirm_unlocked"],
        "checkout webhook": ["payment_settled", "entitlement_granted"],
      }[route], `${route} records its funnel step`);
      assert.equal(passes.length, 1);
      assert.equal(passes[0].expires_at, expectedExpiry, `${route} uses the approved item's exact period`);
      assert.equal(passes[0].stripe_subscription_id, "sub_monthly");

      for (const failure of ["missing", "ambiguous", "provider error"] as const) {
        reset();
        if (failure === "missing") subscription.items.data = [];
        if (failure === "ambiguous") subscription.items.data = [approvedItem, { ...approvedItem, id: "si_duplicate" }];
        if (failure === "provider error") lookupFails = true;
        checkoutSteps.splice(0);
        const response = await call();
        assert.deepEqual(checkoutSteps.splice(0), {
          restore: [failure === "provider error" ? "restore_failed" : "restore_none"],
          confirm: [],
          "checkout webhook": ["payment_settled", "fulfillment_failed"],
        }[route], `${route} records ${failure} without counting a pending poll`);
        assert.equal(mutations, 0, `${route} cannot create access from ${failure}`);
        assert.equal(response.status, route === "restore" ? (failure === "provider error" ? 503 : 200) : route === "confirm" ? 202 : 500);
        if (route === "checkout webhook") assert.equal(failedEvents, 1, "webhook retains failed fulfillment for retry");
      }

      reset();
      session = structuredClone(passSession);
      lookupFails = true;
      assert.equal((await call()).status, 200, `${route} still fulfills the one-time offer without a subscription lookup`);
      assert.equal(passes[0].expires_at, new Date((nowUnix + 90 * 86_400) * 1000).toISOString(), "the one-time pass runs 90 days from the session");
      assert.equal(passes[0].uses_remaining, 5);
      if (route === "confirm") {
        // Reopening a receipt confirms its purchase even after all five reports were spent.
        passes[0].uses_remaining = 0;
        const receipt = await confirm(confirmRequest());
        const body = await receipt.json();
        assert.equal(receipt.status, 200);
        assert.equal(body.state, "unlocked");
        assert.equal(body.pass.active, false);
        assert.equal(body.pass.uses_remaining, 0);
        assert.doesNotMatch(body.message, /active|ready|five more reports/i);
      }
    }

    // A pause on new sales still lets buyers recover and confirm a paid checkout.
    reset();
    session = structuredClone(passSession);
    process.env.RIYP_DISABLE_NEW_PURCHASES = "true";
    assert.equal(areNewPurchasesDisabled(), true);
    const recovered = await restore();
    assert.equal(recovered.status, 200);
    assert.equal((await recovered.json()).restored, 1);
    const confirmed = await confirm(confirmRequest());
    assert.equal(confirmed.status, 200);
    const purchase = await confirmed.json();
    assert.equal(purchase.state, "unlocked");
    assert.equal(purchase.pass.uses_remaining, 5);
    assert.equal(mutations, 1, "confirmation reuses the restored pass without granting a second one");
    process.env.RIYP_DISABLE_NEW_PURCHASES = testEnv.RIYP_DISABLE_NEW_PURCHASES;

    for (const failure of ["session list", "session detail", "reversal lookup", "existing pass lookup", "final pass lookup"] as const) {
      reset();
      if (failure === "session list") sessionListFails = true;
      if (failure === "session detail") sessionRetrieveFails = true;
      if (failure === "reversal lookup") {
        session.payment_intent = "pi_purchase";
        paymentIntentFails = true;
      }
      if (failure === "existing pass lookup") passReadFailsAt = 2;
      if (failure === "final pass lookup") passReadFailsAt = 3;
      const response = await restore();
      const body = await response.json();
      assert.ok(response.status >= 500, `${failure} is retryable, not a successful missing-purchase result`);
      assert.equal(body.ok, false, `${failure} cannot claim recovery is complete`);
      assert.doesNotMatch(body.message, /no .*purchases|access restored|already active/i);
    }

    for (const inactive of ["expired", "revoked", "invalid"] as const) {
      reset();
      const pass = { ...existingPass(), checkout_session_id: session.id };
      if (inactive === "expired") pass.expires_at = new Date((nowUnix - 86_400) * 1000).toISOString();
      if (inactive === "revoked") Object.assign(pass, { revoked_at: new Date(nowUnix * 1000).toISOString() });
      if (inactive === "invalid") pass.expires_at = "not-a-date";
      passes = [pass];
      const response = await confirm(confirmRequest());
      const body = await response.json();
      assert.equal(response.status, 409);
      assert.equal(body.ok, false, `an ${inactive} pass cannot be reported as active`);
      assert.equal(body.pending, false, `an ${inactive} pass must not trigger fulfillment polling`);
      assert.equal(body.status, inactive);
      assert.equal(mutations, 0);
    }

    for (const priceId of ["price_monthly", "sub_monthly", null]) {
      reset();
      passes = [{ ...existingPass(), price_id: priceId }, { ...existingPass(), id: "pass_other", stripe_subscription_id: "sub_other" }];
      const otherExpiry = passes[1].expires_at;
      assert.equal((await webhook(webhookRequest())).status, 200);
      assert.equal(passes[0].expires_at, expectedExpiry, "subscription update matches the canonical item for current and migrated passes");
      assert.equal(passes[1].expires_at, otherExpiry, "another subscription is untouched");
    }
    for (const reason of ["refund", "dispute"]) {
      for (const status of ["active", "trialing", "past_due"]) {
        for (const duringWrite of [false, true]) {
          reset();
          subscription.status = status;
          const revokedAt = new Date(nowUnix * 1000).toISOString();
          const revoke = () => Object.assign(passes[0], {
            revoked_at: revokedAt, revocation_reason: reason, expires_at: revokedAt, uses_remaining: 0,
          });
          passes = [existingPass()];
          if (duringWrite) beforePassUpdate = revoke;
          else revoke();
          assert.equal((await webhook(webhookRequest())).status, 200);
          assert.equal(passes[0].expires_at, revokedAt, `${reason} expiry survives a late ${status} update`);
          assert.equal(passes[0].uses_remaining, 0, `${reason} credits cannot be restored`);
          assert.equal(passes[0].revoked_at, revokedAt);
          assert.equal(passes[0].revocation_reason, reason);
          assert.equal(isPassActive(passes[0]), false);
        }
      }
    }
    reset();
    const revoked = { ...existingPass(), revoked_at: new Date(nowUnix * 1000).toISOString(), revocation_reason: "refund" };
    passes = [revoked];
    subscription.items.data = [];
    assert.equal((await webhook(webhookRequest())).status, 200, "revoked-only subscription needs no billing-period resolution");
    assert.equal(mutations, 0);
    subscription.status = "canceled";
    eventType = "customer.subscription.deleted";
    assert.equal((await webhook(webhookRequest())).status, 200, "cancellation preserves an existing revocation");
    assert.equal(mutations, 0);

    reset();
    passes = [{ ...revoked }, { ...existingPass(), id: "pass_valid" }];
    const revokedBefore = structuredClone(passes[0]);
    assert.equal((await webhook(webhookRequest())).status, 200);
    assert.deepEqual(passes[0], revokedBefore, "a mixed subscription leaves its revoked row untouched");
    assert.equal(passes[1].expires_at, expectedExpiry, "a valid row on that subscription still updates");
    reset();
    passes = [existingPass()];
    subscription.current_period_end = periodEnd;
    subscription.items.data = [{ id: "si_monthly", price: approvedItem.price }];
    assert.equal((await webhook(webhookRequest())).status, 200);
    assert.equal(passes[0].expires_at, expectedExpiry, "older webhook payloads retain the shared subscription period");

    reset();
    passes = [existingPass()];
    const priorExpiry = passes[0].expires_at;
    subscription.items.data = [];
    assert.equal((await webhook(webhookRequest())).status, 500);
    assert.equal(mutations, 0);
    assert.equal(passes[0].expires_at, priorExpiry, "missing item data preserves existing expiry without granting another month");
    assert.equal(failedEvents, 1);

    subscription.status = "canceled";
    eventType = "customer.subscription.deleted";
    assert.equal((await webhook(webhookRequest())).status, 200, "cancellation needs no active billing period");
    assert.equal(passes[0].uses_remaining, 0);
    assert.ok(Date.parse(passes[0].expires_at) <= Date.now());

    // Revocation is terminal: a replayed or late checkout event for a refunded
    // subscription is rejected at the grant, never retried, never revived.
    reset();
    eventType = "checkout.session.completed";
    passes = [{
      ...existingPass(), revoked_at: new Date(nowUnix * 1000).toISOString(), revocation_reason: "refund", uses_remaining: 0,
    }];
    assert.equal((await webhook(webhookRequest())).status, 200, "a replayed checkout for a refunded subscription is acknowledged");
    assert.equal(rejectedEvents, 1, "the event is rejected as blocked rather than retried");
    assert.equal(failedEvents, 0);
    assert.equal(mutations, 0, "a refunded subscription pass is never revived");
    assert.equal(passes[0].revocation_reason, "refund");
    assert.equal(passes[0].revoked_at, new Date(nowUnix * 1000).toISOString());

    // A reversal that lands after the route's own checks is still caught by
    // the grant transition, and the return page learns it is terminal.
    reset();
    blocks.set(session.id, "refund");
    const blockedConfirm = await confirm(confirmRequest());
    const blockedBody = await blockedConfirm.json();
    assert.equal(blockedConfirm.status, 409);
    assert.equal(blockedBody.state, "access_revoked");
    assert.equal(blockedBody.ok, false);
    assert.equal(blockedBody.pending, false, "a reversed purchase must not keep the return page polling");
    assert.equal(mutations, 0);

    reset();
    blocks.set(session.id, "dispute");
    const blockedRestore = await restore();
    assert.equal(blockedRestore.status, 200);
    const blockedResult = await blockedRestore.json();
    assert.equal(blockedResult.restored, 0, "restore cannot regrant a disputed purchase");
    assert.match(blockedResult.message, /contact support before paying again/);
    assert.equal(mutations, 0);

    reset();
    stripe.customers.list = async () => ({ data: [] });
    const noMatch = await (await restore()).json();
    assert.equal(noMatch.restored, 0);
    assert.match(noMatch.message, /receipt went to another address/);
    passes = [existingPass()];
    const alreadyActive = await (await restore()).json();
    assert.equal(alreadyActive.restored, 0);
    assert.equal(alreadyActive.active_after, 1);
    assert.equal(alreadyActive.message, "This account already has access.");

    console.log("Billing subscription route tests passed");
  } finally {
    runtimeModule._load = originalLoad;
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
