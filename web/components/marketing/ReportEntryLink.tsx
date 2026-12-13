"use client";

import type { ComponentProps } from "react";
import Link from "next/link";
import { useAuth } from "@/components/providers/AuthProvider";
import { reportEntry, reportOffer } from "@/lib/marketing/report-entry";

type Props = Omit<ComponentProps<typeof Link>, "href"> & { href?: string };

// Only the link needs account state. Keep a topic's explicit destination (e.g. LinkedIn mode).
export function ReportEntryLink({ href = "/workspace", children, ...props }: Props) {
    const { user, isLoading, identityUnavailable } = useAuth();
    const checking = isLoading || identityUnavailable;
    const entry = href === "/workspace" ? reportOffer(user, checking) : reportEntry(user, checking);
    return (
        <Link {...props} href={href === "/workspace" ? entry.href : href}>
            {entry.label} {children}
        </Link>
    );
}
