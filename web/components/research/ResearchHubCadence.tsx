"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, CaretRight, MagnifyingGlass, X } from "@phosphor-icons/react/dist/ssr";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { categories, pillar, pillarHref, pillars, type ResearchArticle, type ResearchCategory } from "./ResearchHubData";
import { SECTION_FINDINGS } from "./diagrams/SectionFindingsFigure";
import styles from "./ResearchHubCadence.module.css";

// Lead with the first read. The index below keeps the order of the route's ItemList.
const topics = [pillar("read"), ...pillars.filter(topic => topic.id !== "read")];
const topicName = (topic: ResearchCategory) => topic.id === "read" ? "First look" : topic.navLabel;
const startingSection = SECTION_FINDINGS.find(section => section.name === "Experience")!;

function FirstLook({ article }: { article: ResearchArticle }) {
    const [section, setSection] = useState<(typeof SECTION_FINDINGS)[number]>(startingSection);
    return (
        <figure className={styles.feature} aria-labelledby="featured-question">
            <div className={styles.lead}>
                <h2 id="featured-question" className="riyp-type-verdict">{article.question}</h2>
                <p className="riyp-type-body">You can put the stopwatch away. In one study of computer science resumes, the useful clue was where recruiters paused.</p>
            </div>

            <div className={styles.sheet} role="radiogroup" aria-labelledby="choose-section">
                <p id="choose-section" className="riyp-type-control">Select a resume section</p>
                <div className={styles.choices}>
                    {SECTION_FINDINGS.map(item => (
                        <label className="riyp-type-action" key={item.name}>
                            <input type="radio" name="research-section" value={item.name} checked={section === item}
                                aria-controls="section-finding" onChange={() => setSection(item)} />
                            <span>{item.name}</span>
                            <CaretRight aria-hidden="true" weight={section === item ? "regular" : "light"} />
                        </label>
                    ))}
                </div>
            </div>

            <figcaption>
                <div className={styles.note}>
                    <div id="section-finding" role="status" aria-atomic="true">
                        <h3 className="riyp-type-control">{section.name}</h3>
                        <p className="riyp-type-body">
                            {section.tone === "strong" ? "Recruiters who spent longer here were more likely to move the resume forward."
                                : section.tone === "some" ? "Time spent here mattered to a lesser extent than time on Experience."
                                : "The study found no comparable result here. That doesn’t mean this section never matters."}
                        </p>
                    </div>
                    <dl className={styles.printFindings}>
                        {SECTION_FINDINGS.map(item => (
                            <div key={item.name}><dt>{item.name}</dt><dd>{item.result}</dd></div>
                        ))}
                    </dl>
                    <p className="riyp-type-caption">{article.evidence?.cite} · A simulated screen in one US state</p>
                </div>
                <Button asChild size="lg" className="riyp-type-action">
                    <Link href={article.href}>Read the evidence <ArrowRight aria-hidden="true" /></Link>
                </Button>
            </figcaption>
        </figure>
    );
}

function Questions({ articles }: { articles: ResearchArticle[] }) {
    return (
        <ul className={styles.questions}>
            {articles.map(article => (
                <li key={article.id}>
                    <Link className="riyp-type-quote" href={article.href}>
                        {article.question}<ArrowUpRight aria-hidden="true" />
                    </Link>
                </li>
            ))}
        </ul>
    );
}

function FeaturedQuestion({ topic }: { topic: ResearchCategory }) {
    const [article, ...related] = topic.articles;
    if (topic.id === "read") return <FirstLook article={article} />;
    return (
        <div className={styles.feature}>
            <div className={styles.lead}>
                <h2 id="featured-question" className="riyp-type-verdict">{article.question}</h2>
                <p className="riyp-type-body">{article.answer}</p>
            </div>
            <div>
                {article.evidence && (
                    <div className={styles.note}>
                        <p className="riyp-type-control">{article.evidence.kind}</p>
                        <p className="riyp-type-caption">{article.evidence.cite}</p>
                    </div>
                )}
                <Button asChild size="lg" className="riyp-type-action">
                    <Link href={article.href}>
                        {article.evidence ? "Read the answer" : "Read the guide"} <ArrowRight aria-hidden="true" />
                    </Link>
                </Button>
            </div>
            <div className={styles.related}>
                <h3 className="riyp-type-control">Related questions</h3>
                <Questions articles={related} />
            </div>
        </div>
    );
}

