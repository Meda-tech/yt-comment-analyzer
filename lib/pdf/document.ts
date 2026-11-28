import { fmtCompact, fmtDate, fmtInt } from "../format";
import type { CleanComment, FetchResult, RankedItem, Report } from "../types";

/**
 * Content of the downloadable PDF report, as HTML building blocks. Pure
 * string building with no DOM access, so it runs anywhere; the browser lays
 * the blocks out on A4 pages and captures them (lib/client/pdf/make-pdf.ts).
 *
 * Structure:
 *   Cover → Summary → 1 Requested topics → 2 Content gaps and video ideas →
 *   3 Repeated questions → 4 Viewer feedback → 5 Audience profile →
 *   (6 Per-video breakdown, channels) → About this report
 *
 * Quotes: one short, representative comment under the top items of the
 * sections that need them, never every comment.
 */

/** A piece of a page. The paginator never splits a block, except tables (split by row). */
export type Block =
  | { kind: "html"; html: string; space: number; keepWithNext?: boolean; breakBefore?: boolean }
  | { kind: "table"; head: string; rows: string[]; space: number; breakBefore?: boolean };

export interface PdfDocument {
  coverHtml: string;
  blocks: Block[];
  /** Running header on every page after the cover. */
  headerText: string;
  filename: string;
}

/** Vertical gaps between blocks, in CSS px at 96 dpi (A4 page = 794 × 1123 px). */
const GAP = { section: 46, heading: 26, block: 14, tight: 8 } as const;

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

export const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const plural = (n: number, one: string, many = `${one}s`) => `${fmtInt(n)} ${n === 1 ? one : many}`;

/** Trims on a word boundary and adds an ellipsis. */
export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,.;:!?-]+$/, "")}…`;
}

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

/** Up to `n` representative quotes: heaviest first, no one-word comments or near-repeats, a line or two each. */
function pickQuotes(item: RankedItem, comments: Map<string, CleanComment>, n: number, max = 200): CleanComment[] {
  const out: CleanComment[] = [];
  const seen = new Set<string>();
  for (const id of item.evidenceIds) {
    const c = comments.get(id);
    if (!c) continue;
    const text = oneLine(c.text);
    const key = text.toLowerCase().slice(0, 40);
    if (text.length < 15 || seen.has(key)) continue;
    seen.add(key);
    out.push({ ...c, text: truncate(text, max) });
    if (out.length === n) break;
  }
  if (out.length === 0) {
    const first = item.evidenceIds.map((id) => comments.get(id)).find(Boolean);
    if (first) out.push({ ...first, text: truncate(oneLine(first.text), max) });
  }
  return out;
}

const html = (h: string, space: number, extra: Partial<Extract<Block, { kind: "html" }>> = {}): Block => ({
  kind: "html",
  html: h,
  space,
  ...extra,
});

/* ------------------------------------------------------------------ */
/* Reusable pieces                                                     */
/* ------------------------------------------------------------------ */

function sectionHead(num: string | null, title: string, lede: string, opts: { breakBefore?: boolean } = {}): Block {
  return html(
    `<header class="sec-head">${num ? `<span class="sec-num">${num}</span>` : ""}<h2>${esc(title)}</h2></header>
     <p class="lede">${lede}</p>`,
    GAP.section,
    { keepWithNext: true, breakBefore: opts.breakBefore },
  );
}

const subHead = (title: string, space: number = GAP.heading) => html(`<h3>${esc(title)}</h3>`, space, { keepWithNext: true });

const emptyNote = (text: string) => html(`<p class="empty">${esc(text)}</p>`, GAP.tight);

function barChart(items: RankedItem[], max = 10): Block | null {
  const rows = items.slice(0, max);
  if (rows.length < 3) return null; // one or two bars say nothing the table doesn't
  const top = Math.max(...rows.map((r) => r.score), 1);
  return html(
    `<div class="bars">
      ${rows
        .map(
          (r) => `<div class="bar-row">
        <div class="bar-label">${esc(truncate(r.label, 70))}</div>
        <div class="bar-track"><div class="bar" style="width:${Math.max(2, (r.score / top) * 100).toFixed(1)}%"></div></div>
        <div class="bar-value">${fmtInt(r.mentions)}</div>
      </div>`,
        )
        .join("")}
    </div>
    <p class="note">Bar length is weighted mentions (comments with more likes and replies count for more). The figure is the plain number of comments.</p>`,
    GAP.block,
  );
}

function rankedTable(items: RankedItem[], labelHead: string, status?: (i: RankedItem) => string): Block | null {
  if (items.length === 0) return null;
  return {
    kind: "table",
    space: GAP.block,
    head: `<tr><th class="num">#</th><th>${esc(labelHead)}</th><th class="num">Mentions</th><th class="num">Likes</th>${status ? "<th>Status</th>" : ""}</tr>`,
    rows: items.map(
      (it, i) =>
        `<tr><td class="num rank">${i + 1}</td><td>${esc(it.label)}</td><td class="num strong">${fmtInt(it.mentions)}</td><td class="num">${fmtInt(it.likes)}</td>${status ? `<td>${status(it)}</td>` : ""}</tr>`,
    ),
  };
}

