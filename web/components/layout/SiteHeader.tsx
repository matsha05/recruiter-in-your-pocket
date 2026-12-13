"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef } from "react";
import { useAuth, type AuthUser } from "@/components/providers/AuthProvider";
import { Wordmark } from "@/components/icons/Wordmark";
import { cn } from "@/lib/utils";
import { reportEntry, reportOffer } from "@/lib/marketing/report-entry";
import { NEW_REPORT_HREF } from "@/lib/navigation";
import mast from "./CadenceHeader.module.css";
import { cadenceEnabled, isLaunchFlagEnabled } from "@/lib/launch/flags";
import { ArrowRight, ArrowUpRight } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { SheetClose } from "@/components/ui/sheet";
import { NavDrawer, NavDrawerDivider, NavDrawerLink } from "./NavDrawer";

// The account menu (a Radix dropdown with its positioning engine and an animated
// icon) shows only for a signed-in visitor once the account check resolves, so it
// loads then instead of with every public page. The placeholder holds its place.
const UserNav = dynamic(() => import("@/components/shared/UserNav").then((module) => module.UserNav), {
    ssr: false,
    loading: () => <span className="block size-11 shrink-0" aria-hidden="true" />,
});

interface SiteHeaderProps {
    /** Show "Research" nav link (hide on research hub itself) */
    showResearchLink?: boolean;
    /** Show the "After the offer" nav link (hidden on its own hub) */
    showResourcesLink?: boolean;
}