function normalize(text: string) {
    return text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

const index = categories.map(topic => ({
    topic,
    entries: topic.articles.map(article => ({
        article,
        words: normalize([
            topicName(topic), topic.navLabel, article.question, article.title, article.answer,
            article.evidence?.kind, article.evidence?.cite, ...(article.keywords ?? []),
        ].join(" ")),
    })),
}));

function QuestionIndex({ query }: { query: string }) {
    const terms = normalize(query).split(" ").filter(Boolean);
    const matches = index.flatMap(({ topic, entries }) => {
        if (!query && topic.kind === "method") return [];
        const articles = entries.filter(({ words }) => terms.every(term => words.includes(term))).map(entry => entry.article);
        return articles.length ? [{ topic, articles }] : [];
    });
    const count = matches.reduce((total, group) => total + group.articles.length, 0);
    return (
        <section id="research-index" aria-labelledby="index-title" className={styles.index}>
            <h2 id="index-title" className="riyp-type-observation" aria-live="polite" aria-atomic="true">
                {!query ? "All questions" : count ? count + (count === 1 ? " question" : " questions") : "No matching questions"}
            </h2>
            {!count && <p className="riyp-type-body">Try another word or clear your search.</p>}
            {matches.map(({ topic, articles }) => (
                <section key={topic.id} className={styles.group}>
                    <div>
                        <h3 className="riyp-type-control">
                            {topic.kind === "pillar" ? (
                                <Link href={pillarHref(pillar(topic.id))} data-testid="research-pillar">
                                    {topic.navLabel} <ArrowRight aria-hidden="true" />
                                </Link>
                            ) : topic.navLabel}
                        </h3>
                        {!query && topic.belief && <p className="riyp-type-body">{topic.belief}</p>}
                    </div>
                    <Questions articles={articles} />
                </section>
            ))}
        </section>
    );
}

export function ResearchHubCadence() {
    const [active, setActive] = useState(0);
    const [query, setQuery] = useState("");
    const search = useRef<HTMLInputElement>(null);
    const selected = topics[active];
    const filtering = Boolean(query.trim());

    function move(event: KeyboardEvent<HTMLButtonElement>, index: number) {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        const columns = window.matchMedia("(max-width: 820px)").matches ? 3 : topics.length;
        const next = {
            ArrowRight: index + 1, ArrowLeft: index - 1,
            ArrowUp: columns < topics.length ? index - columns : undefined,
            ArrowDown: columns < topics.length ? index + columns : undefined,
            Home: 0, End: topics.length - 1,
        }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        const target = (next + topics.length) % topics.length;
        setActive(target);
        document.getElementById("topic-" + topics[target].id)?.focus();
    }

    function clear() {
        setQuery("");
        search.current?.focus();
    }

    return (
        <div className={styles.hub}>
            <div className={styles.top}>
                <h1 className="riyp-type-title">Research</h1>
                <div role="search" className={styles.search} onKeyDown={event => {
                    if (event.key === "Escape") {
                        event.preventDefault();
                        if (query) clear();
                        else document.getElementById("topic-" + selected.id)?.focus();
                    }
                }}>
                    <MagnifyingGlass aria-hidden="true" />
                    <Input ref={search} className={styles.field + " riyp-type-input"} type="search" value={query}
                        aria-label="Search research" placeholder="Search" aria-controls="research-index"
                        autoComplete="off" onChange={event => setQuery(event.target.value)} />
                    {query && <button type="button" aria-label="Clear search" onClick={clear}><X aria-hidden="true" /></button>}
                </div>
            </div>
            <div hidden={filtering}>
                <div role="tablist" aria-label="Research topics" className={styles.tabs}>
                    {topics.map((topic, index) => (
                        <button key={topic.id} type="button" role="tab" id={"topic-" + topic.id}
                            aria-controls="research-feature" aria-selected={active === index}
                            tabIndex={active === index ? 0 : -1} onClick={() => setActive(index)}
                            onKeyDown={event => move(event, index)}
                            className={index === active ? "riyp-type-label" : "riyp-type-navigation"}>
                            {topicName(topic)}
                        </button>
                    ))}
                </div>
                <div id="research-feature" role="tabpanel" aria-labelledby={"topic-" + selected.id} tabIndex={0}>
                    <FeaturedQuestion topic={selected} />
                </div>
            </div>
            <div id="research-privacy" />
            <QuestionIndex query={query.trim()} />
            <p className={styles.method + " riyp-type-body"}>
                Every answer stays inside what its source found, and every page says what its study can&rsquo;t tell you.
                {" "}<Link href="/methodology#how-we-write-research">How we write research</Link>
                {" "}and <Link href="/methodology">how the report works</Link>.
            </p>
            <section className={styles.close} aria-labelledby="research-close-title">
                <h2 id="research-close-title" className="riyp-type-observation">Want this kind of read on your own resume?</h2>
                <Button asChild size="lg" className="riyp-type-action">
                    <Link href="/workspace" data-analytics-cta="research_report">Get your free report <ArrowRight aria-hidden="true" /></Link>
                </Button>
            </section>
        </div>
    );
}
