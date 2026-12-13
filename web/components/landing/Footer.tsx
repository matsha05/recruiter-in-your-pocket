import Link from "next/link";
import { Wordmark } from "@/components/icons/Wordmark";
import { cadenceEnabled, isLaunchFlagEnabled } from "@/lib/launch/flags";
import { FOOTER_LINKS } from "@/lib/navigation";
import styles from "./Footer.module.css";
import { PrivacyPreferencesButton } from "@/components/privacy/PrivacyPreferencesButton";

/**
 * The footer (cut down Nov 10, 2026: Matt, "its SO MUCH TEXT"): the wordmark and one row of the links the header
 * doesn't carry, then one quiet line for the copyright, support, privacy choices and restoring a purchase. It sits on
 * the site's one column, on the deep pen: every page ends on the same ground (Matt chose the green close, Nov 11, 2026).
 */
export default function Footer() {
    const links = cadenceEnabled ? [
        { label: "Sample report", href: "/sample-report" },
        { label: "Pricing", href: "/pricing" },
        { label: "Research", href: "/research" },
        { label: "After the offer", href: "/resources" },
        ...FOOTER_LINKS,
    ] : FOOTER_LINKS;
    const linkClass = `focus-ring ${styles.link} riyp-type-navigation`;
    return (
        <footer className={`${cadenceEnabled ? styles.cadence : "riyp-inverted"} ${styles.footer}`} data-ink={cadenceEnabled ? "" : undefined}>
            <div className={styles.inner}>
                <Link href="/" aria-label="Recruiter in Your Pocket home" className={`focus-ring ${styles.brand}`}>
                    <Wordmark />
                    {cadenceEnabled && <span aria-hidden="true" data-cadence-type="signature">See what they see.</span>}
                </Link>
                <nav aria-label="Footer">
                    <ul className={styles.links}>
                        {links.map((link) => (
                            <li key={link.href}><Link href={link.href} className={linkClass}>{link.label}</Link></li>
                        ))}
                    </ul>
                </nav>
            </div>
            <div className={styles.legal}>
                <p className="riyp-type-caption">© 2026 Recruiter in Your Pocket</p>
                <ul className={styles.small}>
                    <li><a href="mailto:support@recruiterinyourpocket.com" className={linkClass}>support@recruiterinyourpocket.com</a></li>
                    <li><PrivacyPreferencesButton className={linkClass} /></li>
                    <li><Link href="/purchase/restore" className={linkClass}>{isLaunchFlagEnabled("billingUnlock") ? "Restore a purchase" : "Purchase help"}</Link></li>
                </ul>
            </div>
        </footer>
    );
}
