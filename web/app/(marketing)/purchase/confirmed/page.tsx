import { Suspense } from "react";
import type { Metadata } from "next";
import PurchaseConfirmedClient from "@/components/purchase/PurchaseConfirmedClient";

export const metadata: Metadata = {
  title: "Payment status",
  description: "Check your Recruiter in Your Pocket payment or get help with a purchase.",
};

function PurchaseConfirmedFallback() {
  return (
    <div className="min-h-[calc(100vh-64px)] bg-background px-5 pb-20 pt-28 md:px-8 md:pt-36">
      <div className="mx-auto max-w-form rounded-2xl border border-line bg-card p-6 md:rounded-3xl md:p-10">
        <h1 className="font-display text-title text-foreground">Payment status</h1>
        <p className="mt-4 text-base text-muted-foreground">Loading your account…</p>
      </div>
    </div>
  );
}

export default function PurchaseConfirmedPage() {
  return (
    <Suspense fallback={<PurchaseConfirmedFallback />}>
      <PurchaseConfirmedClient />
    </Suspense>
  );
}
