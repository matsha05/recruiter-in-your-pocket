import { pageMetadata } from "@/lib/seo/metadata";
import { Citation } from "@/components/research/ResearchArticle";
import { AdviceList, AnswerArticle, ArticleBridge, EvidenceList } from "@/components/research/AnswerArticle";
import { CopyPrompt } from "@/components/research/CopyPrompt";
import { ResearchLink } from "@/components/research/ResearchLink";

const PATH = "/research/asking-for-a-referral";
const GEE = "https://doi.org/10.1086/686225";
const RAJKUMAR = "https://doi.org/10.1126/science.abl4476";
const LINKEDIN_EXPORT = "https://www.linkedin.com/help/linkedin/answer/a566336";

// A reader can draft an ask without sharing the rest of their network.
const REFERRAL_PROMPT = `Help me write a short LinkedIn message to [initials]. We know each other from [how we worked together]. I'm applying for [job title] at [company]. Here's the job link [link].

One thing I worked on that fits this job was [a specific piece of work].

Remind them how we know each other, include the job link, and ask if they'd feel comfortable referring me. Offer to send a few lines for the referral form. Give them an easy way to say no.

Use only what I've told you. If a detail is missing, leave it out. Keep it short enough to read on a phone.`;

export const metadata = pageMetadata({
    path: PATH,
    title: "How do I ask for a referral?",
    description: "Most job help comes through acquaintances, but one close contact counts for more. Who to ask for a referral, and what to send, from two large network studies.",
    type: "article",
});