/** "In viewers' words": per item, its label and one real comment. Skips items already quoted. */
function quoteBlocks(
  title: string,
  items: RankedItem[],
  comments: Map<string, CleanComment>,
  quoted: Set<string>,
  count = 3,
): Block[] {
  const groups = items
    .filter((it) => !quoted.has(it.id))
    .slice(0, count)
    .map((it) => {
      const q = pickQuotes(it, comments, 1)[0];
      if (!q) return null;
      quoted.add(it.id);
      return html(
        `<div class="qgroup">
          <p class="qlabel">${esc(it.label)} <span class="muted">(${plural(it.mentions, "mention")})</span></p>
          <blockquote><p>${esc(q.text)}</p>
            <footer>${plural(q.likeCount, "like")}${q.replyCount ? `, ${plural(q.replyCount, "reply", "replies")}` : ""}, ${fmtDate(q.publishedAt)}</footer>
          </blockquote>
        </div>`,
        GAP.block,
      );
    })
    .filter((b): b is Block => b !== null);
  return groups.length ? [subHead(title), ...groups] : [];
}

function sentimentBar(p: Report["overview"]["sentimentPct"]) {
  const parts = [
    { key: "Positive", v: p.positive, cls: "pos" },
    { key: "Neutral", v: p.neutral, cls: "neu" },
    { key: "Negative", v: p.negative, cls: "neg" },
  ];
  return `<div class="seg">
    ${parts
      .filter((x) => x.v > 0)
      .map((x) => `<div class="seg-part ${x.cls}" style="width:${x.v}%">${x.v >= 8 ? `${x.v}%` : ""}</div>`)
      .join("")}
  </div>
  <div class="legend">${parts.map((x) => `<span><i class="sw ${x.cls}"></i>${x.key} <b>${x.v}%</b></span>`).join("")}</div>`;
}

function languageBars(p: Report["audienceProfile"]["languagesPct"]) {
  const rows = [
    { k: "Hinglish", v: p.hinglish },
    { k: "English", v: p.english },
    { k: "Hindi", v: p.hindi },
    { k: "Other", v: p.other },
  ].sort((a, b) => b.v - a.v);
  return `<div class="bars compact">${rows
    .map(
      (r) => `<div class="bar-row"><div class="bar-label">${r.k}</div>
      <div class="bar-track"><div class="bar" style="width:${Math.max(1, r.v)}%"></div></div>
      <div class="bar-value">${r.v}%</div></div>`,
    )
    .join("")}</div>`;
}

function signalColumn(title: string, items: RankedItem[]) {
  if (items.length === 0) return "";
  return `<div class="signals"><h4>${esc(title)}</h4><ul>${items
    .slice(0, 6)
    .map((s) => `<li>${esc(s.label)} <span class="muted">${plural(s.mentions, "mention")}</span></li>`)
    .join("")}</ul></div>`;
}

/* ------------------------------------------------------------------ */
/* Cover                                                               */
/* ------------------------------------------------------------------ */

