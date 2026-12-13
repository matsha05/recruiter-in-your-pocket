"use client";

import { accountBalanceLine, formatPassExpiry, isPassSpent, nextReportExpiryLine, readAuthoritativePassAccess } from "@/lib/billing/accountPassStatus";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
    GoogleChromeLogo as Chrome,
    CircleNotch as Loader2,
    ArrowsClockwise as RefreshCw,
    ArrowSquareOut as ExternalLink,
    ShieldWarning as ShieldAlert
} from "@phosphor-icons/react";
import { toast } from "sonner";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm, useWatch } from "react-hook-form";

import { useAuth } from "@/components/providers/AuthProvider";
import { createSupabaseBrowserClient } from "@/lib/supabase/browserClient";
import DefaultResumeSection from "@/components/settings/DefaultResumeSection";
import type { PricingTier } from "@/components/shared/PricingCard";
import { JOB_SEARCH_PASS_DECISION, PRICING_PLANS } from "@/lib/billing/pricing";
import ConfirmModal from "@/components/shared/ConfirmModal";
import { cn } from "@/lib/utils";
import { ClientActionError, getClientActionError } from "@/lib/client-action-error";
import { getPassStatus, getPassStatusLabel, getTierLabel, isUnlimitedPassTier } from "@/lib/billing/entitlements";
import { Analytics } from "@/lib/analytics";
import { AppPageIntro } from "@/components/layout/AppPageIntro";
import settings from "./Settings.module.css";
import { ActionFeedback } from "@/components/ui/action-feedback";
import { cadenceEnabled, isLaunchFlagEnabled } from "@/lib/launch/flags";
import { useNewPurchases } from "@/components/providers/NewPurchases";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";

type Tab = "account" | "matching" | "billing";

const TABS: { id: Tab; label: string; href: string }[] = [
    { id: "account", label: "Account", href: "/settings/account" },
    { id: "matching", label: "Matching", href: "/settings/matching" },
    { id: "billing", label: "Billing", href: "/settings/billing" }
];

type PassRecord = {
    id: string;
    tier: string;
    uses_remaining?: number | null;
    expires_at: string;
    created_at: string;
    revoked_at?: string | null;
    revocation_reason?: string | null;
};

type ReceiptRecord = {
    id: string;
    number: string | null;
    status: string | null;
    amount_paid: number;
    currency: string | null;
    created_at: string;
    hosted_invoice_url: string | null;
    invoice_pdf: string | null;
};

type ProfileFormValues = {
    displayName: string;
};

type GuestCheckoutFormValues = {
    guestEmail: string;
};

type ExportJobRecord = {
    id: string;
    status: "pending" | "running" | "completed" | "failed" | "expired";
    format: string;
    requested_at: string;
    started_at: string | null;
    completed_at: string | null;
    expires_at: string | null;
    error_message: string | null;
};

interface SettingsClientProps {
    initialTab?: Tab;
}

function formatDate(input?: string | null) {
    if (!input) return null;
    const date = new Date(input);
    if (Number.isNaN(date.getTime())) return null;
    return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function formatAmount(cents: number, currency: string | null) {
    const code = (currency || "USD").toUpperCase();
    try {
        return new Intl.NumberFormat("en-US", { style: "currency", currency: code }).format(Number(cents || 0) / 100);
    } catch {
        return `${code} ${(Number(cents || 0) / 100).toFixed(2)}`;
    }
}

async function fetchPassesRequest(): Promise<PassRecord[]> {
    const res = await fetch("/api/passes");
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok || !Array.isArray(data.passes)) {
        throw new ClientActionError(data?.message, "We couldn't load your purchases. Try again.");
    }
    return data.passes;
}

async function fetchReceiptsRequest(): Promise<ReceiptRecord[]> {
    const res = await fetch("/api/billing/receipts");
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok || !Array.isArray(data.receipts)) {
        throw new ClientActionError(data?.message, "We couldn't load your receipts. Try again.");
    }
    return data.receipts;
}

