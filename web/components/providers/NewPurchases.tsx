"use client";

import { createContext, useContext } from "react";
import { isLaunchFlagEnabled } from "@/lib/launch/flags";

// Only the pause decision crosses the server boundary. Billing history,
// purchase confirmation and restore stay available during a sales pause.
// The checkout route still enforces the current switch on every request.
export const PurchasesPaused = createContext(false);

export function useNewPurchases() {
  const paused = useContext(PurchasesPaused);
  return isLaunchFlagEnabled("billingUnlock") && !paused;
}
