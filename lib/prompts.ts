/**
 * Every Gemini prompt lives here so it can be tuned without touching logic.
 *
 * Three calls make up an analysis:
 *   1. MAP     - once per batch of ~300 comments: extract items + evidence.
 *   2. REDUCE  - once: merge similar items across batches and languages.
 *   3. SUMMARY - once, after ranking in code: executive summary + video ideas.
 *
 * Ranking is never done by the AI. Counts, likes and scores come from code.
 */

import type { ReduceRequest, SummaryRequest } from "./schemas";

/* ------------------------------------------------------------------ */
/* 1. MAP                                                              */
/* ------------------------------------------------------------------ */

export const MAP_SYSTEM = `You analyse YouTube comments for the channel's creator.
Comments can be in English, Hindi (Devanagari script) or Hinglish (Hindi written in Latin letters, often mixed with English). Treat all three equally.

Rules:
- Only report things that are actually present in the comments. Never invent or generalise beyond them.
- Every item must list the IDs of the comments that support it in "evidenceIds". Use only the bracketed IDs given (like "c12"), exactly as written.
- Merge near-duplicates inside this batch into one item, including the same idea in different languages ("make a video on SEO" = "SEO pe video banao" = "SEO पर वीडियो बनाओ"). List every supporting ID on the merged item.
- Write every label in clear, plain English, 3 to 12 words, specific rather than vague ("Keyword research for new channels", not "SEO stuff").
- One comment may support several items. Empty lists are fine.
- At most 25 items per list. Prefer the items with the most support.

What goes where:
- topicRequests: subjects viewers explicitly want a video about, or want covered next ("part 2", "next video on X", "please explain Y in detail").
- questions: questions viewers want answered. Rewrite each as one clean English question ending in "?". Merge rephrasings of the same question.
- complaints: problems viewers raise about the video, content, creator or channel (audio, length, pace, clickbait, ads, errors, missing info).
- praise: specific things viewers liked. Skip generic praise with no detail.
- audienceSignals: what the comments reveal about who the viewers are: experience level, profession or student status, goals, tools or devices, location. Set "level" to "beginner" or "advanced" when the signal is about skill level, otherwise "other".
- sentiment: classify every comment in the batch exactly once as positive, neutral or negative. The three numbers must add up to the number of comments.
- languages: classify every comment exactly once. "english"; "hindi" for Devanagari or fully Hindi text; "hinglish" for Hindi words in Latin letters or Hindi-English mixes; "other" for anything else. The four numbers must add up to the number of comments.`;

export function buildMapPrompt(args: {
  videoTitles: string[];
  lines: string[];
}): string {
  const titles = args.videoTitles.map((t) => `- ${t}`).join("\n");
  return `Video${args.videoTitles.length > 1 ? "s" : ""} these comments come from:
${titles}

There are ${args.lines.length} comments below. Each starts with its ID in brackets.

${args.lines.join("\n")}`;
}

/* ------------------------------------------------------------------ */
/* 2. REDUCE                                                           */
/* ------------------------------------------------------------------ */

export const REDUCE_SYSTEM = `You merge lists of items that were extracted from separate batches of YouTube comments.
Each item has a key (like "t14"), an English label, and "n", the number of comments behind it.

Rules:
- Group items that mean the same thing, even if worded differently or originally from different languages. Two items belong together when a single video, answer or fix would satisfy both.
- Do not merge items that are only loosely related.
- Give each group a clear, specific English label of 3 to 12 words. For questions, the label is one clean question ending in "?".
- Put every input key into exactly one group, in "members", copied exactly. Only use keys that appear in the input. A group may have a single member.
- Keep each list's items in that list: topics stay topics, questions stay questions, and so on.
- For audience signals, keep "level" as beginner, advanced or other.
- For each topic group, fill "coveredByVideoIds" with the IDs of existing videos whose title clearly already covers that topic. Be strict: leave it empty unless the title is clearly about the same thing.`;

export function buildReducePrompt(req: Pick<ReduceRequest, "videos" | "items">): string {
  const list = (items: { key: string; label: string; n: number }[]) =>
    items.map((i) => `${i.key} | n=${i.n} | ${i.label}`).join("\n") || "(none)";
  const signals = req.items.audienceSignals.map((i) => `${i.key} | n=${i.n} | ${i.level} | ${i.label}`).join("\n") || "(none)";
  const videos = req.videos.map((v) => `${v.id} | ${v.title}`).join("\n");

  return `Existing videos (ID | title):
${videos}

TOPICS (key | n | label):
${list(req.items.topics)}

QUESTIONS (key | n | label):
${list(req.items.questions)}

COMPLAINTS (key | n | label):
${list(req.items.complaints)}

PRAISE (key | n | label):
${list(req.items.praise)}

AUDIENCE SIGNALS (key | n | level | label):
${signals}`;
}

/* ------------------------------------------------------------------ */
/* 3. SUMMARY                                                          */
/* ------------------------------------------------------------------ */

export const SUMMARY_SYSTEM = `You write the summary of a YouTube comment report for the channel's creator.
You get ranked lists that were already counted and ranked by code. Do not re-rank them or change any numbers.

Never write the item IDs (like "T1", "Q3", "S2") in the summary or in the idea reasons. The creator never sees them. Refer to items by what they are.

Write:
- executiveSummary: 5 to 7 short bullet points in plain language. Each is one sentence, specific, and uses the real numbers given (mentions, likes, percentages). Lead with what the audience wants most, then key questions, problems to fix, what is working, and who the audience is. No headings, no emoji, no markdown.
- videoIdeas: exactly 10 ideas for next videos. Each has a natural, clickable YouTube title (not clickbait), a one-line "reason" that points to the demand behind it, and "basedOn": the IDs (like "T1" or "Q3") of the topics and questions it answers. Favour topics marked as gaps and the most-mentioned demand. Use only IDs from the lists.`;

export function buildSummaryPrompt(req: Omit<SummaryRequest, "stage" | "model">): string {
  const o = req.overview;
  const fmt = (items: { id: string; label: string; mentions: number; likes: number }[], extra?: (i: never) => string) =>
    items
      .map((i) => `${i.id} | ${i.mentions} mentions | ${i.likes} likes | ${i.label}${extra ? extra(i as never) : ""}`)
      .join("\n") || "(none)";

  return `Report for ${req.mode === "channel" ? "the channel" : "the video"}: ${req.sourceTitle}
Comments analysed: ${o.analysed} across ${o.videos} video${o.videos === 1 ? "" : "s"}.
Sentiment: ${o.sentimentPct.positive}% positive, ${o.sentimentPct.neutral}% neutral, ${o.sentimentPct.negative}% negative.
Languages: ${o.languagesPct.english}% English, ${o.languagesPct.hindi}% Hindi, ${o.languagesPct.hinglish}% Hinglish, ${o.languagesPct.other}% other.

REQUESTED TOPICS (id | mentions | likes | label | gap?):
${fmt(req.topics, (i: { isGap: boolean }) => (i.isGap ? " | GAP: no existing video covers it" : ""))}

QUESTIONS:
${fmt(req.questions)}

COMPLAINTS:
${fmt(req.complaints)}

PRAISE:
${fmt(req.praise)}

AUDIENCE SIGNALS:
${fmt(req.signals, (i: { level: string }) => ` | ${i.level}`)}`;
}