export function SiteHeader({ showResearchLink = true, showResourcesLink = true }: SiteHeaderProps) {
    const pathname = usePathname();
    const { user, signOut, isLoading: authLoading, identityUnavailable } = useAuth();

    const isMarketingActive = (href: string) => pathname === href || pathname?.startsWith(`${href}/`);
    const isWorkspaceActive = pathname === "/workspace" || pathname?.startsWith("/workspace/");
    const isReportsActive = pathname === "/reports" || pathname?.startsWith("/reports/");

    if (cadenceEnabled) {
        const home = pathname === "/";
        const entry = reportOffer(user, authLoading || identityUnavailable);
        const openingHistory = entry.href === "/reports";
        return (
            <header className={home ? mast.opening : `site-header ${mast.site}`} data-ink={home ? "" : undefined}>
                <div className={mast.rail}>
                    <Link href="/" aria-label="Recruiter in Your Pocket home" className={mast.brand}>
                        <Wordmark />
                    </Link>
                    <div id="report-controls" className={mast.reportSlot} />
                    <nav className={mast.navigation} aria-label="Main navigation">
                        <div className={`${mast.wide} riyp-type-navigation`}>
                            {showResearchLink && <Link href="/research" aria-current={isMarketingActive("/research") ? "page" : undefined}>Research</Link>}
                            <Link href="/#how-it-works">How it works</Link>
                            <Link href="/pricing" aria-current={isMarketingActive("/pricing") ? "page" : undefined}>Pricing</Link>
                            {!home && !isMarketingActive("/sample-report") && <Link href="/sample-report">Sample report</Link>}
                            {isLaunchFlagEnabled("extensionSync") && <Link href="/extension">Extension</Link>}
                            {user ? (
                                <>
                                    {openingHistory
                                        ? <Link href={NEW_REPORT_HREF}>New report</Link>
                                        : <Link href="/reports">My reports</Link>}
                                    <UserNav user={user} onSignOut={signOut} />
                                </>
                            ) : <Link href="/auth">Sign in</Link>}
                        </div>
                        <Button asChild variant="secondary" size="sm" className={mast.start}>
                            <Link href={entry.href} data-testid={home ? "landing-primary-cta" : undefined}
                                data-analytics-cta={home ? "hero_report" : user && !openingHistory ? "header_new_report" : "header_report"}>
                                <span className={mast.fullLabel}>{entry.label}</span>
                                <span className={mast.shortLabel}>{entry.compact}</span>
                                <ArrowUpRight aria-hidden="true" />
                            </Link>
                        </Button>
                        <SiteMobileMenu pathname={pathname} user={user} onSignOut={signOut} authLoading={authLoading} identityUnavailable={identityUnavailable}
                            showResearchLink={showResearchLink} showResourcesLink={showResourcesLink} />
                    </nav>
                </div>
            </header>
        );
    }

    return (
        <header className="site-header">
            <div className="app-shell-inner">
                <Link href="/" aria-label="Recruiter in Your Pocket home" className="focus-ring group flex min-h-11 shrink-0 items-center justify-start gap-3 rounded-md">
                    <Wordmark stackOnPhones className="site-wordmark text-foreground" />
                </Link>

                <nav className="flex shrink-0 items-center gap-2 md:gap-4 xl:gap-6" aria-label="Main navigation">
                    <div className="hidden items-center gap-3 xl:flex">
                        <SiteNavLink href="/#how-it-works">How it works</SiteNavLink>
                        <SiteNavLink href="/sample-report" active={isMarketingActive("/sample-report")}>Sample report</SiteNavLink>
                        <SiteNavLink href="/pricing" active={isMarketingActive("/pricing")}>Pricing</SiteNavLink>
                        {isLaunchFlagEnabled("extensionSync") && (
                            <SiteNavLink href="/extension" active={isMarketingActive("/extension")}>Extension</SiteNavLink>
                        )}
                        {showResearchLink && <SiteNavLink href="/research" active={isMarketingActive("/research")}>Research</SiteNavLink>}
                        {showResourcesLink && <SiteNavLink href="/resources" active={isMarketingActive("/resources")}>After the offer</SiteNavLink>}
                    </div>

                    {authLoading ? (
                        <div
                            className="hidden size-12 shrink-0 items-center justify-center rounded-[10px] border border-border bg-card md:flex"
                            role="status"
                            aria-label="Checking account status"
                        >
                            <span className="size-1.5 animate-pulse rounded-full bg-brand motion-reduce:animate-none" aria-hidden="true" />
                        </div>
                    ) : user ? (
                        <div className="flex items-center gap-4">
                            <div className="hidden items-center gap-4 xl:flex">
                                <SiteNavLink href="/reports" active={isReportsActive}>My reports</SiteNavLink>
                                <UserNav user={user} onSignOut={signOut} />
                            </div>
                            <Button asChild className="hidden md:inline-flex">
                                <Link
                                    href="/workspace"
                                    aria-current={isWorkspaceActive ? "page" : undefined}
                                    data-analytics-cta="header_new_report"
                                >
                                    New report
                                </Link>
                            </Button>
                        </div>
                    ) : (
                        <div className="flex items-center gap-4">
                            <Link
                                href="/auth"
                                aria-current={isMarketingActive("/auth") ? "page" : undefined}
                                className={cn(
                                    "focus-ring hidden min-h-12 items-center whitespace-nowrap rounded-md px-2 text-sm font-medium transition-colors md:inline-flex",
                                    "text-muted-foreground hover:text-foreground"
                                )}
                            >
                                Sign in
                            </Link>
                            <Button asChild className="hidden md:inline-flex">
                                <Link href="/workspace" data-analytics-cta="header_report">
                                    {identityUnavailable ? "Open workspace" : "Get your free report"}
                                </Link>
                            </Button>
                        </div>
                    )}
                    <SiteMobileMenu
                        pathname={pathname}
                        user={user}
                        onSignOut={signOut}
                        authLoading={authLoading} identityUnavailable={identityUnavailable}
                        showResearchLink={showResearchLink}
                        showResourcesLink={showResourcesLink}
                    />
                </nav>
            </div>
        </header>
    );
}

