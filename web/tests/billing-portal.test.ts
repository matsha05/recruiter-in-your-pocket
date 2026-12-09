import assert from "node:assert/strict";
import type Stripe from "stripe";
import { billingPortalConfiguration } from "../lib/billing/portalConfiguration";

const standard = { id: "bpc_default", active: true, is_default: true, features: { invoice_history: { enabled: true } } };
const dedicated = { ...standard, id: "bpc_riyp", is_default: false, metadata: { riyp_portal: "customer_billing_v1" } };

function resolve(...rows: unknown[]) {
  const list = async function* (params: { active: boolean }) {
    assert.equal(params.active, true);
    yield* rows;
  };
  return billingPortalConfiguration({ billingPortal: { configurations: { list } } } as unknown as Stripe);
}

async function run() {
  assert.equal(await resolve(), null);
  assert.equal(await resolve(standard), standard.id);
  assert.equal(await resolve(standard, dedicated), dedicated.id);
  assert.equal(await resolve({ ...dedicated, active: false }, standard), standard.id);
  assert.equal(await resolve({ ...dedicated, metadata: { riyp_portal: "unrelated" } }), null);
  assert.equal(await resolve({ ...standard, features: { invoice_history: { enabled: false } } }), null);
  console.log("Billing portal configuration tests passed");
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