function cover(f: FetchResult, r: Report, thumbnailSrc: string | null): string {
  const v = f.mode === "video" ? f.videos[0] : undefined;
  const meta: [string, string][] = [
    ["Report date", fmtDate(r.meta.generatedAt)],
    ["Comments analysed", `${fmtInt(r.overview.analysed)} of ${fmtInt(r.overview.totalFetched)} fetched`],
  ];
  if (r.overview.dateRange) {
    meta.push(["Comments posted", `${fmtDate(r.overview.dateRange.from)} to ${fmtDate(r.overview.dateRange.to)}`]);
  }
  if (v) {
    meta.push(["Video published", fmtDate(v.publishedAt)]);
    meta.push(["Views and likes", `${fmtCompact(v.viewCount)} views, ${fmtCompact(v.likeCount)} likes`]);
  } else {
    meta.push(["Videos covered", fmtInt(r.overview.videos)]);
  }
  meta.push(["Analysed with", r.meta.model]);

  return `<div class="cover">
    <div class="cover-band">
      <p class="brand">Comment Intelligence</p>
      <p class="doc-type">YouTube audience report</p>
    </div>
    <div class="cover-body">
      ${thumbnailSrc ? `<img class="thumb" src="${esc(thumbnailSrc)}" alt="" />` : ""}
      <h1>${esc(f.source.title)}</h1>
      <p class="channel">${esc(f.source.subtitle)}</p>
      <dl class="cover-meta">${meta.map(([k, val]) => `<div><dt>${esc(k)}</dt><dd>${esc(val)}</dd></div>`).join("")}</dl>
    </div>
  </div>`;
}

/* ------------------------------------------------------------------ */
/* Sections                                                            */
/* ------------------------------------------------------------------ */

function summary(r: Report): Block[] {
  const s = r.overview.sentimentPct;
  const ideas = r.videoIdeas.slice(0, 3);
  const requests = r.topRequestedTopics.slice(0, 3);
  const blocks: Block[] = [
    {
      ...sectionHead(null, "Summary", "The main findings from the comments, in plain language. The sections that follow give the detail and the evidence."),
      space: 0,
    },
    html(
      `<div class="stats">
        <div><span class="stat-label">Comments analysed</span><span class="stat-value">${fmtInt(r.overview.analysed)}</span><span class="stat-note">of ${fmtInt(r.overview.totalFetched)} fetched</span></div>
        <div><span class="stat-label">Positive sentiment</span><span class="stat-value">${s.positive}%</span><span class="stat-note">${s.negative}% negative</span></div>
        <div><span class="stat-label">Requested topics</span><span class="stat-value">${fmtInt(r.topRequestedTopics.length)}</span><span class="stat-note">${fmtInt(r.contentGaps.length)} not covered yet</span></div>
        <div><span class="stat-label">Repeated questions</span><span class="stat-value">${fmtInt(r.topQuestions.length)}</span><span class="stat-note">ready-made FAQ</span></div>
      </div>`,
      GAP.heading,
    ),
  ];
  if (r.executiveSummary.length) {
    blocks.push(subHead("Key findings"));
    blocks.push(
      html(
        `<div class="findings">${r.executiveSummary
          .map((f, i) => `<div class="finding"><span class="fnum">${i + 1}</span><p>${esc(f)}</p></div>`)
          .join("")}</div>`,
        GAP.tight,
      ),
    );
  }
  blocks.push(
    html(
      `<div class="two-col">
        <div><h3>Most requested</h3>${
          requests.length
            ? `<ol class="mini">${requests.map((t) => `<li>${esc(t.label)} <span class="muted">${plural(t.mentions, "mention")}</span></li>`).join("")}</ol>`
            : `<p class="empty">No specific topic requests.</p>`
        }</div>
        <div><h3>Make next</h3>${
          ideas.length
            ? `<ol class="mini">${ideas.map((i) => `<li>${esc(i.title)}</li>`).join("")}</ol>`
            : `<p class="empty">No video ideas this time.</p>`
        }</div>
      </div>`,
      GAP.heading,
    ),
  );
  blocks.push(subHead("Overall sentiment"));
  blocks.push(html(sentimentBar(s), GAP.tight));
  return blocks;
}

function topics(r: Report, comments: Map<string, CleanComment>, quoted: Set<string>): Block[] {
  const t = r.topRequestedTopics;
  const head = sectionHead("1", "Requested topics", "What viewers asked you to make a video about, ranked by how many people asked and how much their comments were liked.", {
    breakBefore: true,
  });
  if (t.length === 0) return [head, emptyNote("No one asked for a specific topic in these comments.")];
  return [
    head,
    barChart(t),
    rankedTable(t, "Topic", (i) =>
      (i.coveredByVideoIds?.length ?? 0) === 0
        ? `<span class="tag gap">Not covered yet</span>`
        : `<span class="tag ok">Covered</span>`,
    ),
    ...quoteBlocks("In viewers' words", t, comments, quoted),
  ].filter((b): b is Block => b !== null);
}

