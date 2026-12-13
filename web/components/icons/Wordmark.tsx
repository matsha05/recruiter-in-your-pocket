import { cadenceEnabled } from "@/lib/launch/flags";
import outlines from "./cadence-outlines.json";
import { WORDMARK } from "./wordmark-paths";
import styles from "./Wordmark.module.css";

interface WordmarkProps {
    className?: string;
    /** The signed-in app header: the one-line name a step smaller. */
    compact?: boolean;
    /** Headers stack the name on two lines below 640px; the footer and menus keep one line. */
    stackOnPhones?: boolean;
}

/** Outlined lettering has fixed spacing. Keep the full name on one line at every size. */
export function CadenceWordmark({ className = "" }: { className?: string }) {
    return (
        <svg className={`${styles.cadence} ${className}`} viewBox={outlines.viewBox} fill="currentColor" role="img" aria-label="Recruiter in Your Pocket" data-wordmark="">
            <g transform={outlines.transform}>
                {outlines.letters.map(({ transform, d }) => <path key={transform} transform={transform} d={d} />)}
            </g>
        </svg>
    );
}

/** The visible note label carries the meaning. This pin is never the company mark. */
export function CadencePin({ className = "" }: { className?: string }) {
    return (
        <svg className={`${styles.pin} ${className}`} viewBox="0 0 40 40" aria-hidden="true" focusable="false">
            <circle cx="20" cy="20" r="20" fill="var(--riyp-citron)" />
            <path {...outlines.pin} fill="currentColor" />
        </svg>
    );
}

// The original two-color lockup remains available while Cadence is off.
function Lockup({ shape, className }: { shape: keyof typeof WORDMARK; className: string }) {
    const { viewBox, lines } = WORDMARK[shape];
    const [, , width, height] = viewBox.split(" ").map(Number);
    return (
        <svg className={className} viewBox={viewBox} width={width} height={height} role="img" aria-label="Recruiter in Your Pocket">
            {lines.map((line, index) => (
                <g key={index} transform={`translate(${line.x} ${line.y})`}>
                    {line.paths.map((path, pathIndex) => (
                        <path key={pathIndex} d={path.d} fill="currentColor" className={path.voice === "pen" ? styles.pen : undefined} />
                    ))}
                </g>
            ))}
        </svg>
    );
}

export function Wordmark({ className = "", compact = false, stackOnPhones = false }: WordmarkProps) {
    if (cadenceEnabled) {
        return (
            <span className={`${styles.wordmark} ${className}`}>
                <CadenceWordmark />
            </span>
        );
    }

    return (
        <span
            className={`${styles.wordmark} ${compact ? styles.compact : ""} ${stackOnPhones ? styles.stackOnPhones : ""} ${className}`}
            data-wordmark=""
        >
            <Lockup shape="line" className={styles.line} />
            {stackOnPhones ? <Lockup shape="stacked" className={styles.stacked} /> : null}
        </span>
    );
}
