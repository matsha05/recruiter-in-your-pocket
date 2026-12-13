"use client";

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
    /** Set only when the tab entered checkout from a signed-in account. */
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

    localStorage.setItem(STORAGE_KEY, JSON.stringify(context));
}

export function getUnlockContext(): UnlockContext | null {
    if (typeof window === 'undefined') return null;

    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return null;

    try {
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
    localStorage.removeItem(STORAGE_KEY);
}

export function saveCheckoutWorkspaceState(state: Omit<CheckoutWorkspaceState, 'timestamp'>) {
    if (typeof window === 'undefined' || !state.report) return;
    sessionStorage.setItem(CHECKOUT_WORKSPACE_KEY, JSON.stringify({ ...state, timestamp: Date.now() }));
}

export function readCheckoutWorkspaceState(): CheckoutWorkspaceState | null {
    if (typeof window === 'undefined') return null;
    const stored = sessionStorage.getItem(CHECKOUT_WORKSPACE_KEY);
    if (!stored) return null;
    try {
        const state = JSON.parse(stored) as CheckoutWorkspaceState;
        const age = Date.now() - state.timestamp;
        if (state.report && Number.isFinite(age) && age >= 0 && age < 45 * 60 * 1000) return state;
    } catch {
        // An unreadable handoff cannot be restored.
    }
    sessionStorage.removeItem(CHECKOUT_WORKSPACE_KEY);
    return null;
}

// Choosing an account binds this tab until the server confirms the save.
// A failed attempt or a reload must not reset the original expiry.
export function bindCheckoutWorkspaceState(state: CheckoutWorkspaceState, accountId: string) {
    sessionStorage.setItem(CHECKOUT_WORKSPACE_KEY, JSON.stringify({ ...state, accountId }));
}

export function takeCheckoutWorkspaceState(timestamp?: number): CheckoutWorkspaceState | null {
    const state = readCheckoutWorkspaceState();
    if (!state || (timestamp !== undefined && state.timestamp !== timestamp)) return null;
    sessionStorage.removeItem(CHECKOUT_WORKSPACE_KEY);
    return state;
}

export function scheduleCheckoutWorkspaceExpiry() {
    if (typeof window === 'undefined') return;
    const stored = sessionStorage.getItem(CHECKOUT_WORKSPACE_KEY);
    if (!stored) return;

    try {
        const state = JSON.parse(stored) as CheckoutWorkspaceState;
        const remaining = Math.max(0, 45 * 60 * 1000 - (Date.now() - state.timestamp));
        window.setTimeout(() => takeCheckoutWorkspaceState(state.timestamp), remaining);
    } catch {
        sessionStorage.removeItem(CHECKOUT_WORKSPACE_KEY);
    }
}
