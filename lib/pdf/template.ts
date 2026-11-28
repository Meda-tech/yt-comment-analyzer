import "server-only";
import { fmtCompact, fmtDate, fmtInt } from "../format";
import type { PdfRequest } from "../schemas";

/**
 * The downloadable PDF report, as one self-contained HTML document designed
 * for A4 paper (not the screen page). lib/pdf/render.ts prints it with
 * headless Chrome, which shapes Hindi/Devanagari text correctly.
 *
 * Structure:
 *   Cover → Summary → 1 Requested topics → 2 Content gaps and video ideas →
 *   3 Repeated questions → 4 Viewer feedback → 5 Audience profile →
 *   (6 Per-video breakdown, channels) → About this report
 *
 * Quotes: only one or two short, representative comments under the top
 * items of the sections that need them, never every comment.
 */

type Report = PdfRequest["report"];
type Item = Report["topRequestedTopics"][number];
type Comment = PdfRequest["comments"][number];

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const plural = (n: number, one: string, many = `${one}s`) => `${fmtInt(n)} ${n === 1 ? one : many}`;

/** Trims on a word boundary and adds an ellipsis. */
function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,.;:!?-]+$/, "")}…`;
}

/** One line of text: newlines and runs of spaces collapsed. */
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * Picks up to `n` representative quotes for an item: the heaviest evidence
 * first, skipping one-word comments and near-repeats, trimmed to a line or two.
 */
function pickQuotes(item: Item, comments: Map<string, Comment>, n: number, max = 220): Comment[] {
  const out: Comment[] = [];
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
  // Fall back to the top comment if every quote was very short.
  if (out.length === 0) {
    const first = item.evidenceIds.map((id) => comments.get(id)).find(Boolean);
    if (first) out.push({ ...first, text: truncate(oneLine(first.text), max) });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Building blocks                                                     */
/* ------------------------------------------------------------------ */

function sectionHead(num: string | null, title: string, lede: string) {
  return `<header class="sec-head">
    ${num ? `<span class="sec-num">${num}</span>` : ""}
    <h2>${esc(title)}</h2>
  </header>
  <p class="lede">${lede}</p>`;
}

function empty(text: string) {
  return `<p class="empty">${esc(text)}</p>`;
}

/** Horizontal bars, label on the left; bar length = ranking score, figure = plain mentions. */
function barChart(items: Item[], max = 10) {
  const rows = items.slice(0, max);
  if (rows.length < 3) return "";
  const top = Math.max(...rows.map((r) => r.score), 1);
  return `<div class="bars" role="img" aria-label="Top requests by weighted mentions">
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
  <p class="note">Bar length is weighted mentions (comments with more likes and replies count for more). The figure is the plain number of comments.</p>`;
}

/** Ranked table: rank, label, mentions, likes, and an optional status column. */
function rankedTable(items: Item[], opts: { labelHead: string; status?: (i: Item) => string }) {
  if (items.length === 0) return "";
  return `<table class="ranked">
    <thead><tr>
      <th class="num">#</th><th>${esc(opts.labelHead)}</th>
      <th class="num">Mentions</th><th class="num">Likes</th>
      ${opts.status ? `<th>Status</th>` : ""}
    </tr></thead>
    <tbody>
      ${items
        .map(
          (it, i) => `<tr>
        <td class="num rank">${i + 1}</td>
        <td>${esc(it.label)}</td>
        <td class="num strong">${fmtInt(it.mentions)}</td>
        <td class="num">${fmtInt(it.likes)}</td>
        ${opts.status ? `<td>${opts.status(it)}</td>` : ""}
      </tr>`,
        )
        .join("")}
    </tbody>
  </table>`;
}

/**
 * "In viewers' words": the item label, then one or two real comments.
 * `quoted` holds item IDs already quoted earlier in the document, so the same
 * comments are never shown twice (a requested topic is often also a gap).
 */
function quoteBlock(
  title: string,
  items: Item[],
  comments: Map<string, Comment>,
  perItem: number,
  quoted: Set<string>,
  count = 3,
) {
  const blocks = items
    .filter((it) => !quoted.has(it.id))
    .slice(0, count)
    .map((it) => {
      quoted.add(it.id);
      const quotes = pickQuotes(it, comments, perItem);
      if (quotes.length === 0) return "";
      return `<div class="qgroup">
        <p class="qlabel">${esc(it.label)} <span class="muted">(${plural(it.mentions, "mention")})</span></p>
        ${quotes
          .map(
            (q) => `<blockquote>
          <p>${esc(q.text)}</p>
          <footer>${plural(q.likeCount, "like")}${q.replyCount ? `, ${plural(q.replyCount, "reply", "replies")}` : ""}, ${fmtDate(q.publishedAt)}</footer>
        </blockquote>`,
          )
          .join("")}
      </div>`;
    })
    .filter(Boolean);
  if (blocks.length === 0) return "";
  return `<h3>${esc(title)}</h3><div class="quotes">${blocks.join("")}</div>`;
}

function sentimentBar(p: Report["overview"]["sentimentPct"]) {
  const parts = [
    { key: "Positive", v: p.positive, cls: "pos" },
    { key: "Neutral", v: p.neutral, cls: "neu" },
    { key: "Negative", v: p.negative, cls: "neg" },
  ];
  return `<div class="seg" role="img" aria-label="Sentiment: ${parts.map((x) => `${x.key} ${x.v}%`).join(", ")}">
    ${parts
      .filter((x) => x.v > 0)
      .map((x) => `<div class="seg-part ${x.cls}" style="width:${x.v}%">${x.v >= 8 ? `${x.v}%` : ""}</div>`)
      .join("")}
  </div>
  <div class="legend">
    ${parts.map((x) => `<span><i class="sw ${x.cls}"></i>${x.key} <b>${x.v}%</b></span>`).join("")}
  </div>`;
}

function languageBars(p: Report["audienceProfile"]["languagesPct"]) {
  const rows = [
    { k: "Hinglish", v: p.hinglish },
    { k: "English", v: p.english },
    { k: "Hindi", v: p.hindi },
    { k: "Other", v: p.other },
  ].sort((a, b) => b.v - a.v);
  return `<div class="bars compact">
    ${rows
      .map(
        (r) => `<div class="bar-row">
      <div class="bar-label">${r.k}</div>
      <div class="bar-track"><div class="bar" style="width:${Math.max(1, r.v)}%"></div></div>
      <div class="bar-value">${r.v}%</div>
    </div>`,
      )
      .join("")}
  </div>`;
}

function signalList(title: string, items: Item[]) {
  if (items.length === 0) return "";
  return `<div class="signals">
    <h4>${esc(title)}</h4>
    <ul>${items
      .slice(0, 6)
      .map((s) => `<li>${esc(s.label)} <span class="muted">${plural(s.mentions, "mention")}</span></li>`)
      .join("")}</ul>
  </div>`;
}

/* ------------------------------------------------------------------ */
/* Pages                                                               */
/* ------------------------------------------------------------------ */

function cover(d: PdfRequest) {
  const r = d.report;
  const v = d.mode === "video" ? d.videos[0] : undefined;
  const meta: [string, string][] = [
    ["Report date", fmtDate(r.meta.generatedAt)],
    ["Comments analysed", `${fmtInt(r.overview.analysed)} of ${fmtInt(r.overview.totalFetched)} fetched`],
    ...(r.overview.dateRange
      ? ([["Comments posted", `${fmtDate(r.overview.dateRange.from)} to ${fmtDate(r.overview.dateRange.to)}`]] as [string, string][])
      : []),
    ...(v
      ? ([
          ["Video published", fmtDate(v.publishedAt)],
          ["Views and likes", `${fmtCompact(v.viewCount)} views, ${fmtCompact(v.likeCount)} likes`],
        ] as [string, string][])
      : ([["Videos covered", fmtInt(r.overview.videos)]] as [string, string][])),
    ["Analysed with", r.meta.model],
  ];

  return `<section class="cover">
    <div class="cover-band">
      <p class="brand">Comment Intelligence</p>
      <p class="doc-type">YouTube audience report</p>
    </div>
    <div class="cover-body">
      ${d.source.thumbnail ? `<img class="thumb" src="${esc(d.source.thumbnail)}" alt="" />` : ""}
      <h1>${esc(d.source.title)}</h1>
      <p class="channel">${esc(d.source.subtitle)}</p>
      <dl class="cover-meta">
        ${meta.map(([k, val]) => `<div><dt>${esc(k)}</dt><dd>${esc(val)}</dd></div>`).join("")}
      </dl>
    </div>
  </section>`;
}

function summaryPage(d: PdfRequest) {
  const r = d.report;
  const s = r.overview.sentimentPct;
  const topIdeas = r.videoIdeas.slice(0, 3);
  const topRequests = r.topRequestedTopics.slice(0, 3);

  return `<section class="page">
    ${sectionHead(null, "Summary", "The main findings from the comments, in plain language. The sections that follow give the detail and the evidence.")}
    <div class="stats">
      <div><span class="stat-label">Comments analysed</span><span class="stat-value">${fmtInt(r.overview.analysed)}</span><span class="stat-note">of ${fmtInt(r.overview.totalFetched)} fetched</span></div>
      <div><span class="stat-label">Positive sentiment</span><span class="stat-value">${s.positive}%</span><span class="stat-note">${s.negative}% negative</span></div>
      <div><span class="stat-label">Requested topics</span><span class="stat-value">${fmtInt(r.topRequestedTopics.length)}</span><span class="stat-note">${fmtInt(r.contentGaps.length)} not covered yet</span></div>
      <div><span class="stat-label">Repeated questions</span><span class="stat-value">${fmtInt(r.topQuestions.length)}</span><span class="stat-note">ready-made FAQ</span></div>
    </div>

    ${
      r.executiveSummary.length
        ? `<h3>Key findings</h3><ol class="findings">${r.executiveSummary.map((f) => `<li>${esc(f)}</li>`).join("")}</ol>`
        : ""
    }

    <div class="two-col">
      <div>
        <h3>Most requested</h3>
        ${
          topRequests.length
            ? `<ol class="mini">${topRequests.map((t) => `<li>${esc(t.label)} <span class="muted">${plural(t.mentions, "mention")}</span></li>`).join("")}</ol>`
            : empty("No specific topic requests.")
        }
      </div>
      <div>
        <h3>Make next</h3>
        ${
          topIdeas.length
            ? `<ol class="mini">${topIdeas.map((i) => `<li>${esc(i.title)}</li>`).join("")}</ol>`
            : empty("No video ideas this time.")
        }
      </div>
    </div>

    <h3>Overall sentiment</h3>
    ${sentimentBar(s)}
  </section>`;
}

function topicsSection(d: PdfRequest, comments: Map<string, Comment>, quoted: Set<string>) {
  const t = d.report.topRequestedTopics;
  return `<section class="page new-page">
    ${sectionHead("1", "Requested topics", "What viewers asked you to make a video about, ranked by how many people asked and how much their comments were liked.")}
    ${
      t.length === 0
        ? empty("No one asked for a specific topic in these comments.")
        : `${barChart(t)}
    ${rankedTable(t, {
      labelHead: "Topic",
      status: (i) =>
        (i.coveredByVideoIds?.length ?? 0) === 0
          ? `<span class="tag gap">Not covered yet</span>`
          : `<span class="tag ok">Covered</span>`,
    })}
    ${quoteBlock("In viewers' words", t, comments, 1, quoted, 3)}`
    }
  </section>`;
}

function gapsSection(d: PdfRequest, comments: Map<string, Comment>, quoted: Set<string>) {
  const r = d.report;
  const byId = new Map([...r.topRequestedTopics, ...r.topQuestions].map((i) => [i.id, i]));
  const lede =
    d.mode === "channel"
      ? "Requested topics that none of the analysed videos cover yet, and video ideas built from the demand in the comments."
      : "Requested topics this video doesn't cover, and video ideas built from the demand in the comments.";

  const ideas = r.videoIdeas.length
    ? `<ol class="ideas">${r.videoIdeas
        .map((idea) => {
          const answers = idea.basedOn.map((id) => byId.get(id)).filter((x): x is Item => !!x);
          return `<li>
            <p class="idea-title">${esc(idea.title)}</p>
            <p class="idea-reason">${esc(idea.reason)}</p>
            ${
              answers.length
                ? `<p class="answers"><span class="muted">Answers:</span> ${answers
                    .map((a) => `<span class="chip">${esc(truncate(a.label, 80))} <b>${fmtInt(a.mentions)}</b></span>`)
                    .join(" ")}</p>`
                : ""
            }
          </li>`;
        })
        .join("")}</ol>`
    : empty("No video ideas this time. They are written from the requested topics and questions, so there were too few of either.");

  return `<section class="page">
    ${sectionHead("2", "Content gaps and video ideas", lede)}
    <h3>Content gaps</h3>
    ${
      r.contentGaps.length
        ? `${rankedTable(r.contentGaps, { labelHead: "Topic not covered yet" })}
           ${quoteBlock("More gaps, in viewers' words", r.contentGaps, comments, 1, quoted, 3)}`
        : empty("Every requested topic is already covered by an existing video title.")
    }
    <h3 class="spaced">Video ideas</h3>
    ${ideas}
  </section>`;
}

function questionsSection(d: PdfRequest, comments: Map<string, Comment>, quoted: Set<string>) {
  const q = d.report.topQuestions;
  return `<section class="page">
    ${sectionHead("3", "Repeated questions", "Questions viewers keep asking. Answer the top ones in a pinned comment, the description, or a follow-up video.")}
    ${
      q.length
        ? `${rankedTable(q, { labelHead: "Question" })}
           ${quoteBlock("Most asked, in viewers' words", q, comments, 1, quoted, 3)}`
        : empty("No questions came up in these comments.")
    }
  </section>`;
}

function feedbackSection(d: PdfRequest, comments: Map<string, Comment>, quoted: Set<string>) {
  const r = d.report;
  return `<section class="page">
    ${sectionHead("4", "Viewer feedback", "What viewers praised, and the problems they raised. Complaints are ranked by support, so fix the top ones first.")}
    <h3>What viewers liked</h3>
    ${r.praise.length ? rankedTable(r.praise.slice(0, 8), { labelHead: "Praise" }) : empty("No specific praise came up.")}
    <h3 class="spaced">What to fix</h3>
    ${
      r.complaints.length
        ? `${rankedTable(r.complaints.slice(0, 8), { labelHead: "Complaint" })}
           ${quoteBlock("Complaints in viewers' words", r.complaints, comments, 1, quoted, 3)}`
        : empty("No complaints came up.")
    }
  </section>`;
}

function audienceSection(d: PdfRequest) {
  const r = d.report;
  const a = r.audienceProfile;
  const signals = [signalList("Beginner signals", a.beginner), signalList("Advanced signals", a.advanced), signalList("Other signals", a.other)]
    .filter(Boolean)
    .join("");
  return `<section class="page">
    ${sectionHead("5", "Audience profile", "Who is commenting, how they feel about the content, and the languages they write in.")}
    <div class="two-col">
      <div><h3>Sentiment</h3>${sentimentBar(r.overview.sentimentPct)}</div>
      <div><h3>Language mix</h3>${languageBars(a.languagesPct)}</div>
    </div>
    <h3 class="spaced">Who the viewers are</h3>
    ${signals ? `<div class="signal-grid">${signals}</div>` : empty("The comments said little about who the viewers are.")}
  </section>`;
}

function perVideoSection(d: PdfRequest) {
  const pv = d.report.perVideo;
  if (d.mode !== "channel" || pv.length < 2) return "";
  const pct = (n: number, total: number) => (total ? Math.round((n / total) * 100) : 0);
  return `<section class="page">
    ${sectionHead("6", "Per-video breakdown", "How each analysed video's comments compare.")}
    <table class="ranked">
      <thead><tr><th>Video</th><th class="num">Comments</th><th class="num">Positive</th><th>Top request</th><th>Top question</th></tr></thead>
      <tbody>${pv
        .map((v) => {
          const total = v.sentiment.positive + v.sentiment.neutral + v.sentiment.negative;
          return `<tr><td>${esc(truncate(v.title, 70))}</td><td class="num">${fmtInt(v.commentCount)}</td><td class="num">${pct(v.sentiment.positive, total)}%</td><td>${esc(v.topRequest ?? "None")}</td><td>${esc(v.topQuestion ?? "None")}</td></tr>`;
        })
        .join("")}</tbody>
    </table>
  </section>`;
}

function aboutSection(d: PdfRequest) {
  const r = d.report;
  const rm = d.stats.removed;
  const removed = [
    ["short filler", rm.filler],
    ["emoji-only", rm.emojiOnly],
    ["exact duplicates", rm.duplicate],
    ["link spam", rm.linkSpam],
    ["empty", rm.empty],
  ]
    .filter(([, n]) => (n as number) > 0)
    .map(([k, n]) => `${fmtInt(n as number)} ${k}`)
    .join(", ");

  return `<section class="page new-page about">
    ${sectionHead(null, "About this report", "How the numbers in this report were produced.")}
    <dl class="facts">
      <div><dt>Source</dt><dd>${esc(d.source.title)} (${esc(d.source.subtitle)})</dd></div>
      <div><dt>Comments</dt><dd>${fmtInt(d.stats.fetched)} public comments fetched${d.options.includeReplies ? ", replies included" : ", top-level only"}, most relevant first, up to ${fmtInt(d.options.maxCommentsPerVideo)} per video.</dd></div>
      <div><dt>Cleaning</dt><dd>${fmtInt(d.stats.kept)} kept after removing noise${removed ? ` (${removed})` : ""}. Comments in English, Hindi and Hinglish are all kept.</dd></div>
      <div><dt>Analysis</dt><dd>${esc(r.meta.model)} read the comments in ${plural(r.meta.batches, "batch", "batches")} and extracted requests, questions, praise, complaints and audience signals, each linked to the comments behind it. A second pass merged the same idea across batches and languages.${r.meta.failedBatches ? ` ${plural(r.meta.failedBatches, "batch", "batches")} failed and were skipped.` : ""}</dd></div>
      <div><dt>Ranking</dt><dd>Done in code, not by the AI. Each item scores the sum of its comments' weights, where weight = 1 + ln(1 + likes) + 0.5 × ln(1 + replies). Mentions and likes are counted directly from the comments.</dd></div>
      <div><dt>Limits</dt><dd>Comments come from the people who chose to comment, sampled by YouTube's relevance order, so they show demand and sentiment among commenters rather than all viewers.</dd></div>
      <div><dt>Created</dt><dd>${fmtDate(r.meta.generatedAt)}, from comments fetched ${fmtDate(d.fetchedAt)}.</dd></div>
    </dl>
  </section>`;
}

/* ------------------------------------------------------------------ */
/* Document                                                            */
/* ------------------------------------------------------------------ */

export function buildReportHtml(d: PdfRequest): string {
  const comments = new Map(d.comments.map((c) => [c.id, c]));
  const quoted = new Set<string>();
  // Running header text, made safe for a CSS string.
  const header = `Audience report: ${d.source.title}`.replace(/["\\\n\r]/g, " ");
  const headerCss = truncate(header, 95);

  const body = [
    cover(d),
    summaryPage(d),
    topicsSection(d, comments, quoted),
    gapsSection(d, comments, quoted),
    questionsSection(d, comments, quoted),
    feedbackSection(d, comments, quoted),
    audienceSection(d),
    perVideoSection(d),
    aboutSection(d),
  ].join("\n");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${esc(header)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@400;500;600;700&family=Noto+Sans+Devanagari:wght@400;500;600&family=Noto+Sans+Gurmukhi:wght@400;600&family=Noto+Naskh+Arabic:wght@400;600&family=Noto+Color+Emoji&display=block" rel="stylesheet" />
<style>${css(headerCss)}</style>
</head>
<body>
${body}
</body>
</html>`;
}

