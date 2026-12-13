"use client";

import { useReportExitGuard } from "@/components/reports/report-exit-guard";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/providers/AuthProvider";
import { UserNav } from "@/components/shared/UserNav";
import { Wordmark } from "@/components/icons";
import { cn } from "@/lib/utils";
import { MobileNav } from "./MobileNav";
import styles from "./CadenceHeader.module.css";
import { cadenceEnabled, isLaunchFlagEnabled } from "@/lib/launch/flags";
import { navLinkHref } from "@/lib/navigation";

const APP_NAV = [
    { label: "New report", href: "/workspace" },
    { label: "My reports", href: "/reports" },
    { label: "Jobs", href: "/jobs" },
    { label: "Extension", href: "/extension" },
    { label: "Research", href: "/research" },
    { label: "After the offer", href: "/resources" },
].filter((item) => isLaunchFlagEnabled("extensionSync") || (item.href !== "/extension" && item.href !== "/jobs"));

export function AppHeader() {
    const pathname = usePathname();
    const { leave } = useReportExitGuard();
    const { user, signOut, isLoading: authLoading } = useAuth();
    const [workspaceReportVisible, setWorkspaceReportVisible] = useState(false);

    useEffect(() => {
        const handleReportVisibility = (event: Event) => {
            setWorkspaceReportVisible(Boolean((event as CustomEvent<{ visible?: boolean }>).detail?.visible));
        };
        window.addEventListener("riyp-report-visibility", handleReportVisibility);
        return () => window.removeEventListener("riyp-report-visibility", handleReportVisibility);
    }, []);

    useEffect(() => {
        if (pathname !== "/workspace") setWorkspaceReportVisible(false);
    }, [pathname]);

    const isActive = (href: string) => {
        // A report open on /workspace is not the saved-reports page, and the
        // visitor may not have saved it or even signed in, so neither link is current.
        if (href === "/workspace") {
            return (pathname === "/workspace" || pathname?.startsWith("/workspace/")) && !workspaceReportVisible;
        }
        return pathname === href || pathname?.startsWith(`${href}/`);
    };

    return (
        <header className={cn("app-shell-header", cadenceEnabled && styles.app)}>
            <div className="app-shell-inner">
                <Link href="/" aria-label="Recruiter in Your Pocket home" className="focus-ring group flex min-h-11 shrink-0 items-center justify-start gap-2.5 rounded-md">
                    <Wordmark compact stackOnPhones className="site-wordmark text-foreground" />
                </Link>

                {cadenceEnabled && (
                    <Link className={cn(styles.appReturn, "riyp-type-navigation")} href={user ? "/reports" : "/auth"}>
                        {user ? "My reports" : "Sign in"}
                    </Link>
                )}
                {cadenceEnabled && <div id="report-controls" className={styles.reportSlot} />}
                <nav className="flex items-center gap-1 md:gap-2" aria-label="Main navigation">
                    <div className="hidden items-center gap-1 md:flex">
                        {APP_NAV.map((item) => {
                            const active = isActive(item.href);
                            return (
                                <Link
                                    key={item.href}
                                    href={navLinkHref(item.href)}
                                    aria-current={active ? "page" : undefined}
                                    className={cn("app-nav-link hidden md:inline-flex riyp-type-navigation", active && "app-nav-link-active")}
                                >
                                    {item.label}
                                </Link>
                            );
                        })}
                    </div>

                    <div className="hidden md:block app-shell-divider" />

                    <div className="flex items-center gap-1.5">
                        {authLoading ? (
                            <span
                                className="hidden size-11 items-center justify-center rounded-[10px] border border-border bg-card md:flex"
                                role="status"
                                aria-label="Checking account status"
                            >
                                <span className="size-1.5 animate-pulse rounded-full bg-brand motion-reduce:animate-none" aria-hidden="true" />
                            </span>
                        ) : user ? (
                            <div className="hidden md:block">
                                <UserNav user={user} onSignOut={() => leave(signOut)} />
                            </div>
                        ) : (
                            <Link href="/auth" className="app-nav-link hidden md:inline-flex riyp-type-navigation">Sign in</Link>
                        )}
                        <MobileNav workspaceReportVisible={workspaceReportVisible} />
                    </div>
                </nav>
            </div>
        </header>
    );
}
