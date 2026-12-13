/**
 * Jordan A. Miller is fictional. The lines below are from Jordan's resume
 * (tests/fixtures/sample/jordan-miller-resume.txt) and the sample report generated from it.
 * The possible edit is illustrative. Jordan supplies the missing fact in the sample's own template.
 */

// A separate bullet in the original resume supplies context for the question about quarterly reviews.
export const JORDAN_REVIEWS_LINE = "Ran quarterly business reviews with customer leadership teams";

export const JORDAN_ROLE_FIT = {
    posting: "Senior Customer Success Manager, Fabrikam",
    groups: [
        { label: "Relevant experience", text: "32 B2B SaaS accounts with $2.4M in annual recurring revenue" },
        { label: "Needs more detail", text: "How renewal risks were assessed and addressed" },
        { label: "Not shown in the resume", text: "Expansion or upsell revenue", missing: true },
    ],
} as const;

/**
 * The homepage's worked example and the hero's reviewer note. The verdict, the line, the note and the question
 * are quoted word for word from Jordan's generated sample report (public/sample-report.json, the worklist
 * prompt resume_v3 2a237565, November 17, 2026): the verdict is the report's opinion in two or three sentences, the line is a card's quoted
 * line, the note is that card's "what a recruiter can't tell", and the question is the card's question.
 * Regenerate the sample and update these together when the prompt changes.
 */
export const JORDAN_EXAMPLE = {
    verdict: "Your B2B SaaS customer success work gives me a clear reason to keep reading. The portfolio and renewal work back up the Customer Success Manager title, and I’d move this forward with a question: what changed after you introduced the renewal-risk reviews?",
    line: "Introduced monthly renewal-risk reviews across the portfolio",
    note: "The monthly reviews are a useful detail. What they uncovered, and whether anything changed after them, isn't on the resume.",
    asks: [
        { question: "What risks did the reviews identify?" },
    ],
} as const;

const answer = "accounts with declining usage";
export const JORDAN_RECHECK = {
    before: JORDAN_EXAMPLE.line,
    answer,
    after: JORDAN_EXAMPLE.line + " to identify " + answer,
    note: "Now we can see what caught Jordan’s eye. What happened with one of those accounts?",
} as const;
