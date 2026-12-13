import type { ComponentType } from "react";
import type { IconProps } from "@phosphor-icons/react";
// The server-safe icon build: legal pages render on the server.
import { CheckCircle, LockKey, Receipt, ShieldCheck, Trash } from "@phosphor-icons/react/dist/ssr";
import { FREE_REPORT_ENTITLEMENT } from "../billing/pricing";
import { isLaunchFlagEnabled } from "../launch/flags";
import { POSTING_READS_AFTER_FIVE, POSTING_READS_SENTENCE } from "../reports/posting-read-terms";
import { DATA_HANDLING_ROWS, LEGAL_LAST_UPDATED, PRIVACY_LAST_UPDATED, TERMS_LAST_UPDATED, TRUST_PROMISES } from "./dataHandling";

export type LegalIcon = ComponentType<IconProps>;

export type LegalInline =
  | { type: "text"; value: string }
  | { type: "link"; label: string; href: string };

export type LegalParagraph = LegalInline[];

/**
 * One trailing sentence after a Help answer that links the research behind it. `claim` is the link text (the
 * finding, not the article's title) and `research` is a hub id, resolved through ResearchLink so a renamed article
 * fails the build. The FAQ structured data carries the same sentence as plain text.
 */
export type LegalResearchNote = { before: string; claim: string; research: string; after: string };

export type LegalSection =
  | {
    type: "card";
    title: string;
    paragraphs: LegalParagraph[];
  }
  | {
    type: "bullet_list";
    title: string;
    items: string[];
  }
  | {
    type: "table";
    title: string;
    columns: string[];
    rows: typeof DATA_HANDLING_ROWS;
  }
  | {
    type: "card_grid";
    items: Array<{ icon: LegalIcon; title: string; body: string }>;
    columns?: 2 | 3 | 4;
  }
  | {
    type: "checklist";
    title: string;
    items: string[];
    icon: LegalIcon;
    variant?: "soft" | "default";
  }
  | {
    type: "callout";
    paragraphs: LegalParagraph[];
    variant?: "soft" | "default";
    align?: "left" | "center";
  }
  | {
    type: "faq";
    categories: Array<{ category: string; questions: Array<{ q: string; a: string; inline?: LegalParagraph; more?: LegalResearchNote }> }>;
  };

export type LegalPageContent = {
  /** Omit when it would only repeat the title. */
  eyebrow?: string;
  title: string;
  description?: string;
  lastUpdated?: string;
  sections: LegalSection[];
};

export type LegalPageKey = "privacy" | "terms" | "help";

// Help and its FAQ structured data use the same questions and answers.
const linkedInReviewEnabled = isLaunchFlagEnabled("linkedInReview");
const passUses = linkedInReviewEnabled
  ? "Use them to check a revision, try another resume or review your LinkedIn profile."
  : "Use them to check a revision or try another resume.";

// Derive plain text for FAQPage from the same words as the server-rendered links.
function linkedAnswer(inline: LegalParagraph) {
  return { inline, a: inline.map(part => part.type === "text" ? part.value : part.label).join("") };
}

const billingLink: LegalParagraph = isLaunchFlagEnabled("billingUnlock")
  ? [{ type: "text", value: " You can also find receipts in " }, { type: "link", label: "Billing", href: "/settings/billing" }, { type: "text", value: "." }]
  : [];