export default function AskingForAReferralPage() {
    return (
        <AnswerArticle
            path={PATH}
            answer={
                <>
                    Ask widely, and lean on people who know your work. Across 6 million Facebook users, most job help came through acquaintances, because people have so many. One close tie was worth more.
                </>
            }
            answerSource={{
                text: <>From a peer-reviewed study of 6 million Facebook users (Gee, Jones &amp; Burke, Journal of Labor Economics, 2017).</>,
                href: GEE,
            }}
            painNote="You can ask for a favor and still make it easy for someone to say no."
            nextQuestions={["referral-advantage", "linkedin-visibility", "how-recruiters-read"]}
            sources={[
                {
                    id: "source-1",
                    title: "Social Networks and Labor Markets: How Strong Ties Relate to Job Finding on Facebook's Social Network",
                    publisher: "Gee, Jones & Burke. Journal of Labor Economics 35(2)",
                    year: "2017",
                    href: GEE,
                },
                {
                    id: "source-2",
                    title: "A causal test of the strength of weak ties",
                    publisher: "Rajkumar, Saint-Jacques, Bojinov, Brynjolfsson & Aral. Science 377",
                    year: "2022",
                    href: RAJKUMAR,
                },
            ]}
        >
            <h2 className="research-h2">Who to ask</h2>
            <p className="research-body mb-6">
                Two large studies of real networks agree on the shape. Most people get job help from someone they know less well, simply because they know so many more of them. But one close contact counts for more than one acquaintance.
                <Citation id="source-1">1</Citation>
                <Citation id="source-2">2</Citation>
                {" "}So ask more than your closest friends, and put the most care into the people who&rsquo;ve seen your work.
            </p>

            <AdviceList
                items={[
                    {
                        lead: "Start with people who've seen your work.",
                        body: <>Former managers, teammates and clients can say what you did. In field experiments, <ResearchLink to="referral-advantage">referrals told employers the most when the referrer knew the person well</ResearchLink>.</>,
                    },
                    {
                        lead: "Then go one step out.",
                        body: <>Someone you share a few connections with, like a former teammate&rsquo;s new colleague, is the kind of tie that went with the most job moves in LinkedIn&rsquo;s experiments. Ask the person you know well to introduce you.</>,
                    },
                    {
                        lead: "Send everything in one message.",
                        body: <>The job link, your resume, and two or three sentences they can paste into the referral form: how you know each other, and what you&rsquo;d bring to this role.</>,
                    },
                    {
                        lead: "Make no easy to say.",
                        body: <>They&rsquo;re putting their name next to yours. &ldquo;No worries if it&rsquo;s not a fit&rdquo; keeps the relationship either way.</>,
                    },
                ]}
            />

            <h2 className="research-h2">What you could send</h2>
            <p className="research-body mb-6">
                Think of a project you both remember. One sentence about it gives them something specific to say on your behalf.
            </p>
            <blockquote className="research-body mb-6">
                &ldquo;Hi Jo, I saw the operations role on your team and thought of our first store opening. I still use the checklist we made that week. Would you feel comfortable referring me? I can send my resume and a few lines for the form. If it&rsquo;s been too long for you to speak to my work, I understand.&rdquo;
            </blockquote>
            <p className="research-body mb-6">
                Add the job link so Jo can find the right opening. If you already know who to ask, you can stop here.
            </p>
            <h2 className="research-h2">If no one comes to mind</h2>
            <p className="research-body mb-6">
                Search your connections for the company. If you prefer a spreadsheet, you can do that search on your own device.
            </p>
            <ol className="mb-6 list-decimal space-y-2 pl-6 marker:text-muted-foreground">
                <li>
                    <strong>Download your connections.</strong> On LinkedIn, go to Settings &amp; Privacy, then Data privacy, then Get a copy of your data, and pick the archive that includes connections.
                    {" "}<a href={LINKEDIN_EXPORT} target="_blank" rel="noopener noreferrer" className="focus-ring riyp-link">LinkedIn&rsquo;s instructions<span className="sr-only"> (opens in a new tab)</span></a> show you how to request the file.
                </li>
                <li>
                    <strong>Filter by company.</strong> Open Connections.csv on your device. Look for someone who&rsquo;s seen you work or could introduce you to a colleague.
                </li>
                <li>
                    <strong>Want help with a draft?</strong> Pick one person and use their initials in the prompt below. One example of your work is enough. Keep the spreadsheet, email addresses and full resume out of the chat.
                </li>
            </ol>
            <CopyPrompt label="Our prompt" text={REFERRAL_PROMPT} />
            <p className="research-body mb-6">
                Read the message out loud. If you&rsquo;d never say it that way to this person, change it. Replace the initials with their name before you send it.
            </p>

            <h2 className="research-h2">What a referral does on the recruiter&rsquo;s side</h2>
            <p className="research-body mb-6">
                A note from a colleague can give a recruiter a reason to look more closely. Once they open your resume, <ResearchLink to="how-recruiters-read">the work you&rsquo;ve done gets their attention</ResearchLink>. Make it easy to find the project your colleague remembers.
            </p>

            <ArticleBridge question="Would your colleague recognize your work?">
                Compare your report&rsquo;s first impression with the reason you picked that project. If it barely comes through, try moving the line about it higher on your resume.
            </ArticleBridge>

            <h2 className="research-h2">The evidence</h2>
            <EvidenceList
                entries={[
                    {
                        id: "gee-2017",
                        name: "Gee, Jones & Burke, 2017",
                        kind: "Peer-reviewed study",
                        href: GEE,
                        linkLabel: "Read the study",
                        found: "Most people who got job help got it through one of their many weak ties. A single stronger tie was significantly more valuable at the margin.",
                        method: "Data from 6 million Facebook users. A person counted as helped when they went on to work with someone who was already their friend.",
                        limit: "Whether anyone made a formal referral, or how they asked. Working alongside a friend is a stand-in for help, not a record of it.",
                    },
                    {
                        id: "rajkumar-2022",
                        name: "Rajkumar et al., 2022",
                        kind: "Randomized experiments, peer-reviewed",
                        href: RAJKUMAR,
                        linkLabel: "Read the study",
                        found: "Moderately weak ties, measured by mutual connections, and the weakest ties, measured by how often people interacted, created the most job mobility. Weak ties helped more in digital industries; strong ties helped more in less digital ones.",
                        method: "LinkedIn randomly varied its connection suggestions for more than 20 million members over five years, a period with 2 billion new ties and 600,000 new jobs.",
                        limit: "Referrals specifically. It measures moving to a new job, on one platform, not who referred whom.",
                    },
                ]}
            />

            <h2 className="research-h2">Limitations</h2>
            <ul className="mb-6 list-disc space-y-2 pl-6 marker:text-muted-foreground">
                <li>Neither study tested how to word a referral request. The four moves above are our advice.</li>
                <li>Both studies use one platform&rsquo;s data, so they describe its users, not every job seeker.</li>
            </ul>
        </AnswerArticle>
    );
}
