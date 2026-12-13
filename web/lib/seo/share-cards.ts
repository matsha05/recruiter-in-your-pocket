import { categories, type ResearchArticle } from "@/components/research/ResearchHubData";
import { cadenceEnabled } from "../launch/flags";
import { publicPage, shareImageUrl, SITE_SHARE_IMAGE_URL } from "./public-pages";
import { SITE_SHARE_ALT } from "./site";

export type ShareImage = { url: string; alt: string };

export const defaultShareImage = cadenceEnabled
  ? { url: SITE_SHARE_IMAGE_URL, width: 1200, height: 630, alt: SITE_SHARE_ALT }
  : SITE_SHARE_IMAGE_URL;

function answerSource({ evidence, title }: ResearchArticle) {
  return evidence ? `${evidence.kind} · ${evidence.cite}` : title;
}

export const hubAnswers: ResearchArticle[] = categories.flatMap((category) => category.articles);

/**
 * Pages that answer a question on the Research hub share that question and its
 * one-line answer (app/og/research/[id]/route.tsx), so the card says what the
 * page says. Server-only: it reads the hub's copy for the alt text.
 */
export function shareImageForPath(path: string): ShareImage {
  const { card } = publicPage(path);
  const answer = card ? hubAnswers.find((article) => article.id === card) : undefined;
  if (card && !answer) throw new Error(`${path} names card "${card}", which isn't on the Research hub.`);
  const url = shareImageUrl(path);
  if (!answer) return { url, alt: SITE_SHARE_ALT };
  const source = cadenceEnabled ? answerSource(answer) : undefined;
  return { url, alt: [answer.question, answer.answer, source].filter(Boolean).join(" ") };
}
