"use client"

import { useReportExitGuard } from "@/components/reports/report-exit-guard"
import * as React from "react"
import { useRouter, usePathname } from "next/navigation"
import {
    BookOpen,
    Clock,
    DownloadSimple,
    FileText,
    House,
    Keyboard,
    UploadSimple,
} from "@phosphor-icons/react"

import {
    CommandDialog,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
    CommandSeparator,
} from "@/components/ui/command"

/**
 * CommandPalette - Global command surface (Cmd+K)
 * Central command surface for frequent users.
 * This is the highest-leverage craft pattern."
 * 
 * Features:
 * - Opens with Cmd+K (or Ctrl+K on Windows)
 * - Opens in 0-90ms (no data fetch on open)
 * - Context-aware actions based on current route
 * - Recent commands (last 8, persisted to localStorage)
 */

// Action types that can be dispatched
export type CommandAction =
    | "upload"
    | "export-pdf"
    | "copy-link"
    | "run-analysis"
    | "keyboard-shortcuts"

interface RecentCommand {
    id: string
    label: string
    icon: string
    timestamp: number
}

// Global event for action dispatch
const ACTION_EVENT = "command-palette:action"

/**
 * Dispatch a command action that can be handled anywhere in the app
 */
function dispatchCommandAction(action: CommandAction) {
    window.dispatchEvent(new CustomEvent(ACTION_EVENT, { detail: action }))
}

/**
 * Hook to listen for command palette actions
 */
export function useCommandAction(handler: (action: CommandAction) => void) {
    React.useEffect(() => {
        const listener = (e: CustomEvent<CommandAction>) => {
            handler(e.detail)
        }
        window.addEventListener(ACTION_EVENT as any, listener)
        return () => window.removeEventListener(ACTION_EVENT as any, listener)
    }, [handler])
}

// Persist recent commands
const RECENT_KEY = "riyp:recent-commands"
const MAX_RECENT = 8

function getRecentCommands(): RecentCommand[] {
    if (typeof window === "undefined") return []
    try {
        const stored: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]")
        if (!Array.isArray(stored)) return []
        return stored.filter((entry): entry is RecentCommand =>
            entry !== null && typeof entry === "object" &&
            typeof entry.id === "string" && typeof entry.label === "string" &&
            typeof entry.icon === "string" && typeof entry.timestamp === "number"
        ).slice(0, MAX_RECENT)
    } catch {
        return []
    }
}

function addRecentCommand(command: RecentCommand) {
    const recent = getRecentCommands().filter(c => c.id !== command.id)
    recent.unshift({ ...command, timestamp: Date.now() })
    try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(recent.slice(0, MAX_RECENT)))
    } catch {
        // Recent commands are optional; storage policy must not block an action.
    }
}

export interface CommandPaletteProps {
    /** Open on mount: the launcher loaded the palette in response to Cmd+K. */
    defaultOpen?: boolean
    /** Report visibility the launcher observed before the palette loaded. */
    defaultReportVisible?: boolean
}

