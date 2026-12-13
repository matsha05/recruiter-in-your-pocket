"use client"

import * as React from "react"
import { createPortal } from "react-dom"
import styles from "./ReportLayout.module.css"

interface ReportLayoutProps {
    children: React.ReactNode
    toc?: React.ReactNode
    /** Save and Export: they ride in the sticky section row, so they're reachable wherever the reader is. */
    actions?: React.ReactNode
    /** The sheet's header row: who the report is about, the role it reads toward, how long it took. */
    head?: React.ReactNode
    mobileReading?: boolean
    cadence?: boolean
}

/**
 * On phones the section tabs stay out of the first screen, so the Verdict and the Critical Miss come first
 * (plan item 2.5). They slide in under the header once the opening read has scrolled away.
 */
function useTabsRevealed(enabled: boolean, tabsRef: React.RefObject<HTMLElement | null>) {
    const [revealed, setRevealed] = React.useState(false)
    React.useEffect(() => {
        if (!enabled) return
        const opening = document.getElementById("section-first-impression")
        if (!opening) {
            setRevealed(true)
            return
        }
        let frame = 0
        const update = () => {
            frame = 0
            // The tabs hang from the header; they appear once the opening has passed under where they end,
            // which is also where a tab jump lands a section, so a jump never hides the tabs it came from.
            const tabs = tabsRef.current
            const line = tabs ? (Number.parseFloat(getComputedStyle(tabs).top) || 0) + tabs.getBoundingClientRect().height : 0
            setRevealed(opening.getBoundingClientRect().bottom <= line + 1)
        }
        const schedule = () => { if (!frame) frame = requestAnimationFrame(update) }
        window.addEventListener("scroll", schedule, { capture: true, passive: true })
        window.addEventListener("resize", schedule)
        update()
        return () => {
            cancelAnimationFrame(frame)
            window.removeEventListener("scroll", schedule, true)
            window.removeEventListener("resize", schedule)
        }
    }, [enabled, tabsRef])
    return revealed
}

export function ReportLayout({ children, toc, actions, head, mobileReading = false, cadence = false }: ReportLayoutProps) {
    const tabsRef = React.useRef<HTMLElement>(null)
    const revealed = useTabsRevealed(Boolean(toc && mobileReading && !cadence), tabsRef)
    const [slot, setSlot] = React.useState<HTMLElement | null>(null)

    // Keep the reader's account controls and navigation in the existing masthead.
    // A standalone report (including the server response) still has a usable row.
    React.useLayoutEffect(() => {
        if (cadence) setSlot(document.getElementById("report-controls"))
    }, [cadence])
    const inHeader = cadence && slot
    const navigation = toc && (
        <aside ref={tabsRef} aria-label="Report navigation"
            className={`${inHeader ? "" : styles.navigation} ${cadence ? styles.reportNav : ""}`}
            data-revealed={revealed || undefined}>
            {toc}
            {actions && <div className={styles.actions}>{actions}</div>}
        </aside>
    )

    return (
        <div className={`${styles.shell} ${cadence ? styles.cadence : mobileReading ? styles.mobileReading : ""}`}>
            {inHeader ? createPortal(navigation, inHeader) : navigation}
            <article className={styles.paper}>
                {head && <header className={styles.head} data-testid="report-header-row">{head}</header>}
                {children}
            </article>
        </div>
    )
}
