import assert from "node:assert/strict";
import { categories } from "../components/research/ResearchHubData";
import { researchMatches } from "../components/research/ResearchHubSearch";

const results = (query: string) => researchMatches(query).flatMap(group => group.articles.map(article => article.id));

const examples = {
    "how-recruiters-read": ["6 seconds", "six seconds", "Pina 2023", "éye tracking", "work experience"],
    "resume-length-myths": ["How long should my résumé be?", "two pages", "2-page resume", "1 page"],
    "asking-for-a-referral": ["how to ask for a referral", "How do I ask for a referral?"],
    "gaps-and-pivots": ["employment gap", "resume gaps"],
    "offer-negotiation": ["salary negotiation", "How do I negotiate salary?", "pay negotiation"],
    "quantifying-impact": ["bullet points", "writing bullets"],
    "how-we-score": ["resume score"],
    "ats-myths": ["ATS score", "resume keywords"],
};
for (const [id, queries] of Object.entries(examples)) {
    for (const query of queries) assert.deepEqual(results(query), [id], query);
}
for (const query of ["4 seconds", "2023 seconds", "6 pages", "!!!", "zz-no-matching-research"]) {
    assert.deepEqual(results(query), [], query);
}
assert.ok(results("refer").includes("asking-for-a-referral"));
assert.deepEqual(results(" "), categories.filter(topic => topic.kind !== "method").flatMap(t => t.articles.map(a => a.id)));
for (const topic of categories) {
    for (const article of topic.articles) assert.ok(results(article.question).includes(article.id), article.question);
}
console.log("Research search matches candidate questions, study references and the full index.");