export function CommandPalette({ defaultOpen = false, defaultReportVisible = false }: CommandPaletteProps = {}) {
    const [open, setOpen] = React.useState(defaultOpen)
    const [recentCommands, setRecentCommands] = React.useState<RecentCommand[]>([])
    const [workspaceReportVisible, setWorkspaceReportVisible] = React.useState(defaultReportVisible)
    const router = useRouter()
    const { leave } = useReportExitGuard()
    const push = (href: string) => leave(() => router.push(href))
    const pathname = usePathname()

    // Load recent commands on mount
    React.useEffect(() => {
        setRecentCommands(getRecentCommands())
    }, [open])

    // Global keyboard listener for Cmd+K
    React.useEffect(() => {
        const down = (e: KeyboardEvent) => {
            if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault()
                setOpen((open) => !open)
            }
        }

        document.addEventListener("keydown", down)
        return () => document.removeEventListener("keydown", down)
    }, [])

    React.useEffect(() => {
        const handleReportVisibility = (event: Event) => {
            setWorkspaceReportVisible(Boolean((event as CustomEvent<{ visible?: boolean }>).detail?.visible))
        }
        window.addEventListener("riyp-report-visibility", handleReportVisibility)
        return () => window.removeEventListener("riyp-report-visibility", handleReportVisibility)
    }, [])

    // Run command, add to recents, and close
    const runCommand = React.useCallback((
        command: () => void,
        recent?: { id: string; label: string; icon: string }
    ) => {
        setOpen(false)
        if (recent) {
            addRecentCommand({ ...recent, timestamp: Date.now() })
        }
        command()
    }, [])

    // Only expose actions when the route has a mounted action listener.
    const isInWorkspace = pathname?.startsWith("/workspace")
    const availableActionIds = React.useMemo(() => {
        const ids = new Set<string>()
        if (isInWorkspace) {
            ids.add("upload")
            ids.add("keyboard-shortcuts")
            if (workspaceReportVisible) ids.add("export-pdf")
        }
        return ids
    }, [isInWorkspace, workspaceReportVisible])
    const visibleRecentCommands = React.useMemo(
        () => recentCommands
            .filter((command) => command.id.startsWith("nav:") || availableActionIds.has(command.id))
            .slice(0, 3),
        [availableActionIds, recentCommands]
    )

    return (
        <CommandDialog open={open} onOpenChange={setOpen}>
            <CommandInput placeholder="Type a command or search..." />
            <CommandList>
                <CommandEmpty>No results found.</CommandEmpty>

                {/* Recent Commands */}
                {visibleRecentCommands.length > 0 && (
                    <>
                        <CommandGroup heading="Recent">
                            {visibleRecentCommands.map((cmd) => (
                                <CommandItem
                                    key={cmd.id}
                                    onSelect={() => {
                                        // Re-run the recent command based on its ID
                                        if (cmd.id.startsWith("nav:")) {
                                            runCommand(() => push(cmd.id.replace("nav:", "")))
                                        } else {
                                            runCommand(() => dispatchCommandAction(cmd.id as CommandAction))
                                        }
                                    }}
                                >
                                    <Clock className="mr-2 size-4 text-muted-foreground" />
                                    <span>{cmd.label}</span>
                                </CommandItem>
                            ))}
                        </CommandGroup>
                        <CommandSeparator />
                    </>
                )}

                {/* Context-aware actions */}
                {isInWorkspace && (
                    <>
                        <CommandGroup heading="Actions">
                            <CommandItem
                                onSelect={() => runCommand(
                                    () => dispatchCommandAction("upload"),
                                    { id: "upload", label: "Upload a resume", icon: "Upload" }
                                )}
                            >
                                <UploadSimple className="mr-2 size-4" />
                                <span>Upload a resume</span>
                            </CommandItem>
                            {workspaceReportVisible && (
                                <>
                                    <CommandItem
                                        onSelect={() => runCommand(
                                            () => dispatchCommandAction("export-pdf"),
                                            { id: "export-pdf", label: "Export PDF", icon: "Download" }
                                        )}
                                    >
                                        <DownloadSimple className="mr-2 size-4" />
                                        <span>Export PDF</span>
                                    </CommandItem>
                                </>
                            )}
                        </CommandGroup>
                        <CommandSeparator />
                    </>
                )}

                {/* Navigation */}
                <CommandGroup heading="Navigation">
                    <CommandItem
                        onSelect={() => runCommand(
                            () => push("/"),
                            { id: "nav:/", label: "Go home", icon: "Home" }
                        )}
                    >
                        <House className="mr-2 size-4" />
                        <span>Go home</span>
                    </CommandItem>
                    <CommandItem
                        onSelect={() => runCommand(
                            () => push("/workspace"),
                            { id: "nav:/workspace", label: "Go to workspace", icon: "FileText" }
                        )}
                    >
                        <FileText className="mr-2 size-4" />
                        <span>Go to workspace</span>
                    </CommandItem>
                    <CommandItem
                        onSelect={() => runCommand(
                            () => push("/research"),
                            { id: "nav:/research", label: "Go to research", icon: "BookOpen" }
                        )}
                    >
                        <BookOpen className="mr-2 size-4" />
                        <span>Go to research</span>
                    </CommandItem>
                </CommandGroup>

                {isInWorkspace ? (
                    <>
                        <CommandSeparator />
                        <CommandGroup heading="Help">
                            <CommandItem
                                onSelect={() => runCommand(
                                    () => dispatchCommandAction("keyboard-shortcuts"),
                                    { id: "keyboard-shortcuts", label: "Keyboard shortcuts", icon: "Keyboard" }
                                )}
                            >
                                <Keyboard className="mr-2 size-4" />
                                <span>Keyboard shortcuts</span>
                            </CommandItem>
                        </CommandGroup>
                    </>
                ) : null}
            </CommandList>
        </CommandDialog>
    )
}

/**
 * Hook to programmatically open the command palette
 */
function useCommandPaletteState() {
    const [open, setOpen] = React.useState(false)

    const toggle = React.useCallback(() => {
        setOpen(o => !o)
    }, [])

    return { open, setOpen, toggle }
}