export const legalContent: Record<LegalPageKey, LegalPageContent> = {
  privacy: {
    title: "How we handle your data",
    lastUpdated: PRIVACY_LAST_UPDATED,
    sections: [
      {
        type: "card",
        title: "1. Who operates the service",
        paragraphs: [
          [
            {
              type: "text",
              value: "Recruiter in Your Pocket (RIYP, we, or us) is an independent software service operated from Colorado, United States. RIYP is the service operator and controller for personal data collected directly through this website and product. Stripe and the other providers listed below act under their own terms or as processors for the services they provide.",
            },
          ],
          [
            {
              type: "text",
              value: "This policy covers resume inputs, account information, usage data, extension capture data, saved job data, analytics metadata, support requests, and billing events processed by the web app.",
            },
          ],
        ],
      },
      {
        type: "table",
        title: "2. What we collect and why",
        columns: ["Data type", "Purpose", "Retention", "Control"],
        rows: DATA_HANDLING_ROWS,
      },
      {
        type: "card",
        title: "3. Third-party processors",
        paragraphs: [
          [
            {
              type: "text",
              value: "OpenAI generates reports and smooths the revised lines you build from your answers, Supabase handles auth and database storage, Stripe handles billing, Vercel provides hosting and basic page statistics, Sentry handles error and performance monitoring, and Mixpanel handles optional product analytics after you allow it. Vercel's page statistics use no cookies: they record the page, the referring site, approximate location, and device and browser type, identify a visit only by a hash that is discarded after 24 hours, and never include report ids or other private parts of a page address. Upstash provides shared rate limiting and short-lived idempotency storage. Inngest coordinates background account-export jobs when you request one. Resend delivers authentication email and receives public support mail; support messages and attachments are forwarded to and handled in Google (Gmail). Stripe manages card data on its systems. We never have access to it.",
            },
          ],
        ],
      },
      {
        type: "card",
        title: "4. Your controls",
        paragraphs: [
          [
            {
              type: "text",
              value: "Use Privacy choices in the footer to allow or decline optional analytics. Declining also stops Vercel's page statistics in this browser, as does a Do Not Track or Global Privacy Control signal. Declining does not affect your report or account. We remember your choice in this browser. Withdrawing permission stops future analytics and clears its local identifiers and queued events; it does not delete events already received by Mixpanel. Essential storage still supports sign-in, free-report eligibility, and your privacy choice. You can delete individual reports from Reports. In Settings, you can export your account data or permanently delete your account. Account deletion removes user-owned product data from RIYP's application database and cancels any legacy RIYP subscription we can verify. Stripe may retain payment records, and RIYP keeps narrowly scoped deletion and billing-reversal records when needed to prevent restored access, investigate fraud, meet accounting obligations, or comply with law. We don't sell personal data, and anonymous history is not silently attached to an account.",
            },
          ],
        ],
      },
      {
        type: "card",
        title: "5. Privacy requests",
        paragraphs: [
          [
            {
              type: "text",
              value: "To request access, correction, deletion, portability, restriction, or an appeal where those rights apply, email support@recruiterinyourpocket.com with the subject “Privacy request.” We may verify that you control the account email before releasing or changing personal data. We aim to acknowledge requests within 10 days and complete verified requests within 45 days unless the applicable law permits more time. We will explain any extension or denial and will not discriminate against you for making a privacy request.",
            },
          ],
        ],
      },
      {
        type: "card",
        title: "6. Contact and complaints",
        paragraphs: [
          [
            {
              type: "text",
              value: "Questions, privacy complaints, and authorized-agent requests can be sent to support@recruiterinyourpocket.com. If a privacy concern is not resolved, you may contact the regulator or attorney general available in your jurisdiction. Security disclosures follow section 9 below.",
            },
          ],
        ],
      },
      // The Security and Trust pages fold in here (Matt, Nov 2, 2026): one place for "can I trust you with this file?".
      {
        type: "table",
        title: "7. What we store and why",
        columns: ["Data type", "Purpose", "Retention", "Your control"],
        rows: DATA_HANDLING_ROWS,
      },
      {
        type: "bullet_list",
        title: "8. What we commit to",
        items: [...TRUST_PROMISES],
      },
      {
        type: "card",
        title: "9. Responsible disclosure",
        paragraphs: [
          [
            { type: "text", value: "If you find a security issue, email " },
            { type: "link", label: "support@recruiterinyourpocket.com", href: "mailto:support@recruiterinyourpocket.com" },
            { type: "text", value: " with steps to reproduce it. The same instructions are published at " },
            { type: "link", label: "/.well-known/security.txt", href: "/.well-known/security.txt" },
            { type: "text", value: "." },
          ],
        ],
      },
    ],
  },
  terms: {
    title: "Terms for using Recruiter in Your Pocket",
    lastUpdated: TERMS_LAST_UPDATED,
    sections: [
      {
        type: "card",
        title: "1. Acceptance and service scope",
        paragraphs: [
          [
            {
              type: "text",
              value: "Recruiter in Your Pocket (RIYP, we, or us) is an independent software service operated from Colorado, United States. By using RIYP, you agree to these terms. The service provides resume reports and educational guidance, but it does not provide legal, tax, financial, or employment advice. Company names that appear on RIYP, in examples, research, or reports, do not mean those companies sponsor, endorse, or are affiliated with RIYP.",
            },
          ],
        ],
      },
      {
        type: "bullet_list",
        title: "2. User responsibilities",
        items: [
          "You're responsible for the content you submit.",
          "Don't upload illegal, harmful, or rights-infringing content.",
          "Don't try to bypass security or abuse system limits.",
          "Review the output for accuracy and context before using it.",
        ],
      },
      {
        type: "card",
        title: "3. Privacy and data",
        paragraphs: [
          [
            { type: "text", value: "Our " },
            { type: "link", label: "Privacy Policy", href: "/privacy" },
            { type: "text", value: " and " },
            { type: "link", label: "Help page", href: "/help" },
            { type: "text", value: " explain how we handle your data. If you're signed in, your report history is saved until you delete it." },
          ],
        ],
      },
      {
        type: "card",
        title: "4. Payment and refunds",
        paragraphs: [
          [
            { type: "text", value: `${FREE_REPORT_ENTITLEMENT.promise} ${FREE_REPORT_ENTITLEMENT.anonymousBoundary} A $29 Job Search Pass adds five paid reports and expires 90 days after purchase. Stripe handles checkout, card data, billing receipts, and refunds on our behalf. If you already paid but your access looks locked, try ` },
            { type: "link", label: "Restore access", href: "/purchase/restore" },
            { type: "text", value: " before contacting Support." },
          ],
          [
            { type: "text", value: "You may request a full refund within 14 calendar days of purchase if none of the paid reports has been used. A refund revokes the remaining pass immediately. Duplicate charges, processing errors, and legally required refunds are reviewed regardless of usage. If a paid report was used, we may still issue a full or partial refund when the service failed materially, but completed AI reports are otherwise non-refundable. This policy does not limit rights that cannot be waived under applicable law. Send the request from the checkout email through " },
            { type: "link", label: "Help", href: "/help" },
            { type: "text", value: " with the purchase date and receipt identifier." },
          ],
        ],
      },
      {
        type: "card",
        title: "5. Limits and liability",
        paragraphs: [
          [
            {
              type: "text",
              value: "The service is provided as-is. Reports and scores do not predict or guarantee interviews, offers, or hiring outcomes. To the extent permitted by law, liability is limited for indirect or consequential damages.",
            },
          ],
        ],
      },
      {
        type: "card",
        title: "6. Governing law",
        paragraphs: [
          [
            {
              type: "text",
              value: "These terms are governed by the laws of the State of Colorado.",
            },
          ],
        ],
      },
      {
        type: "card",
        title: "7. Accounts, access, and suspension",
        paragraphs: [
          [
            { type: "text", value: "You are responsible for access to your email account and for activity under your account. We may limit or suspend access when needed to investigate abuse, protect the service, comply with law, or prevent harm. Contact " },
            { type: "link", label: "Help", href: "/help" },
            { type: "text", value: " if you believe a restriction was applied in error." },
          ],
        ],
      },
      {
        type: "card",
        title: "8. Ownership and feedback",
        paragraphs: [
          [
            { type: "text", value: "You keep ownership of the resume and job materials you submit. Recruiter in Your Pocket retains ownership of the service, software, brand, templates, and original product content. You may use your report for your own career search. If you send product feedback, you allow us to use it to improve the service without including your confidential resume content in public materials." },
          ],
        ],
      },
      {
        type: "card",
        title: "9. Changes and contact",
        paragraphs: [
          [
            { type: "text", value: "We may update the service or these terms as the product changes. Material revisions will be reflected by the updated date on this page and will apply prospectively unless the law requires otherwise. Questions, billing disputes, privacy requests, and legal notices can be sent through " },
            { type: "link", label: "Help", href: "/help" },
            { type: "text", value: "." },
          ],
        ],
      },
    ],
  },
  help: {
    title: "Help",
    sections: [
      {
        type: "faq",
        categories: [
          {
            category: "Product",
            questions: [
              {
                q: "What does the report cover?",
                a: "What a recruiter is likely to take from your resume, what comes through clearly, and where they’d need more detail. Every card quotes the line it is about, says what a recruiter can’t tell from it, and gives an example with blanks only you can fill. Add a job posting, and the report reads your resume against that role too: what the posting asks for, the line on your resume that answers each requirement, and what isn't there.",
              },
              ...(linkedInReviewEnabled ? [{
                q: "Can it review my LinkedIn profile?",
                a: "Yes. Save your profile as a PDF on LinkedIn. On the new report screen, choose LinkedIn and upload that PDF. The review uses one report and covers the text in the file, including your headline and work experience. We never sign in to your LinkedIn account.",
              }] : []),
              {
                q: "How is this different from ATS keyword tools?",
                a: "Keyword tools count matches. The report reads for what you did and what changed because of it. It quotes the line behind every note and asks for the facts that are missing, instead of handing you a keyword score.",
                more: {
                  before: "The systems employers use don’t score keywords either: ",
                  claim: "the software pulls your text into fields, and automatic rejection runs on application questions, not on a match score",
                  research: "ats-myths",
                  after: ".",
                },
              },
              {
                q: "Does a person read my resume?",
                a: "No. A recruiter with 15 years in hiring wrote the review criteria, and AI applies them to your resume. Nobody reads individual reports, so check every suggested edit against what you actually did.",
                more: {
                  before: "That check matters: in one experiment, ",
                  claim: "an algorithm’s recommendation swayed recruiters even when they said they trusted it less than a person",
                  research: "human-vs-algorithm",
                  after: ".",
                },
              },
              {
                q: "What file formats are supported?",
                a: "PDF and Word documents (.docx), up to 4 MB. If we can’t read the file, paste the resume text instead. Formatting doesn’t matter; we only need the words.",
              },
            ],
          },
          {
            category: "Privacy and security",
            questions: [
              {
                q: "What happens to uploaded resume data?",
                a: "We don't store the raw resume or job description from an anonymous run. A completed anonymous report output can be recovered in the same browser for up to 24 hours, then expires automatically. Sign in to save it to history; saved reports and your account can be deleted at any time. A saved report doesn't keep the resume. With a pass, you can choose to keep a resume on file so a later posting read doesn't ask for it again; it stays until you remove it.",
              },
              {
                q: "Is my data used to train public models?",
                a: "No. We do not opt your data into model training, and OpenAI API data is not used to train OpenAI models by default. OpenAI may retain abuse-monitoring logs containing customer content for up to 30 days.",
              },
              {
                q: "How do I delete my data?",
                a: "Delete individual reports from My reports. A resume you kept on file is removed from the new-report screen, where it is filled in. In Settings, you can export your account data or delete your account entirely.",
              },
            ],
          },
          {
            category: "Pricing and billing",
            questions: [
              {
                q: "Is the first report really free?",
                a: `Yes, and nothing in it is held back. ${FREE_REPORT_ENTITLEMENT.promise} ${FREE_REPORT_ENTITLEMENT.anonymousBoundary}`,
              },
              {
                q: "What is the Job Search Pass?",
                a: `One $29 payment for five more complete reports. ${passUses} ${POSTING_READS_SENTENCE} The pass expires 90 days after purchase and never renews automatically. You can download a PDF of any saved report when you sign in, even without a pass.`,
              },
              {
                q: "What happens after I use all five reports?",
                a: `You can keep opening your saved reports and downloading their PDFs; that comes with signing in, not with the pass. ${POSTING_READS_AFTER_FIVE} Another report requires a new pass or available free access.`,
              },
              {
                q: "How do I restore access and get receipts?",
                ...linkedAnswer([
                  { type: "text", value: "Open " },
                  { type: "link", label: "Restore access", href: "/purchase/restore" },
                  { type: "text", value: " and sign in with the email you used at checkout to restore your pass or view receipts." },
                  ...billingLink,
                  { type: "text", value: " If you still need help, contact support with your checkout email and purchase date." },
                ]),
              },
              {
                q: "Can I get a refund?",
                a: "You can request a full refund within 14 calendar days of purchase if you have not used any paid reports. We also review duplicate charges, processing errors, and cases where the service failed. Contact support from your checkout email with the purchase date and receipt ID. See Terms of Service for the full refund policy.",
              },
            ],
          },
        ],
      },
      {
        type: "card",
        title: "Contact support",
        paragraphs: [
          [
            { type: "text", value: "Email " },
            { type: "link", label: "support@recruiterinyourpocket.com", href: "mailto:support@recruiterinyourpocket.com?subject=Recruiter%20in%20Your%20Pocket%20support" },
            { type: "text", value: " with what you were trying to do and what happened. A screenshot helps; remove personal details first, and don't send your resume unless we ask for it." },
          ],
          [
            { type: "text", value: "For sign-in, a purchase or a refund, include the email you used at checkout and the purchase date. We will never ask for your password or your full card number." },
          ],
        ],
      },
    ],
  },
};