function SiteMobileMenu({
    pathname,
    user,
    onSignOut,
    authLoading,
    identityUnavailable,
    showResearchLink,
    showResourcesLink,
}: {
    pathname: string | null;
    user: AuthUser | null;
    onSignOut: () => Promise<void> | void;
    authLoading: boolean;
    identityUnavailable: boolean;
    showResearchLink: boolean;
    showResourcesLink: boolean;
}) {
    const navigationTarget = useRef<URL | null>(null);
    const menuClosed = useRef(false);
    const focusFrame = useRef<number | null>(null);

    const focusDestination = useCallback(() => {
        const target = navigationTarget.current;
        // Cross-page navigation may finish after the sheet's closing animation.
        if (!menuClosed.current || !target || pathname !== target.pathname) return;
        const destination = target.hash
            ? document.getElementById(decodeURIComponent(target.hash.slice(1)))
            : document.getElementById("main-content");
        if (!destination) return;
        navigationTarget.current = null;
        if (!destination.hasAttribute("tabindex")) destination.setAttribute("tabindex", "-1");
        destination.focus({ preventScroll: true });
        destination.scrollIntoView({ block: "start" });
    }, [pathname]);

    useEffect(() => {
        if (menuClosed.current && navigationTarget.current) {
            focusFrame.current = requestAnimationFrame(focusDestination);
        }
        return () => {
            if (focusFrame.current !== null) cancelAnimationFrame(focusFrame.current);
        };
    }, [focusDestination]);

    return (
        <NavDrawer
            triggerClassName={cadenceEnabled ? mast.menu : "xl:hidden"}
            description="Navigate to the main areas of Recruiter in Your Pocket."
            onOpenChange={open => {
                if (open) {
                    navigationTarget.current = null;
                    menuClosed.current = false;
                }
            }}
            onCloseAutoFocus={event => {
                if (!navigationTarget.current) return;
                // Escape and dismissal restore the trigger normally; navigation
                // should keep focus at its destination instead of jumping back.
                event.preventDefault();
                menuClosed.current = true;
                focusFrame.current = requestAnimationFrame(focusDestination);
            }}
            onNavClickCapture={event => {
                if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                const link = (event.target as Element).closest<HTMLAnchorElement>("a[href]");
                if (!link || link.target === "_blank" || link.hasAttribute("download")) return;
                const target = new URL(link.href, window.location.href);
                if (target.origin === window.location.origin) navigationTarget.current = target;
            }}
        >
            <NavDrawerLink href="/#how-it-works">How it works</NavDrawerLink>
            {cadenceEnabled && pathname !== "/" && <NavDrawerLink href="/sample-report" active={isPathActive(pathname, "/sample-report")}>Sample report</NavDrawerLink>}
            {pathname === "/" && <>
                <NavDrawerLink href="/sample-report">Sample report</NavDrawerLink>
                <NavDrawerLink href="/#about">About</NavDrawerLink>
            </>}
            <NavDrawerLink href="/pricing" active={isPathActive(pathname, "/pricing")}>Pricing</NavDrawerLink>
            {isLaunchFlagEnabled("extensionSync") && <NavDrawerLink href="/extension" active={isPathActive(pathname, "/extension")}>Extension</NavDrawerLink>}
            {showResearchLink && <NavDrawerLink href="/research" active={isPathActive(pathname, "/research")}>Research</NavDrawerLink>}
            {showResourcesLink && <NavDrawerLink href="/resources" active={isPathActive(pathname, "/resources")}>After the offer</NavDrawerLink>}
            <NavDrawerDivider />
            {authLoading ? (
                <p className="min-h-12 px-3 py-3 text-base text-muted-foreground" role="status" aria-live="polite">
                    Checking account…
                </p>
            ) : user ? (
                <>
                    <NavDrawerLink href={cadenceEnabled ? reportEntry(user, false).href : "/workspace"} active={isPathActive(pathname, "/workspace")}>New report</NavDrawerLink>
                    <NavDrawerLink href="/reports" active={isPathActive(pathname, "/reports")}>My reports</NavDrawerLink>
                    <NavDrawerLink href="/settings/account" active={isPathActive(pathname, "/settings")}>Settings</NavDrawerLink>
                    <SheetClose asChild>
                        <button
                            type="button"
                            onClick={() => onSignOut()}
                            className="focus-ring min-h-12 rounded-[10px] px-3 py-3 text-left text-base font-medium text-muted-foreground riyp-surface-link hover:text-foreground"
                        >
                            Sign out
                        </button>
                    </SheetClose>
                </>
            ) : (
                <>
                    <NavDrawerLink href="/auth" active={isPathActive(pathname, "/auth")}>Sign in</NavDrawerLink>
                    <SheetClose asChild>
                        <Button asChild className="mt-4">
                            <Link href="/workspace" data-analytics-cta="mobile_menu_report">
                                {identityUnavailable ? "Open workspace" : "Get your free report"}
                            </Link>
                        </Button>
                    </SheetClose>
                </>
            )}
        </NavDrawer>
    );
}

function isPathActive(pathname: string | null, href: string) {
    return pathname === href || pathname?.startsWith(`${href}/`) || false;
}

function SiteNavLink({
    href,
    children,
    className,
    active = false,
}: {
    href: string;
    children: React.ReactNode;
    className?: string;
    active?: boolean;
}) {
    return (
        <Link
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
                "site-nav-link",
                active && "site-nav-link-active",
                className
            )}
        >
            {children}
        </Link>
    );
}
