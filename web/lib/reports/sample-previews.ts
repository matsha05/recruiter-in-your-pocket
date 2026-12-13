import { JORDAN_EXAMPLE } from "../marketing/jordan-example";
import { SAMPLE_REPORTS } from "./sample-reports";
import { worklistBandFor } from "./score-band";

// Short, illustrative notes for browsing. Scores and excerpts are checked
// against the published reports and resumes. Full reports stay unedited.
const previews = {
  "jordan-miller": {
    tab: "Mid-career",
    name: "Jordan Miller",
    context: "Customer success",
    score: 75,
    verdict: "I’d keep reading.",
    reason: "Keep “introduced.” It’s the difference between going to a monthly review and being the person who started it.",
    line: JORDAN_EXAMPLE.line,
    cue: "Introduced",
    question: JORDAN_EXAMPLE.asks[0].question,
    why: "Picture one account coming up for renewal. What made you think twice? That detail shows me how you spotted a customer at risk.",
  },
  "daniel-okafor": {
    tab: "New grad",
    name: "Daniel Okafor",
    context: "Software engineering",
    score: 64,
    verdict: "I’d hesitate here.",
    reason: "You named the shopping cart you built for CampusBites. That’s the kind of detail I’m missing from your internship.",
    line: "Responsible for developing features for an internal inventory management web application using React and Spring Boot",
    cue: "developing features",
    question: "If we opened the inventory app together, what would you show me first?",
    why: "I’d replace “developing features” with one thing a coworker could do thanks to your code.",
  },
  "maria-delgado": {
    tab: "New field",
    name: "Maria Delgado",
    context: "Teaching to analytics",
    score: 75,
    verdict: "I’d take a closer look.",
    reason: "Your Austin housing dashboard shows me what you can do as an analyst. I’d move it above your teaching experience.",
    line: "Analyzed 10 years of Austin housing and income data using Python and SQL",
    cue: "Analyzed",
    question: "Imagine we’re looking at your Austin housing dashboard together. What would you point out first?",
    why: "That finding could help someone decide where they can afford to live. I’d put it right next to Python and SQL.",
  },
  "laura-jensen": {
    tab: "After a gap",
    name: "Laura Jensen",
    context: "Human resources",
    score: 67,
    verdict: "The dates give me pause.",
    reason: "You’ve explained the caregiving break. I can’t tell whether it continued past June 2025 or what came next.",
    line: "September 2022 - June 2025",
    cue: "June 2025",
    question: "What, if anything, would you like to add about the time since then?",
    why: "If you’re still caregiving, changing “June 2025” to “Present” may be enough. Family details can stay private.",
  },
  "wei-chen": {
    tab: "Senior",
    name: "Wei Chen",
    context: "Staff engineering",
    score: 79,
    verdict: "Let’s talk about the ledger.",
    reason: "On one team, a tech lead advises on a design. On another, they decide which one ships. I can’t tell yet what was yours to decide.",
    line: "Technical lead for the ledger and settlement platform team",
    cue: "Technical lead",
    question: "How many engineers were on the team, and which technical decisions were yours?",
    why: "The team size puts “lead” in context. The tradeoffs behind the move away from Postgres tell me how you make decisions.",
  },
};

export const SAMPLE_PREVIEWS = SAMPLE_REPORTS.map(sample => {
  const preview = previews[sample.fixture as keyof typeof previews];
  return { ...sample, ...preview, band: worklistBandFor(preview.score).name };
});
