import type Stripe from "stripe";

type Portal = Pick<Stripe.BillingPortal.Configuration, "id" | "active" | "is_default" | "metadata" | "features">;

/** Stripe API-created configurations need not be the Dashboard default.
 * Only select a dedicated RIYP configuration or Stripe's existing default.
 * The Stripe client already scopes this list to the correct account and mode.
 */
export async function billingPortalConfiguration(stripe: Pick<Stripe, "billingPortal">): Promise<string | null> {
  let fallback: string | null = null;
  const configurations: AsyncIterable<Portal> = stripe.billingPortal.configurations.list({ active: true, limit: 100 });
  for await (const configuration of configurations) {
    if (!configuration.active || !configuration.features.invoice_history.enabled) continue;
    if (configuration.metadata?.riyp_portal === "customer_billing_v1") return configuration.id;
    if (configuration.is_default) fallback = configuration.id;
  }
  return fallback;
}
