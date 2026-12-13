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
    line: "Introduced monthly renewal-risk reviews across the portfolio",
    cue: "Introduced",
    question: "Picture one account coming up for renewal. What did you check first?",
    why: "I can see you started the reviews. What you looked for tells me how you judged the risk of losing a customer.",
  },
  "daniel-okafor": {
    tab: "New grad",
    name: "Daniel Okafor",
    context: "Software engineering",
    score: 64,
    verdict: "I’d ask for a demo.",
    reason: "I know you used React and Spring Boot at Meridian. I’m still trying to picture the part of the app you built.",
    line: "Responsible for developing features for an internal inventory management web application using React and Spring Boot",
    cue: "developing features",
    question: "If you opened the app for me, where would you click first?",
    why: "Tell me one thing a coworker could do with your feature. That’s how I’ll know what changed because of your work.",
  },
  "maria-delgado": {
    tab: "New field",
    name: "Maria Delgado",
    context: "Teaching to analytics",
    score: 75,
    verdict: "I’d lead with Austin.",
    reason: "You’re moving from teaching into analytics. Your housing project is a chance to show how you think as an analyst.",
    line: "Analyzed 10 years of Austin housing and income data using Python and SQL",
    cue: "Analyzed",
    question: "Imagine we’re looking at your Austin housing dashboard together. What would you point out first?",
    why: "Python and SQL tell me how you did the work. One finding shows what you made of ten years of data. Did anyone use it to make a decision?",
  },
  "laura-jensen": {
    tab: "After a gap",
    name: "Laura Jensen",
    context: "Human resources",
    score: 67,
    verdict: "You’ve explained the break.",
    reason: "I’d check one date, then save the space for your HR work across three shifts.",
    line: "September 2022 - June 2025",
    cue: "June 2025",
    question: "Is June 2025 still the right end date?",
    why: "That’s where the timeline stops. If the date is right, you can leave it there. You don’t owe anyone more detail about your family.",
  },
  "wei-chen": {
    tab: "Senior",
    name: "Wei Chen",
    context: "Staff engineering",
    score: 79,
    verdict: "I’d ask about the ledger.",
    reason: "On one team, a tech lead advises on a design. On another, they decide which one ships. I can’t tell yet what was yours to decide.",
    line: "Technical lead for the ledger and settlement platform team",
    cue: "Technical lead",
    question: "Which decision on the ledger was yours?",
    why: "Walk me through two ways you could have built it. Why did you choose one over the other? That’s the judgment behind your title.",
  },
};

export const SAMPLE_PREVIEWS = SAMPLE_REPORTS.map(sample => {
  const preview = previews[sample.fixture as keyof typeof previews];
  return { ...sample, ...preview, band: worklistBandFor(preview.score).name };
});