function gaps(f: FetchResult, r: Report, comments: Map<string, CleanComment>, quoted: Set<string>): Block[] {
  const byId = new Map([...r.topRequestedTopics, ...r.topQuestions].map((i) => [i.id, i]));
  const blocks: Block[] = [
    sectionHead(
      "2",
      "Content gaps and video ideas",
      f.mode === "channel"
        ? "Requested topics that none of the analysed videos cover yet, and video ideas built from the demand in the comments."
        : "Requested topics this video doesn't cover, and video ideas built from the demand in the comments.",
    ),
    subHead("Content gaps", GAP.block),
  ];
  const table = rankedTable(r.contentGaps, "Topic not covered yet");
  if (table) blocks.push(table, ...quoteBlocks("More gaps, in viewers' words", r.contentGaps, comments, quoted));
  else blocks.push(emptyNote("Every requested topic is already covered by an existing video title."));

  blocks.push(subHead("Video ideas", GAP.section - 10));
  if (r.videoIdeas.length === 0) {
    blocks.push(emptyNote("No video ideas this time. They are written from the requested topics and questions, so there were too few of either."));
  }
  r.videoIdeas.forEach((idea, i) => {
    const answers = idea.basedOn.map((id) => byId.get(id)).filter((x): x is RankedItem => !!x);
    blocks.push(
      html(
        `<div class="idea"><span class="inum">${i + 1}</span><div>
          <p class="idea-title">${esc(idea.title)}</p>
          <p class="idea-reason">${esc(idea.reason)}</p>
          ${
            answers.length
              ? `<p class="answers"><span class="muted">Answers:</span> ${answers
                  .map((a) => `<span class="chip">${esc(truncate(a.label, 80))} <b>${fmtInt(a.mentions)}</b></span>`)
                  .join(" ")}</p>`
              : ""
          }
        </div></div>`,
        i === 0 ? GAP.tight : 0,
      ),
    );
  });
  return blocks;
}

function questions(r: Report, comments: Map<string, CleanComment>, quoted: Set<string>): Block[] {
  const q = r.topQuestions;
  const head = sectionHead("3", "Repeated questions", "Questions viewers keep asking. Answer the top ones in a pinned comment, the description, or a follow-up video.");
  if (q.length === 0) return [head, emptyNote("No questions came up in these comments.")];
  return [head, rankedTable(q, "Question")!, ...quoteBlocks("Most asked, in viewers' words", q, comments, quoted)];
}

function feedback(r: Report, comments: Map<string, CleanComment>, quoted: Set<string>): Block[] {
  const blocks: Block[] = [
    sectionHead("4", "Viewer feedback", "What viewers praised, and the problems they raised. Complaints are ranked by support, so fix the top ones first."),
    subHead("What viewers liked", GAP.block),
  ];
  blocks.push(rankedTable(r.praise.slice(0, 8), "Praise") ?? emptyNote("No specific praise came up."));
  blocks.push(subHead("What to fix", GAP.section - 10));
  const complaints = rankedTable(r.complaints.slice(0, 8), "Complaint");
  if (complaints) blocks.push(complaints, ...quoteBlocks("Complaints in viewers' words", r.complaints, comments, quoted));
  else blocks.push(emptyNote("No complaints came up."));
  return blocks;
}

function audience(r: Report): Block[] {
  const a = r.audienceProfile;
  const columns = [signalColumn("Beginner signals", a.beginner), signalColumn("Advanced signals", a.advanced), signalColumn("Other signals", a.other)]
    .filter(Boolean)
    .join("");
  return [
    sectionHead("5", "Audience profile", "Who is commenting, how they feel about the content, and the languages they write in."),
    html(
      `<div class="two-col">
        <div><h3>Sentiment</h3>${sentimentBar(r.overview.sentimentPct)}</div>
        <div><h3>Language mix</h3>${languageBars(a.languagesPct)}</div>
      </div>`,
      GAP.block,
    ),
    subHead("Who the viewers are", GAP.section - 10),
    columns ? html(`<div class="signal-grid">${columns}</div>`, GAP.tight) : emptyNote("The comments said little about who the viewers are."),
  ];
}