/* ------------------------------------------------------------------ */
/* Styles (A4, print only)                                             */
/* ------------------------------------------------------------------ */

function css(header: string) {
  return `
:root {
  --ink: #18211f; --muted: #5a6663; --faint: #8a9491; --line: #e2e6e4; --line-strong: #c9d0cd;
  --paper: #f7f8f6; --accent: #0b6e66; --accent-soft: #e4f1ee; --series: #0a9384;
  --pos: #0a9384; --neu: #aab4b1; --neg: #d4583b;
}
@page {
  size: A4;
  margin: 22mm 18mm 20mm;
  @top-left { content: "${header}"; font: 500 7.5pt 'Instrument Sans', sans-serif; color: #8a9491; }
  @bottom-left { content: "Comment Intelligence"; font: 600 7.5pt 'Instrument Sans', sans-serif; color: #0b6e66; }
  @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 500 7.5pt 'Instrument Sans', sans-serif; color: #8a9491; }
}
@page :first { margin: 0; @top-left { content: none; } @bottom-left { content: none; } @bottom-right { content: none; } }

* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
html, body { margin: 0; padding: 0; background: #fff; }
body {
  /* Serverless Chromium ships few fonts, so every script that shows up in comments is loaded from Google Fonts. */
  font-family: 'Instrument Sans', 'Noto Sans Devanagari', 'Noto Sans Gurmukhi', 'Noto Naskh Arabic', 'Noto Color Emoji', 'Nirmala UI', 'Segoe UI', sans-serif;
  font-size: 9.5pt; line-height: 1.5; color: var(--ink);
  font-variant-numeric: tabular-nums;
}
h1, h2, h3, h4, p, ol, ul, dl, dd, blockquote { margin: 0; }
.muted { color: var(--muted); font-weight: 400; }

/* Cover: full-bleed band, then the source. */
.cover { height: 297mm; display: flex; flex-direction: column; break-after: page; }
.cover-band { background: var(--accent); color: #fff; padding: 22mm 20mm 16mm; }
.brand { font-size: 10pt; font-weight: 600; letter-spacing: 0.01em; opacity: 0.9; }
.doc-type { font-size: 24pt; font-weight: 600; letter-spacing: -0.01em; margin-top: 4mm; }
.cover-body { padding: 14mm 20mm 18mm; display: flex; flex-direction: column; flex: 1; }
.thumb { width: 118mm; aspect-ratio: 16 / 9; object-fit: cover; border-radius: 3mm; border: 0.3mm solid var(--line); background: var(--paper); }
.cover h1 { font-size: 21pt; line-height: 1.2; font-weight: 600; letter-spacing: -0.01em; margin-top: 10mm; max-width: 160mm; }
.channel { font-size: 11pt; color: var(--muted); margin-top: 3mm; }
.cover-meta { margin-top: auto; border-top: 0.3mm solid var(--line); display: grid; grid-template-columns: 1fr 1fr; column-gap: 10mm; }
.cover-meta div { padding: 3mm 0; border-bottom: 0.3mm solid var(--line); }
.cover-meta dt { font-size: 7.5pt; color: var(--muted); }
.cover-meta dd { font-size: 10pt; font-weight: 500; margin-top: 0.5mm; }

/* Sections: the summary and the appendix start their own page; the numbered
   sections flow on, so a short overflow never leaves a near-empty page. */
.page { margin-top: 14mm; }
.page.new-page { break-before: page; margin-top: 0; }
.cover + .page { break-before: auto; margin-top: 0; }
.sec-head, .lede { break-after: avoid; }
.sec-head { display: flex; align-items: baseline; gap: 3mm; padding-bottom: 2.5mm; border-bottom: 0.5mm solid var(--accent); }
.sec-num { font-size: 18pt; font-weight: 600; color: var(--accent); }
h2 { font-size: 18pt; font-weight: 600; letter-spacing: -0.01em; line-height: 1.2; }
.lede { color: var(--muted); font-size: 10pt; margin-top: 3mm; max-width: 150mm; }
h3 { font-size: 11pt; font-weight: 600; margin-top: 8mm; margin-bottom: 3mm; break-after: avoid; }
h3.spaced { margin-top: 11mm; }
h4 { font-size: 9.5pt; font-weight: 600; margin-bottom: 1.5mm; }
.empty { color: var(--muted); font-style: italic; margin-top: 3mm; }
.note { font-size: 7.5pt; color: var(--muted); margin-top: 2mm; }

/* Summary stats */
.stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 0.3mm; background: var(--line); border: 0.3mm solid var(--line); border-radius: 2.5mm; overflow: hidden; margin-top: 7mm; }
.stats > div { background: #fff; padding: 4mm; display: flex; flex-direction: column; }
.stat-label { font-size: 7.5pt; color: var(--muted); }
.stat-value { font-size: 19pt; font-weight: 600; line-height: 1.15; margin-top: 1mm; }
.stat-note { font-size: 7.5pt; color: var(--muted); margin-top: 0.5mm; }

.findings { padding: 0; list-style: none; counter-reset: f; background: var(--accent-soft); border-radius: 2.5mm; padding: 5mm 6mm; }
.findings li { counter-increment: f; position: relative; padding-left: 8mm; margin: 0 0 2.5mm; break-inside: avoid; }
.findings li:last-child { margin-bottom: 0; }
.findings li::before { content: counter(f); position: absolute; left: 0; top: 0; font-weight: 600; color: var(--accent); }

.two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 10mm; }
.mini { padding-left: 5mm; }
.mini li { margin-bottom: 1.5mm; }

/* Bars */
.bars { margin-top: 6mm; }
.bar-row { display: grid; grid-template-columns: 62mm 1fr 10mm; align-items: center; gap: 3mm; padding: 1.2mm 0; break-inside: avoid; }
.bars.compact .bar-row { grid-template-columns: 18mm 1fr 10mm; }
.bar-label { font-size: 8.5pt; line-height: 1.3; }
.bar-track { height: 3.2mm; }
.bar { height: 100%; background: var(--series); border-radius: 0 1mm 1mm 0; }
.bar-value { font-size: 8.5pt; color: var(--muted); }

/* Sentiment segmented bar */
.seg { display: flex; gap: 0.6mm; height: 7mm; border-radius: 1.5mm; overflow: hidden; }
.seg-part { display: flex; align-items: center; justify-content: center; font-size: 7.5pt; font-weight: 600; color: #fff; }
.seg-part.neu { color: var(--ink); }
.pos { background: var(--pos); } .neu { background: var(--neu); } .neg { background: var(--neg); }
.legend { display: flex; gap: 6mm; margin-top: 2.5mm; font-size: 8.5pt; color: var(--muted); }
.legend b { color: var(--ink); font-weight: 600; }
.sw { display: inline-block; width: 2.6mm; height: 2.6mm; border-radius: 0.6mm; margin-right: 1.5mm; vertical-align: -0.3mm; }

/* Tables */
table.ranked { width: 100%; border-collapse: collapse; margin-top: 5mm; font-size: 9pt; }
.ranked thead { display: table-header-group; }
.ranked th { text-align: left; font-size: 7.5pt; font-weight: 500; color: var(--muted); padding: 1.8mm 2mm; border-bottom: 0.4mm solid var(--line-strong); }
.ranked td { padding: 2.2mm 2mm; border-bottom: 0.3mm solid var(--line); vertical-align: top; }
.ranked tr { break-inside: avoid; }
.ranked .num { text-align: right; white-space: nowrap; width: 1%; }
.ranked .rank { color: var(--faint); font-weight: 600; text-align: left; }
.ranked .strong { font-weight: 600; }
.tag { display: inline-block; font-size: 7.5pt; font-weight: 600; padding: 0.4mm 2mm; border-radius: 1mm; white-space: nowrap; }
.tag.gap { background: var(--accent-soft); color: var(--accent); }
.tag.ok { background: var(--paper); color: var(--muted); }

/* Quotes */
.quotes { display: grid; gap: 4mm; }
.qgroup { break-inside: avoid; }
.qlabel { font-weight: 600; font-size: 9pt; margin-bottom: 1.5mm; }
blockquote { border-left: 0.8mm solid var(--accent); background: var(--paper); padding: 2.5mm 4mm; border-radius: 0 1.5mm 1.5mm 0; margin-bottom: 1.5mm; }
blockquote p { font-size: 9pt; }
blockquote footer { font-size: 7.5pt; color: var(--muted); margin-top: 1mm; }

/* Video ideas */
.ideas { padding: 0; list-style: none; counter-reset: i; }
.ideas li { counter-increment: i; position: relative; padding: 3mm 0 3mm 9mm; border-bottom: 0.3mm solid var(--line); break-inside: avoid; }
.ideas li::before { content: counter(i); position: absolute; left: 0; top: 3mm; font-weight: 600; color: var(--faint); }
.idea-title { font-weight: 600; font-size: 10pt; }
.idea-reason { color: var(--muted); margin-top: 0.8mm; }
.answers { margin-top: 1.8mm; font-size: 8pt; line-height: 1.9; }
.chip { display: inline-block; border: 0.3mm solid var(--line-strong); border-radius: 1mm; padding: 0 1.8mm; margin-right: 1mm; line-height: 1.6; }
.chip b { color: var(--muted); font-weight: 500; margin-left: 0.8mm; }

/* Audience signals */
.signal-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6mm; break-inside: avoid; }
.signals { break-inside: avoid; }
.signals ul { padding-left: 4mm; font-size: 9pt; }
.signals li { margin-bottom: 1.5mm; break-inside: avoid; }

/* About */
.facts { margin-top: 6mm; }
.facts div { display: grid; grid-template-columns: 28mm 1fr; gap: 4mm; padding: 3mm 0; border-bottom: 0.3mm solid var(--line); break-inside: avoid; }
.facts dt { color: var(--muted); font-size: 8.5pt; }
.facts dd { font-size: 9pt; }
`;
}