// The next review uses the credits that end first. Keep other purchases in receipt order.
function creditDeadline(pass: PassRecord, now: Date) {
    return !isUnlimitedPassTier(pass.tier) && getPassStatus(pass, now) === "active"
        ? Date.parse(pass.expires_at) : Number.MAX_SAFE_INTEGER;
}

function Purchase({ pass, now }: { pass: PassRecord; now: Date }) {
    const status = getPassStatus(pass, now);
    const purchased = formatDate(pass.created_at);
    const end = pass.expires_at ? formatPassExpiry(pass.expires_at) : null;
    const finite = !isUnlimitedPassTier(pass.tier);
    const details: string[] = [];
    if (status === "active" && finite) details.push(`${pass.uses_remaining} remaining`);
    if (end && pass.tier !== "lifetime") {
        if (status === "used") details.push(`Job comparisons until ${end}`);
        if (status === "active") details.push(finite ? `Expires ${end}` : `Current period ends ${end}`);
        if (status === "expired") details.push(`Expired ${end}`);
    }
    return (
        <li className={settings.item}>
            <div>
                <span className={settings.strong}>{getTierLabel(pass.tier)}</span>{purchased && ` · ${purchased}`}
                {details.length > 0 && <p className={settings.quiet}>{details.join(" · ")}</p>}
            </div>
            <span className={status === "active" ? settings.status : status === "revoked" ? settings.statusBad : settings.statusQuiet}>
                {getPassStatusLabel(pass, now)}
            </span>
        </li>
    );
}

