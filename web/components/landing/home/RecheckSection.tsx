import { FictionalTag } from "@/components/marketing/FictionalTag";
import { Clipping } from "@/components/materials/Clipping";
import rhythm from "@/components/materials/Rhythm.module.css";
import { JORDAN_EXAMPLE, JORDAN_RECHECK } from "@/lib/marketing/jordan-example";
import styles from "./RecheckSection.module.css";

export function RecheckSection() {
    const { before, answer, after, note } = JORDAN_RECHECK;
    return (
        <section className={rhythm.section} aria-labelledby="progress-title" data-testid="landing-progress-beat">
            <h2 id="progress-title" className={rhythm.title}>One answer changes the line.</h2>
            <div className={styles.recheck}>
                <Clipping wrap caption="Jordan’s original line" line={before} note={JORDAN_EXAMPLE.asks[0].question} />
                <Clipping caption="One possible edit" line={after} highlightSuffix={answer} note={note} />
                <FictionalTag />
            </div>
        </section>
    );
}
