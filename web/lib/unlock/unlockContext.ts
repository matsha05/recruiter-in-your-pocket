"use client";

import { forgetCompletedGuestReport } from "../reports/anonymous-report-recovery-client";

export type UnlockSection = 'bullet_upgrades' | 'missing_wins' | 'job_alignment' | 'export_pdf' | 'evidence_ledger';

export interface UnlockContext {
    section: UnlockSection;
    reportId?: string;
    itemIndex?: number;
    timestamp: number;
}

const STORAGE_KEY = 'riyp_unlock_context';
const CHECKOUT_WORKSPACE_KEY = 'riyp_checkout_workspace';

export interface CheckoutWorkspaceState {
    report: unknown;
    /** The signed-in account at checkout or the one explicitly chosen on return. */
    accountId?: string;
    resumeText: string;
    jobDescription: string;
    timestamp: number;
}

export function saveUnlockContext(ctx: Omit<UnlockContext, 'timestamp'>) {
    if (typeof window === 'undefined') return;

    const context: UnlockContext = {
        ...ctx,
        timestamp: Date.now()
    };

    try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(context));
    } catch {
        // The optional return section must not block checkout.
    }
}

export function getUnlockContext(): UnlockContext | null {
    if (typeof window === 'undefined') return null;

    try {
        const stored = window.localStorage.getItem(STORAGE_KEY);
        if (!stored) return null;
        const context = JSON.parse(stored) as UnlockContext;

        // Context expires after 5 minutes to stay relevant for the checkout flow
        const CONTEXT_EXPIRY_MS = 5 * 60 * 1000; // 5 minutes – tight window for checkout flow
        const isExpired = Date.now() - context.timestamp > CONTEXT_EXPIRY_MS;
        if (isExpired) {
            clearUnlockContext();
            return null;
        }

        return context;
    } catch (e) {
        return null;
    }
}

export function clearUnlockContext() {
    if (typeof window === 'undefined') return;
    try {
        window.localStorage.removeItem(STORAGE_KEY);
    } catch {
        // The section also expires without storage access.
    }
}

export function saveCheckoutWorkspaceState(state: Omit<CheckoutWorkspaceState, 'timestamp'>) {
    if (typeof window === 'undefined' || !state.report) return;
    storeCheckoutWorkspaceState({ ...state, timestamp: Date.now() });
}

function storeCheckoutWorkspaceState(state: CheckoutWorkspaceState) {
    const stored = JSON.stringify(state);
    window.sessionStorage.setItem(CHECKOUT_WORKSPACE_KEY, stored);
    // Keep guest recovery until this tab has its own verified retry copy. The
    // account can claim by ID and cookie even after the shared marker is gone.
    if (window.sessionStorage.getItem(CHECKOUT_WORKSPACE_KEY) !== stored) throw new Error("Checkout report not stored");
    if (state.accountId) return detachGuestMarker(state);
}

function detachGuestMarker(state: CheckoutWorkspaceState) {
    const recoveryId = (state.report as { recovery_id?: unknown } | null)?.recovery_id;
    if (typeof recoveryId === "string" && recoveryId) return forgetCompletedGuestReport(recoveryId);
}

function removeCheckoutWorkspaceState() {
    try {
        window.sessionStorage.removeItem(CHECKOUT_WORKSPACE_KEY);
        return window.sessionStorage.getItem(CHECKOUT_WORKSPACE_KEY) === null;
    } catch {
        return false;
    }
}

export function readCheckoutWorkspaceState(): CheckoutWorkspaceState | null {
    if (typeof window === 'undefined') return null;
    let stored: string | null;
    try {
        stored = window.sessionStorage.getItem(CHECKOUT_WORKSPACE_KEY);
    } catch {
        return null;
    }
    if (!stored) return null;
    try {
        const state = JSON.parse(stored) as CheckoutWorkspaceState;
        const age = Date.now() - state.timestamp;
        if (state.report && Number.isFinite(age) && age >= 0 && age < 45 * 60 * 1000) {
            // A previous tab binding may have outlasted a storage failure.
            if (state.accountId) detachGuestMarker(state);
            return state;
        }
    } catch {
        // An unreadable handoff cannot be restored.
    }
    removeCheckoutWorkspaceState();
    return null;
}

// Choosing an account binds this tab until the server confirms the save.
// A failed attempt or a reload must not reset the original expiry.
export function bindCheckoutWorkspaceState(state: CheckoutWorkspaceState, accountId: string) {
    if (!accountId || (state.accountId && state.accountId !== accountId)) throw new Error("Checkout account changed");
    return storeCheckoutWorkspaceState({ ...state, accountId });
}

export function takeCheckoutWorkspaceState(timestamp?: number): CheckoutWorkspaceState | null {
    const state = readCheckoutWorkspaceState();
    if (!state || (timestamp !== undefined && state.timestamp !== timestamp)) return null;
    return removeCheckoutWorkspaceState() ? state : null;
}

export function scheduleCheckoutWorkspaceExpiry() {
    const state = readCheckoutWorkspaceState();
    if (!state) return;
    const { timestamp } = state;
    const remaining = Math.max(0, 45 * 60 * 1000 - (Date.now() - timestamp));
    window.setTimeout(() => takeCheckoutWorkspaceState(timestamp), remaining);
}