export default function SettingsClient({ initialTab = "account" }: SettingsClientProps) {
    const pathname = usePathname();
    const { user, refreshUser, isLoading: authLoading } = useAuth();
    const queryClient = useQueryClient();
    const billingEnabled = isLaunchFlagEnabled("billingUnlock");
    const purchasesEnabled = useNewPurchases();
    const matchingEnabled = isLaunchFlagEnabled("extensionSync");
    const visibleTabs = TABS.filter((tab) => {
        if (tab.id === "billing") return billingEnabled;
        if (tab.id === "matching") return matchingEnabled;
        return true;
    });
    const requestedTabIsHidden =
        (!billingEnabled && initialTab === "billing") ||
        (!matchingEnabled && initialTab === "matching");

    const [activeTab, setActiveTab] = useState<Tab>(requestedTabIsHidden ? "account" : initialTab);
    const [isCheckoutLoading, setIsCheckoutLoading] = useState<PricingTier | null>(null);
    const [showEmailInput, setShowEmailInput] = useState<PricingTier | null>(null);
    const [isPortalLoading, setIsPortalLoading] = useState(false);
    const [isRestoreLoading, setIsRestoreLoading] = useState(false);

    const [isDeletingAccount, setIsDeletingAccount] = useState(false);
    const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);
    const [isExportingData, setIsExportingData] = useState(false);

    const profileForm = useForm<ProfileFormValues>({
        defaultValues: { displayName: "" }
    });
    const guestCheckoutForm = useForm<GuestCheckoutFormValues>({
        defaultValues: { guestEmail: "" }
    });
    const displayNameValue = useWatch({ control: profileForm.control, name: "displayName" }) || "";
    const guestEmailValue = useWatch({ control: guestCheckoutForm.control, name: "guestEmail" }) || "";

    const {
        data: passes = [],
        isSuccess: passesLoaded,
        isFetching: loadingPasses,
        error: passesError,
        refetch: refetchPasses,
    } = useQuery({
        queryKey: ["settings", "passes", user?.id],
        queryFn: fetchPassesRequest,
        enabled: billingEnabled && activeTab === "billing" && Boolean(user?.email),
        // A report can have been used since the last visit, even seconds ago.
        staleTime: 0,
    });

    const {
        data: receipts = [],
        isLoading: loadingReceipts,
        isFetching: refreshingReceipts,
        error: receiptsError,
        refetch: refetchReceipts,
    } = useQuery({
        queryKey: ["settings", "receipts", user?.id],
        queryFn: fetchReceiptsRequest,
        enabled: billingEnabled && activeTab === "billing" && Boolean(user?.email),
        staleTime: 30_000,
    });

    useEffect(() => {
        setActiveTab(requestedTabIsHidden ? "account" : initialTab);
    }, [initialTab, requestedTabIsHidden]);

    useEffect(() => {
        profileForm.reset({ displayName: user?.firstName || "" });
        if (user?.email) {
            guestCheckoutForm.reset({ guestEmail: user.email });
        }
    }, [user?.firstName, user?.email, profileForm, guestCheckoutForm]);

    async function handleSaveProfile(values: ProfileFormValues) {
        const trimmed = values.displayName.trim();
        if (!trimmed) return;
        try {
            const supabase = createSupabaseBrowserClient();
            const { error } = await supabase.auth.updateUser({ data: { first_name: trimmed } });
            if (error) throw error;
            await refreshUser?.();
            profileForm.reset({ displayName: trimmed });
            toast.success("Name saved.");
        } catch (err: any) {
            toast.error("We couldn't save your name. Try again.");
        }
    }

    async function handleDeleteAccount() {
        if (isExportingData) return;
        setIsDeleteConfirmOpen(false);
        setIsDeletingAccount(true);
        try {
            const res = await fetch("/api/account/delete", { method: "DELETE" });
            const data = await res.json();
            if (!data.ok) {
                throw new ClientActionError(data.message, "We couldn't delete your account. Try again or contact support.");
            }

            // The server clears the SSR cookie and returns Clear-Site-Data.
            // Remove the browser client's in-memory session too before leaving
            // the private app shell.
            const supabase = createSupabaseBrowserClient();
            const { error: signOutError } = await supabase.auth.signOut({ scope: "local" });
            if (signOutError) {
                console.warn("Browser session cleanup reported an error after account deletion");
            }
            queryClient.clear();
            toast.success("Account deleted.");
            window.location.replace("/");
        } catch (err: any) {
            toast.error(getClientActionError(err, "We couldn't delete your account. Try again or contact support."));
        } finally {
            setIsDeletingAccount(false);
        }
    }

    async function handleExportData() {
        if (isDeletingAccount) return;
        setIsExportingData(true);
        try {
            Analytics.track("account_export_requested", { source: "settings" });

            const createRes = await fetch("/api/account/export", { method: "POST" });
            const createData = await createRes.json().catch(() => ({} as any));
            if (!createRes.ok || !createData?.ok || !createData?.job?.id) {
                throw new ClientActionError(createData?.message, "We couldn't start your download. Try Export data again.");
            }

            const jobId = String(createData.job.id);
            let job: ExportJobRecord | null = createData.job as ExportJobRecord;
            const maxAttempts = 24;

            if (job?.status !== "completed") {
                toast.message("Preparing export", {
                    description: "We're gathering your account data for download.",
                });
            }

            for (let attempt = 0; attempt < maxAttempts && job?.status !== "completed"; attempt += 1) {
                const waitMs = Math.min(1200 + attempt * 250, 4000);
                await new Promise((resolve) => setTimeout(resolve, waitMs));

                const statusRes = await fetch(`/api/account/export?jobId=${encodeURIComponent(jobId)}`, {
                    cache: "no-store"
                });
                const statusData = await statusRes.json().catch(() => ({} as any));
                if (!statusRes.ok || !statusData?.ok || !statusData?.job) {
                    throw new ClientActionError(statusData?.message, "We couldn't check whether your download is ready. Try Export data again.");
                }

                job = statusData.job as ExportJobRecord;
                if (job.status === "failed" || job.status === "expired") {
                    throw new ClientActionError(job.error_message, "We couldn't prepare your download. Try Export data again.");
                }
            }

            if (!job || job.status !== "completed") {
                throw new ClientActionError(null, "Your export is still processing. Try again in a moment.");
            }

            const downloadRes = await fetch(`/api/account/export?jobId=${encodeURIComponent(jobId)}&download=1`);
            if (!downloadRes.ok) {
                const data = await downloadRes.json().catch(() => ({} as any));
                throw new ClientActionError(data?.message, "We couldn't download your account data. Try Export data again.");
            }

            const blob = await downloadRes.blob();
            const disposition = downloadRes.headers.get("content-disposition") || "";
            const nameMatch = disposition.match(/filename=\"([^\"]+)\"/);
            const filename = nameMatch?.[1] || "riyp-account-export.json";

            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);

            Analytics.track("account_export_completed", { source: "settings" });
            toast.success("Download started.");
        } catch (err: any) {
            toast.error(getClientActionError(err, "We couldn't download your account data. Try Export data again."));
        } finally {
            setIsExportingData(false);
        }
    }

    async function handleCheckout(tier: PricingTier, emailOverride?: string) {
        if (tier !== "30d") return;
        const email = user?.email || emailOverride || guestCheckoutForm.getValues("guestEmail").trim();
        if (!email) {
            setShowEmailInput(tier);
            return;
        }

        try {
            setIsCheckoutLoading(tier);
            Analytics.checkoutStarted(tier, 29);
            const res = await fetch("/api/checkout", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    email,
                    tier,
                    source: "settings",
                    idempotencyKey: crypto.randomUUID()
                })
            });
            const data = await res.json();
            if (!data.ok || !data.url) {
                throw new ClientActionError(data.message, "We couldn't open checkout. Try again.");
            }
            window.location.href = data.url;
        } catch (err: any) {
            Analytics.track("checkout_start_failed", { source: "settings", tier });
            toast.error(getClientActionError(err, "We couldn't open checkout. Try again."));
        } finally {
            setIsCheckoutLoading(null);
            setShowEmailInput(null);
        }
    }

    async function handleOpenBillingPortal() {
        setIsPortalLoading(true);
        try {
            Analytics.track("billing_portal_open_requested", { source: "settings" });
            const res = await fetch("/api/billing/portal", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ returnTo: "settings" })
            });
            const data = await res.json();
            if (!data.ok || !data.url) {
                throw new ClientActionError(data.message, "We couldn't open the billing portal. Try again.");
            }

            window.location.href = data.url;
        } catch (err: any) {
            toast.error(getClientActionError(err, "We couldn't open the billing portal. Try again."));
        } finally {
            setIsPortalLoading(false);
        }
    }

    async function handleRestoreAccess() {
        setIsRestoreLoading(true);
        try {
            Analytics.track("billing_restore_requested", { source: "settings" });
            const res = await fetch("/api/billing/restore", { method: "POST" });
            const data = await res.json();
            if (!data.ok) {
                throw new ClientActionError(data.message, "We couldn't restore your purchase. Try again.");
            }

            await Promise.all([
                queryClient.invalidateQueries({ queryKey: ["settings", "passes", user?.id] }),
                queryClient.invalidateQueries({ queryKey: ["settings", "receipts", user?.id] }),
                refreshUser?.()
            ]);
            toast.success("Access check complete", {
                description: data.message || "Your purchases and available reports are up to date."
            });
            Analytics.track("billing_restore_succeeded", { restored: data.restored || 0 });
        } catch (err: any) {
            toast.error(getClientActionError(err, "We couldn't restore your purchase. Try again."));
        } finally {
            setIsRestoreLoading(false);
        }
    }

    const handleGuestSubmit = guestCheckoutForm.handleSubmit(async (values) => {
        if (showEmailInput) {
            await handleCheckout(showEmailInput, values.guestEmail.trim());
        }
    });

    // Account uses the signed-in balance. Billing waits for the current purchase
    // list so its total, dates and offer never come from a previous visit.
    const onBilling = activeTab === "billing";
    const now = new Date();
    const access = onBilling && passesLoaded && !loadingPasses
        ? readAuthoritativePassAccess(true, { ok: true, passes }, now)
        : null;
    const overlapping = (access?.activeCreditPassCount ?? 0) > 1;
    const nextExpiry = overlapping ? nextReportExpiryLine(access?.nextReportExpiry) : null;
    const purchases = overlapping
        ? [...passes].sort((a, b) => creditDeadline(a, now) - creditDeadline(b, now))
        : passes;
    const account = !onBilling ? user : access ? { ...user, ...access } : null;
    // Don't turn a missing purchase or an incomplete status into a sales pitch.
    const showRestoreNudge = access?.membership === "free" && user?.membership && user.membership !== "free";
    const unlimited = [account?.membership, user?.membership].some(tier => tier === "monthly" || tier === "lifetime");
    const balance = account?.membership && !showRestoreNudge ? accountBalanceLine(account) : null;
    const freeReportUsed = balance && account?.membership === "free" && account.freeUsesLeft === 0 && !isPassSpent(account);
    const accessLabel = freeReportUsed ? "You’ve used your free report" : balance;
    const showOffer = access && accessLabel && !unlimited;

    if (authLoading) {
        return (
            <div data-visual-anchor="settings-loading" className="min-h-full bg-background pb-20" role="status" aria-live="polite">
                <div className="mx-auto box-content w-auto max-w-column px-[var(--marketing-gutter)] pt-8 sm:pt-12 [&>*]:max-w-account">
                    <AppPageIntro
                        anchor="settings-loading"
                        title="Opening your settings"
                    />
                    <div className="app-card mt-8 flex min-h-40 items-center justify-center gap-3 p-8 text-sm text-muted-foreground">
                        <Loader2 className="size-5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                        Loading account settings…
                    </div>
                </div>
            </div>
        );
    }

    if (!user) {
        return (
            <div data-visual-anchor="settings-page" className="min-h-full bg-background pb-20">
                <div className="mx-auto box-content w-auto max-w-column px-[var(--marketing-gutter)] pt-8 sm:pt-12 [&>*]:max-w-account space-y-6">
                    <AppPageIntro
                        anchor="settings-page"
                        title="Settings"
                    />

                    <section className="app-card p-6 text-left sm:p-8">
                        <ShieldAlert className="size-8 text-brand" />
                        <h2 className="mt-5 font-sans text-heading text-foreground">
                            Sign in to open settings
                        </h2>
                        <div className="mt-6 flex flex-wrap items-center gap-3">
                            <Button asChild>
                                <Link href={`/auth?from=settings&next=${encodeURIComponent(pathname || `/settings/${activeTab}`)}`}>
                                    Sign in
                                </Link>
                            </Button>
                            <Button asChild variant="secondary">
                                <Link
                                    href="/workspace"
                                >
                                    Back to workspace
                                </Link>
                            </Button>
                        </div>
                    </section>
                </div>
            </div>
        );
    }

    return (
        <div data-visual-anchor="settings-page" className="min-h-full bg-background pb-20">
            <div className={settings.container}>
                <div className={settings.heading}>
                    <h1 className={cadenceEnabled ? "riyp-type-title" : "app-page-title"}>Settings</h1>
                    {activeTab !== "billing" && accessLabel && <p className={settings.caption}>{accessLabel}</p>}
                    {matchingEnabled && (
                        <Link className={cn("focus-ring riyp-link", settings.link)} href="/extension">
                            <Chrome aria-hidden="true" className="size-4" /> Extension
                        </Link>
                    )}
                </div>

                {visibleTabs.length > 1 && (
                    <nav aria-label="Settings sections" className={settings.tabs}>
                        {visibleTabs.map(({ id, label, href }) => (
                            <Link
                                key={id}
                                href={href}
                                className={cn("focus-ring riyp-type-navigation", settings.tab, activeTab === id && settings.tabActive)}
                                aria-current={activeTab === id ? "page" : undefined}
                            >
                                {label}
                            </Link>
                        ))}
                    </nav>
                )}

                <div className="space-y-8">
                    {activeTab === "account" && (
                        <div className="ui-state-enter">
                            <div className={settings.rows}>
                                <form className={settings.row} onSubmit={profileForm.handleSubmit(handleSaveProfile)}>
                                    <label htmlFor="settings-display-name" className={settings.rowHead}>First name</label>
                                    <div className={settings.rowBody}>
                                        <Input
                                            id="settings-display-name"
                                            type="text"
                                            autoComplete="given-name"
                                            {...profileForm.register("displayName")}
                                            className={cn(settings.field, "riyp-type-input")}
                                        />
                                    </div>
                                    <div className={settings.rowAction}>
                                        <Button
                                            type="submit"
                                            variant="secondary"
                                            size="sm"
                                            aria-busy={profileForm.formState.isSubmitting}
                                            disabled={
                                                profileForm.formState.isSubmitting ||
                                                !displayNameValue.trim() ||
                                                displayNameValue === (user?.firstName || "")
                                            }
                                        >
                                            <ActionFeedback state={profileForm.formState.isSubmitting ? "pending" : "idle"} states={{ idle: { label: "Save name" }, pending: { label: "Saving…", icon: <Loader2 className="size-3 animate-spin motion-reduce:animate-none" aria-hidden="true" /> } }} />
                                        </Button>
                                    </div>
                                </form>
                                <div className={settings.row}>
                                    <h2 className={settings.rowHead}>Sign-in email</h2>
                                    <div className={settings.rowBody}><p>{user?.email}</p></div>
                                </div>
                                <div className={settings.row}>
                                    <h2 className={settings.rowHead}>Your data</h2>
                                    <div className={settings.rowBody}>
                                        <p>Download your profile, reports, answers and purchase history in one file. For a PDF, open a saved report.</p>
                                        <Link href="/privacy" className={cn("focus-ring riyp-link", settings.link)}>How we handle your data</Link>
                                    </div>
                                    <div className={settings.rowAction}>
                                        <Button type="button"
                                            onClick={handleExportData}
                                            disabled={isExportingData || isDeletingAccount}
                                            aria-busy={isExportingData}
                                            variant="secondary" size="sm"
                                        >
                                            <ActionFeedback state={isExportingData ? "pending" : "idle"} states={{ idle: { label: "Export data" }, pending: { label: "Preparing export…" } }} />
                                        </Button>
                                    </div>
                                </div>
                                <div className={settings.row}>
                                    <h2 className={settings.rowHead}>Before you delete</h2>
                                    <div className={settings.rowBody}><p>You’ll lose your saved work and any reports left on your pass. To keep a copy, export your data first and wait for the download to finish.</p></div>
                                    <div className={settings.rowAction}>
                                        <Button type="button"
                                            onClick={() => setIsDeleteConfirmOpen(true)}
                                            disabled={isDeletingAccount || isExportingData}
                                            aria-busy={isDeletingAccount}
                                            variant="destructive" size="sm"
                                        >
                                            <ActionFeedback state={isDeletingAccount ? "pending" : "idle"} states={{ idle: { label: "Delete account" }, pending: { label: "Deleting…" } }} />
                                        </Button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}

                    {activeTab === "matching" && (
                        <div className="mt-6 space-y-6 ui-state-enter">
                            <h2 className="text-lg font-medium text-foreground">Job matching</h2>
                            <DefaultResumeSection />
                        </div>
                    )}

                    {activeTab === "billing" && (
                        <div className={cn(settings.rows, "ui-state-enter")}>
                            <div className={settings.row}>
                                <h2 className={settings.rowHead}>Your reports</h2>
                                <div className={settings.rowBody}>
                                    {accessLabel ? (
                                        <p className={cn(settings.balance, cadenceEnabled && "riyp-type-figure-title")}>{accessLabel}</p>
                                    ) : loadingPasses ? (
                                        <p role="status">Checking your balance…</p>
                                    ) : (
                                        <p>We couldn’t confirm your balance.</p>
                                    )}
                                    {nextExpiry && <p>{nextExpiry}</p>}
                                    {freeReportUsed && <p>You can still edit and download any report you’ve saved.</p>}
                                    {accessLabel && isPassSpent(account) && (
                                        <p>You can still compare a resume we’ve reviewed with a job posting until your pass expires.</p>
                                    )}
                                    {user.email && <p className={settings.quiet}>{user.email}</p>}
                                    {showOffer && !purchasesEnabled && <p>New passes are paused for now.</p>}
                                    {showRestoreNudge && <p>If you used a different email at checkout, sign in with that email and choose Restore access.</p>}
                                </div>
                                <div className={settings.rowAction}>
                                        <Button type="button"
                                            onClick={handleRestoreAccess}
                                            disabled={isRestoreLoading}
                                            aria-busy={isRestoreLoading}
                                            variant="secondary"
                                        >
                                            <ActionFeedback state={isRestoreLoading ? "pending" : "idle"} states={{ idle: { label: "Restore access", icon: <RefreshCw className="size-4" /> }, pending: { label: "Checking access…", icon: <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> } }} />
                                        </Button>
                                        {unlimited && (
                                            <Button type="button"
                                                onClick={handleOpenBillingPortal}
                                                disabled={isPortalLoading}
                                                aria-busy={isPortalLoading}
                                            >
                                                <ActionFeedback state={isPortalLoading ? "pending" : "idle"} states={{ idle: { label: "Manage legacy plan", icon: <ExternalLink className="size-4" /> }, pending: { label: "Opening billing…", icon: <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> } }} />
                                            </Button>
                                        )}
                                </div>
                            </div>
                            <div className={settings.row}>
                                <h2 className={settings.rowHead}>Purchases</h2>
                                <div className={cn(settings.rowBody, settings.records)}>
                                    {!user.email ? (
                                        <p>Sign in with your checkout email to see your purchases.</p>
                                    ) : loadingPasses ? (
                                        <p role="status">Looking up your purchases…</p>
                                    ) : passesError ? (
                                        <>
                                            <p role="alert">We couldn’t load your purchase history.</p>
                                            <Button variant="secondary" size="sm" type="button" onClick={() => void refetchPasses()}>
                                                Try again
                                            </Button>
                                        </>
                                    ) : passes.length === 0 ? (
                                        <p>No purchases on this account.{!showRestoreNudge && " Already paid? Choose Restore access."}</p>
                                    ) : (
                                        <ul className={settings.list}>
                                            {purchases.map((pass) => <Purchase key={pass.id} pass={pass} now={now} />)}
                                        </ul>
                                    )}
                                </div>
                            </div>

                            <div className={settings.row}>
                                <h2 className={settings.rowHead}>Receipts</h2>
                                <div className={settings.rowBody}>
                                    {!user.email ? (
                                        <p>Sign in with your checkout email to see your receipts.</p>
                                    ) : loadingReceipts ? (
                                        <p role="status">Looking up your receipts…</p>
                                    ) : receiptsError ? (
                                        <p role="alert">We couldn’t load your receipts. If you need one now, email support@recruiterinyourpocket.com.</p>
                                    ) : receipts.length === 0 ? (
                                        <p>No receipts yet. If you just paid, try refreshing.</p>
                                    ) : (
                                        <ul className={settings.list}>
                                            {receipts.map((receipt) => (
                                                <li key={receipt.id} className={settings.item}>
                                                    <div>
                                                        <span className={settings.strong}>{formatAmount(receipt.amount_paid, receipt.currency)}</span> · {formatDate(receipt.created_at)}
                                                        <p className={settings.quiet}>{receipt.number || receipt.id}
                                                            {receipt.status && <> · {receipt.status.charAt(0).toUpperCase() + receipt.status.slice(1)}</>}
                                                        </p>
                                                    </div>
                                                    <span className={settings.rowAction}>
                                                        {receipt.hosted_invoice_url && (
                                                            <a href={receipt.hosted_invoice_url} target="_blank" rel="noreferrer" className={cn("focus-ring riyp-link", settings.link)}>
                                                                Receipt<span className="sr-only"> {receipt.number || receipt.id} (opens in a new tab)</span>
                                                            </a>
                                                        )}
                                                        {receipt.invoice_pdf && (
                                                            <a href={receipt.invoice_pdf} target="_blank" rel="noreferrer" className={cn("focus-ring riyp-link", settings.link)}>
                                                                PDF<span className="sr-only"> for receipt {receipt.number || receipt.id} (opens in a new tab)</span>
                                                            </a>
                                                        )}
                                                    </span>
                                                </li>
                                            ))}
                                        </ul>
                                    )}
                                </div>
                                <div className={settings.rowAction}>
                                    <Button type="button" variant="quiet" size="sm" onClick={() => void refetchReceipts()} disabled={!user.email || refreshingReceipts} aria-busy={refreshingReceipts}>
                                        <ActionFeedback state={refreshingReceipts ? "pending" : "idle"} states={{
                                            idle: { label: receiptsError ? "Try again" : "Refresh receipts" },
                                            pending: { label: "Refreshing…" }
                                        }} />
                                    </Button>
                                </div>
                            </div>

                            {showOffer && purchasesEnabled && (
                                <div className={settings.row}>
                                    <h2 className={settings.rowHead}>{PRICING_PLANS["30d"].label}</h2>
                                    <div className={settings.rowBody}>
                                        <p>A new pass gives you five reports to use in 90 days. A fresh review of your edits uses one report. No automatic renewal.</p>
                                        {account?.freeUsesLeft === 1 && <p>We use reports on your pass before your free report.</p>}
                                    </div>
                                    <div className={settings.rowAction}>
                                        <Button type="button" variant="secondary"
                                            onClick={() => handleCheckout("30d")}
                                            disabled={isCheckoutLoading === "30d"}
                                            aria-busy={isCheckoutLoading === "30d"}
                                        >
                                            <ActionFeedback state={isCheckoutLoading === "30d" ? "pending" : "idle"} states={{
                                                idle: { label: JOB_SEARCH_PASS_DECISION.cta },
                                                pending: { label: "Opening checkout…", icon: <Loader2 aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" /> }
                                            }} />
                                        </Button>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}
                </div>

                <Dialog open={Boolean(showEmailInput)} onOpenChange={(open) => { if (!open) setShowEmailInput(null); }}>
                    <DialogContent className="max-w-auth gap-y-4 p-6 sm:p-8">
                        <DialogHeader className="text-center">
                            <DialogTitle className="font-sans text-heading">Where should we send your receipt?</DialogTitle>
                            <DialogDescription>Sign in with this email to use your pass.</DialogDescription>
                        </DialogHeader>
                            <form onSubmit={handleGuestSubmit} className="space-y-3">
                                <input
                                    type="email"
                                    required
                                    placeholder="you@example.com"
                                    {...guestCheckoutForm.register("guestEmail", {
                                        required: true,
                                        pattern: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
                                    })}
                                    aria-label="Billing email"
                                    className="min-h-12 w-full rounded-md border border-input bg-card px-4 py-2.5 text-base focus:outline-none focus:ring-2 focus:ring-ring/25"
                                    autoFocus
                                />
                                <Button
                                    type="submit"
                                    disabled={!guestEmailValue.trim() || !!isCheckoutLoading}
                                    aria-busy={!!isCheckoutLoading}
                                    className="w-full flex"
                                >
                                    <ActionFeedback state={isCheckoutLoading ? "pending" : "idle"} states={{ idle: { label: "Continue to checkout" }, pending: { label: "Opening checkout…", icon: <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> } }} />
                                </Button>
                            </form>
                            <button type="button" onClick={() => setShowEmailInput(null)} className="focus-ring min-h-11 w-full rounded-full text-sm text-muted-foreground hover:text-foreground">
                                Cancel
                            </button>
                    </DialogContent>
                </Dialog>

                <ConfirmModal
                    isOpen={isDeleteConfirmOpen}
                    onClose={() => setIsDeleteConfirmOpen(false)}
                    onConfirm={handleDeleteAccount}
                    title="Delete your account?"
                    description="You can’t undo this. We’ll cancel any monthly subscription first, then delete your account and saved work. Stripe may keep payment records. We keep limited records to stop old purchases from restoring access, handle disputes and meet legal requirements."
                    confirmText="Delete account"
                    cancelText="Keep account"
                    variant="destructive"
                    loading={isDeletingAccount}
                />
            </div>
        </div>
    );
}
