import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import outlines from "@/components/icons/cadence-outlines.json";
import { categories, type ResearchArticle } from "@/components/research/ResearchHubData";
import { cadenceEnabled } from "@/lib/launch/flags";

export const runtime = "nodejs";
export const dynamic = "force-static";
export const dynamicParams = false;

const ground = "#f4f4f1";
const ink = "#111513";
const muted = "#5a605c";
const line = "#dfe0dc";
const pen = "#1f5a46";

const font = (...path: string[]) => readFile(join(process.cwd(), "public", "fonts", ...path));

const answers = categories.flatMap((category) => category.articles.map((article) => ({ article, category })));

export function generateStaticParams() {
  return answers.map(({ article }) => ({ id: article.id }));
}

// Next's image renderer takes static WOFFs. These are named instances of the
// same OFL families as the page, with their notices in public/fonts/cadence.
async function cadenceCard(article: ResearchArticle, label: string) {
  const [serif, sans] = await Promise.all([
    readFile(join(process.cwd(), "public", "fonts", "cadence", "riyp-card-serif.woff")),
    readFile(join(process.cwd(), "public", "fonts", "cadence", "riyp-card-sans.woff")),
  ]);
  // Keep the unit with its number and give each cited study its own line.
  const answer = article.answer.replace(/(\d) (million|billion)\b/g, "$1\u00a0$2");
  const source = article.evidence?.cite.replaceAll("; ", "\n") ?? article.title;

  return new ImageResponse(
    (
      <div style={{
        display: "flex", flexDirection: "column", width: "100%", height: "100%",
        padding: "46px 64px 42px", background: "#FAFBF7", color: "#102C26", fontFamily: "RIYP Card Sans",
      }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", color: "#21634F", fontSize: 24 }}>
          <svg width={280} height={54} viewBox={outlines.viewBox} fill="#102C26">
            <g transform={outlines.transform}>
              {outlines.letters.map(({ transform, d }) => <path key={transform} transform={transform} d={d} />)}
            </g>
          </svg>
          <span>{label}</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", flex: 1, justifyContent: "center" }}>
          <div style={{
            display: "flex", fontFamily: "RIYP Card Serif", fontSize: 76, lineHeight: 1.06,
            letterSpacing: "-0.036em", textWrap: "balance",
          }}>
            {article.question}
          </div>
          <div style={{ display: "flex", marginTop: 24, fontSize: 32, lineHeight: 1.32, textWrap: "balance" }}>
            {answer}
          </div>
        </div>
        <div style={{
          display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: 20,
          borderTop: "1px solid #CFDAD2", fontSize: 21, lineHeight: 1.28, color: "#465F55",
        }}>
          <div style={{ display: "flex", flexDirection: "column", maxWidth: 790 }}>
            {article.evidence && <span style={{ color: "#21634F" }}>{article.evidence.kind}</span>}
            <span style={{ whiteSpace: "pre-wrap", textWrap: "balance" }}>{source}</span>
          </div>
          <span style={{ color: "#21634F" }}>recruiterinyourpocket.com</span>
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      fonts: [
        { name: "RIYP Card Serif", data: serif },
        { name: "RIYP Card Sans", data: sans },
      ],
    },
  );
}

/**
 * A research article, guide, or the methodology shares the question it answers
 * on the Research hub, with the hub's one-line answer in the recruiter's voice.
 * The text is the hub's own, so the card never says more than the page.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const entry = answers.find(({ article }) => article.id === id);
  if (!entry) return new Response("Not found", { status: 404 });
  const { article, category } = entry;
  const label = article.href.startsWith("/research/")
    ? `Research · ${category.title}`
    : article.href === "/methodology" ? "How the report works" : category.title;
  if (cadenceEnabled) {
    const section = category.kind === "additional" ? category.title : category.kind === "method" ? "Methodology" : label;
    return cadenceCard(article, section);
  }

  const [literataItalic, schibstedRegular, schibstedSemibold, schibstedExtraBold] = await Promise.all([
    font("literata", "Literata-Italic.woff"),
    font("schibsted-grotesk", "SchibstedGrotesk-Regular.woff"),
    font("schibsted-grotesk", "SchibstedGrotesk-Semibold.woff"),
    font("schibsted-grotesk", "SchibstedGrotesk-ExtraBold.woff"),
  ]);

  const questionSize = article.question.length > 34 ? 64 : 76;
  const answerSize = article.answer.length > 120 ? 28 : 32;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          background: ground,
          color: ink,
          padding: "48px 56px 42px",
          fontFamily: "Schibsted Grotesk",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", paddingBottom: 24, borderBottom: `1px solid ${line}` }}>
          {/* The Two Voices wordmark: Schibsted for the name, the recruiter's Literata italic for "in". */}
          <div style={{ display: "flex", alignItems: "baseline", fontSize: 28, fontWeight: 800, letterSpacing: "-0.015em" }}>
            <span>Recruiter</span>
            <span style={{ margin: "0 0.2em", fontFamily: "Literata", fontStyle: "italic", fontWeight: 400, letterSpacing: 0, color: pen }}>in</span>
            <span>Your Pocket</span>
          </div>
          <div style={{ display: "flex", color: pen, fontSize: 16, fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase" }}>
            {label}
          </div>
        </div>

        <div style={{ display: "flex", flex: 1, flexDirection: "column", justifyContent: "center", maxWidth: 1000 }}>
          <div style={{ display: "flex", fontSize: questionSize, lineHeight: 1.04, letterSpacing: "-0.04em", fontWeight: 800 }}>
            {article.question}
          </div>
          <div style={{ display: "flex", marginTop: 30, fontFamily: "Literata", fontStyle: "italic", fontSize: answerSize, lineHeight: 1.36, color: pen }}>
            {article.answer}
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", paddingTop: 24, borderTop: `1px solid ${line}`, color: muted, fontSize: 18 }}>
          <span style={{ display: "flex", maxWidth: 760 }}>{article.title ?? "Straight answers, and where each one comes from."}</span>
          <span style={{ color: pen, fontWeight: 600 }}>recruiterinyourpocket.com</span>
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      fonts: [
        { name: "Literata", data: literataItalic, style: "italic", weight: 400 },
        { name: "Schibsted Grotesk", data: schibstedRegular, style: "normal", weight: 400 },
        { name: "Schibsted Grotesk", data: schibstedSemibold, style: "normal", weight: 600 },
        { name: "Schibsted Grotesk", data: schibstedExtraBold, style: "normal", weight: 800 },
      ],
    },
  );
}