function perVideo(f: FetchResult, r: Report): Block[] {
  if (f.mode !== "channel" || r.perVideo.length < 2) return [];
  const pct = (n: number, total: number) => (total ? Math.round((n / total) * 100) : 0);
  return [
    sectionHead("6", "Per-video breakdown", "How each analysed video's comments compare."),
    {
      kind: "table",
      space: GAP.block,
      head: `<tr><th>Video</th><th class="num">Comments</th><th class="num">Positive</th><th>Top request</th><th>Top question</th></tr>`,
      rows: r.perVideo.map((v) => {
        const total = v.sentiment.positive + v.sentiment.neutral + v.sentiment.negative;
        return `<tr><td>${esc(truncate(v.title, 70))}</td><td class="num">${fmtInt(v.commentCount)}</td><td class="num">${pct(v.sentiment.positive, total)}%</td><td>${esc(v.topRequest ?? "None")}</td><td>${esc(v.topQuestion ?? "None")}</td></tr>`;
      }),
    },
  ];
}

function about(f: FetchResult, r: Report): Block[] {
  const rm = f.stats.removed;
  const removed = (
    [
      ["short filler", rm.filler],
      ["emoji-only", rm.emojiOnly],
      ["exact duplicates", rm.duplicate],
      ["link spam", rm.linkSpam],
      ["empty", rm.empty],
    ] as [string, number][]
  )
    .filter(([, n]) => n > 0)
    .map(([k, n]) => `${fmtInt(n)} ${k}`)
    .join(", ");
  const facts: [string, string][] = [
    ["Source", `${esc(f.source.title)} (${esc(f.source.subtitle)})`],
    [
      "Comments",
      `${fmtInt(f.stats.fetched)} public comments fetched${f.options.includeReplies ? ", replies included" : ", top-level only"}, most relevant first, up to ${fmtInt(f.options.maxCommentsPerVideo)} per video.`,
    ],
    ["Cleaning", `${fmtInt(f.stats.kept)} kept after removing noise${removed ? ` (${removed})` : ""}. Comments in English, Hindi and Hinglish are all kept.`],
    [
      "Analysis",
      `${esc(r.meta.model)} read the comments in ${plural(r.meta.batches, "batch", "batches")} and extracted requests, questions, praise, complaints and audience signals, each linked to the comments behind it. A second pass merged the same idea across batches and languages.${r.meta.failedBatches ? ` ${plural(r.meta.failedBatches, "batch", "batches")} failed and were skipped.` : ""}`,
    ],
    [
      "Ranking",
      "Done in code, not by the AI. Each item scores the sum of its comments' weights, where weight = 1 + ln(1 + likes) + 0.5 × ln(1 + replies). Mentions and likes are counted directly from the comments.",
    ],
    [
      "Limits",
      "Comments come from the people who chose to comment, sampled by YouTube's relevance order, so they show demand and sentiment among commenters rather than all viewers.",
    ],
    ["Created", `${fmtDate(r.meta.generatedAt)}, from comments fetched ${fmtDate(f.fetchedAt)}.`],
  ];
  return [
    sectionHead(null, "About this report", "How the numbers in this report were produced.", { breakBefore: true }),
    html(`<dl class="facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>`, GAP.block),
  ];
}

/* ------------------------------------------------------------------ */
/* Document                                                            */
/* ------------------------------------------------------------------ */

export function buildPdfDocument(f: FetchResult, r: Report, thumbnailSrc: string | null): PdfDocument {
  const comments = new Map(f.comments.map((c) => [c.id, c]));
  const quoted = new Set<string>();
  const blocks = [
    ...summary(r),
    ...topics(r, comments, quoted),
    ...gaps(f, r, comments, quoted),
    ...questions(r, comments, quoted),
    ...feedback(r, comments, quoted),
    ...audience(r),
    ...perVideo(f, r),
    ...about(f, r),
  ];
  return {
    coverHtml: cover(f, r, thumbnailSrc),
    blocks,
    headerText: truncate(`Audience report: ${oneLine(f.source.title)}`, 95),
    filename: pdfFilename(f.source.title, r.meta.generatedAt),
  };
}

/** "comment-report-<title>-<date>.pdf"; non-Latin titles keep their characters. */
function pdfFilename(title: string, generatedAt: string): string {
  const safe = title
    .replace(/[\\/:*?"<>|#%&{}$!'@`+=\n\r]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60)
    .trim();
  return `comment-report-${safe || "youtube"}-${generatedAt.slice(0, 10)}.pdf`;
}
