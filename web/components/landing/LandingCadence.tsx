import Link from "next/link";
import { ArrowUpRight, Plus } from "@phosphor-icons/react/dist/ssr";
import { PRICING_PLANS } from "@/lib/billing/pricing";
import { POSTING_READS_PER_DAY } from "@/lib/reports/posting-read-terms";
import { isLaunchFlagEnabled } from "@/lib/launch/flags";
import { MobileReportCTA } from "./mineral/MobileReportCTA";
import { ResumeOpening } from "./ResumeOpening";
import { SamplePreview } from "./SamplePreview";
import { RecruiterNote } from "./RecruiterNote";
import { ReportOffer } from "./ReportOffer";
import Footer from "./Footer";
import styles from "./LandingCadence.module.css";

const pass = PRICING_PLANS["30d"];
const questions = [
    {
        title: "What does the score tell me?",
        text: "It tells you how clearly your experience comes through in your resume. It can’t predict a callback. Start with the note beside a line you want to change.",
        href: "/methodology#band-title", label: "See the score bands",
    },
    {
        title: "What happens to my resume?",
        text: "OpenAI processes the text for your report. When you’re signed out, we don’t keep the original resume. You can recover the report in the same browser for up to 24 hours.",
        more: "A report saved to your account includes excerpts from your resume. You can delete it in My reports. OpenAI may keep safety logs containing your text for up to 30 days.",
        href: "/privacy", label: "Read the privacy policy",
    },
    {
        title: "When do I use another report?",
        text: isLaunchFlagEnabled("linkedInReview")
            ? "A new review of an edited resume, a different resume or a LinkedIn profile uses another report. Opening a saved report doesn’t."
            : "A new review of an edited resume or a different resume uses another report. Opening a saved report doesn’t.",
        more: `When you’re signed in with an active pass, you can check the resume from a saved report against up to ${POSTING_READS_PER_DAY} job postings a day. Those checks don’t use another report.`,
        href: "/help", label: "How reports work",
    },
];

export function LandingCadence() {
    return (
        <div className={styles.page} data-visual-anchor="landing-home">
            <section className={styles.opening} data-ink="" aria-labelledby="hero-title">
                <div className={styles.intro}>
                    <h1 id="hero-title" className="riyp-type-title">Your resume through a recruiter’s eyes.</h1>
                    <p className={styles.byline} data-cadence-type="byline">A recruiter wrote the criteria. <span>AI reviews each line.</span></p>
                    <ResumeOpening />
                </div>
            </section>
            <div id="landing-privacy" />
            <SamplePreview />
            <RecruiterNote />
            <section id="pricing" aria-labelledby="price-title" className={`${styles.area} ${styles.rail} ${styles.prices}`}>
                <ReportOffer />
                <div className={styles.plan}>
                    <div className={styles.rate}>
                        <h3 data-cadence-type="subhead">Five more reports</h3>
                        <span data-cadence-type="price">{pass.price}</span>
                    </div>
                    <p className="riyp-type-body">A fresh review after you’ve made edits uses another report. The {pass.label} gives you five more to use in 90 days. It won’t renew.</p>
                    {!isLaunchFlagEnabled("billingUnlock") && <p className="riyp-type-body">New passes are paused for now.</p>}
                    <Link className={`${styles.link} riyp-type-action`} href="/pricing">
                        Pricing and eligibility <ArrowUpRight aria-hidden="true" />
                    </Link>
                    {questions.map(question => (
                        <details key={question.title}>
                            <summary data-cadence-type="summary">{question.title}<Plus aria-hidden="true" /></summary>
                            <p className="riyp-type-explanation">{question.text}</p>
                            {question.more && <p className="riyp-type-explanation">{question.more}</p>}
                            <Link href={question.href} className={`${styles.link} riyp-type-action`}>
                                {question.label} <ArrowUpRight aria-hidden="true" />
                            </Link>
                        </details>
                    ))}
                </div>
            </section>
            <Footer />
            <MobileReportCTA />
        </div>
    );
}
