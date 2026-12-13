import { categories, type ResearchCategory } from "./ResearchHubData";

export const topicName = (topic: ResearchCategory) => topic.id === "read" ? "First look" : topic.navLabel;

const fillers = new Set("a an are be can did do does for how i is it me my of on should the to what will would".split(" "));

function words(text: string) {
    return text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

function phrase(text: string) {
    return words(text).filter(term => !fillers.has(term)).join(" ");
}

const index = categories.map(topic => ({
    topic,
    entries: topic.articles.map(article => {
        const names = [article.question, article.title ?? "", ...(article.keywords ?? [])];
        return {
            article,
            names: names.map(phrase),
            subject: words([topicName(topic), topic.navLabel, ...names, article.answer].join(" ")),
            source: words([article.evidence?.kind, article.evidence?.cite].join(" ")),
        };
    }),
}));

export function researchMatches(query: string) {
    if (!query.trim()) {
        return categories.filter(topic => topic.kind !== "method").map(topic => ({ topic, articles: topic.articles }));
    }

    const tokens = words(query);
    const terms = tokens.filter(term => !fillers.has(term));
    if (!terms.length) return [];

    // A complete question or phrase beats scattered words, e.g. resume length vs. reading time.
    const intent = terms.join(" ");
    const direct = terms.length > 1 && index.some(group => group.entries.some(entry => entry.names.includes(intent)));
    const last = tokens.at(-1);
    function matches(field: string[]) {
        return terms.every(term => field.includes(term) ||
            (term === last && term.length >= 3 && /^\p{L}+$/u.test(term) && field.some(word => word.startsWith(term))));
    }

    return index.flatMap(({ topic, entries }) => {
        // Keep author and year searches, without borrowing a digit from a citation for "6 seconds".
        const articles = entries.filter(entry => direct
            ? entry.names.includes(intent)
            : matches(entry.subject) || matches(entry.source)
        ).map(entry => entry.article);
        return articles.length ? [{ topic, articles }] : [];
    });
}
