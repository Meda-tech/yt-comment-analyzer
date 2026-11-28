# Comment Intelligence

Paste a YouTube video or channel and get a report of what commenters request, ask, praise and complain about.

Built with Next.js (App Router), TypeScript, Tailwind CSS, the YouTube Data API v3, and either Google Gemini or Anthropic Claude (you pick the model for each analysis). There is no database: results live in React state for the current tab.

## Setup

```bash
npm install
cp .env.example .env.local   # then fill in the keys below
npm run dev                  # http://localhost:3000
```

### Environment variables

| Variable         | Needed from | What it is                                                                      |
| ---------------- | ----------- | ------------------------------------------------------------------------------- |
| `YT_API_KEY`        | Phase 1     | YouTube Data API v3 key, used to read public comments                         |
| `GEMINI_API_KEY`    | Phase 2     | Google Gemini API key. Unlocks the Gemini models in the picker                |
| `GEMINI_MODEL`      | Phase 2     | Optional default Gemini model. Empty uses `gemini-3.5-flash`                  |
| `ANTHROPIC_API_KEY` | Phase 3     | Anthropic Claude API key. Unlocks the Claude models in the picker             |

You need `YT_API_KEY` plus at least one AI key. Models whose key is missing still show in the picker, greyed out.

Put real keys only in `.env.local` (git-ignored). `.env.example` is committed, so keep it blank.

All keys are read only on the server, in route handlers under `app/api/`. They are never sent to the browser.

### Getting a YouTube Data API key

1. Open the [Google Cloud Console](https://console.cloud.google.com/) and create a project (or pick an existing one).
2. Go to **APIs & Services → Library**, search for **YouTube Data API v3**, and click **Enable**.
3. Go to **APIs & Services → Credentials → Create credentials → API key**.
4. Recommended: edit the key and, under **API restrictions**, restrict it to YouTube Data API v3.
5. Paste it into `.env.local` as `YT_API_KEY=...`.

The free quota is 10,000 units per day. Each page of up to 100 comments costs 1 unit, so 500 comments on one video uses about 6 units.

### Getting a Gemini API key

1. Open [Google AI Studio](https://aistudio.google.com/apikey) and sign in.
2. Click **Create API key** and pick a Google Cloud project.
3. Paste it into `.env.local` as `GEMINI_API_KEY=...`.

### Getting a Claude API key

1. Go to the [Claude Console](https://platform.claude.com/) and sign up or sign in.
2. Open **Settings → API keys** and click **Create key**. Give it a name (for example `comment-intelligence`).
3. Copy the key straight away. It starts with `sk-ant-` and is shown only once.
4. Open **Billing** and add credits. The API is prepaid, and without credits every request fails with "credit balance is too low".
5. Paste it into `.env.local` as `ANTHROPIC_API_KEY=sk-ant-...`. The dev server picks up `.env.local` changes on its own; refresh the page and the Claude models in the picker become selectable.

### Choosing a model

Pick the model in the **AI model** menu under the input on the home screen. If an analysis fails (for example a provider's quota runs out), the report page shows the same menu so you can switch and run the analysis again without fetching the comments again. Your last pick is remembered in this browser.

| Model | Good for |
| --- | --- |
| Gemini 3.5 Flash (default) | Fast; Google's free tier works |
| Gemini 3.5 Flash-Lite | Fastest; separate free-tier daily quota from 3.5 Flash |
| Gemini 3.8 Flash | Newest Gemini, often overloaded at peak times |
| Claude Opus 5.5 | Most thorough grouping and summaries |
| Claude Sonnet 5.5 | Faster, still strong |
| Claude Haiku 5.5 | Fastest and cheapest Claude |

On Google's free tier each Gemini model has its own **daily** request quota. When one runs out, the app says so straight away (it doesn't retry for hours); switch model or enable billing on the key's Google Cloud project.

Claude calls use structured outputs (the reply must match the zod schema), `effort: "medium"`, and, on Opus and Sonnet, server-side refusal fallbacks (`fallbacks: "default"`), so a rare safety decline on one batch is re-run on a fallback model instead of failing.

## Download PDF

When the AI report is ready, **Download PDF** in the top bar downloads a designed A4 report, made **entirely in the browser**: nothing runs on the server, so it works the same on Vercel and takes a few seconds.

How it works (`lib/pdf/document.ts`, `lib/client/pdf/`):

1. **Lay out:** the report is built as blocks (headings, tables, quotes, charts) and placed onto real A4-sized pages off-screen. A block that doesn't fit moves to the next page, and tables continue with their header repeated, so no line or row is cut in half.
2. **Capture:** each page is drawn with [html2canvas-pro](https://github.com/yorickshan/html2canvas-pro), using the browser's own text rendering. That's why Hindi conjuncts (श्री, क्ष), Punjabi, Urdu and emoji come out right. PDF libraries that write vector text (jsPDF alone, pdfmake, react-pdf) don't fully shape Indic scripts.
3. **Assemble:** [jsPDF](https://github.com/parallax/jsPDF) puts one page image per A4 page and saves the file.

Trade-off: pages are images (about 2 MB for a typical report), so text in the PDF can't be selected or searched.

The PDF contains:

1. **Cover**: thumbnail, title, channel, report date, comment counts and dates, model used
2. **Summary**: key numbers, numbered key findings, most-requested topics, top video ideas, sentiment
3. **Requested topics**: chart, ranked table with a *Not covered yet* / *Covered* status, and a few quotes
4. **Content gaps and video ideas**: the gaps table, quotes for gaps not shown earlier, and the 10 ideas with the demand each one answers
5. **Repeated questions**: the FAQ table and quotes for the most-asked
6. **Viewer feedback**: praise and complaints tables, with quotes for the top complaints
7. **Audience profile**: sentiment, language mix, beginner / advanced / other signals
8. **About this report**: data scope, cleaning, how ranking works, limits

Only one short quote is shown under each of the top items in the sections that need them, never every comment.

No setup is needed. The two libraries load only when someone clicks Download PDF, so they don't slow down the rest of the app.

## How the analysis works

1. **Fetch and clean** (`/api/fetch-comments`, streamed): comments are fetched, noise is removed, and each comment gets a weight: `1 + ln(1 + likes) + 0.5 × ln(1 + replies)`.
2. **Map** (`/api/analyze`, stage `map`): comments go to the picked AI model in batches of about 300 (never mixing videos). Each batch returns topic requests, questions, complaints, praise, audience signals, sentiment and language counts, each item citing real comment IDs.
3. **Reduce** (stage `reduce`): one call merges similar items across batches and languages ("make video on SEO" = "SEO pe video banao") and marks which topics existing video titles already cover.
4. **Rank in code** (`lib/rank.ts`): each item scores the sum of its evidence comments' weights. The AI never ranks.
5. **Summary** (stage `summary`): one call writes the executive summary and 10 video ideas from the ranked lists.

The browser drives these stages one request at a time, so no request runs long enough to hit a serverless timeout. Every AI reply is validated with zod and retried with backoff on rate limits, overload or invalid JSON. All prompts are in `lib/prompts.ts`.

## Project layout

```
app/
  page.tsx                    home: input, options, progress
  report/page.tsx             report view
  api/fetch-comments/route.ts streams fetch + clean progress as NDJSON
  api/analyze/route.ts        one AI stage per request: map, reduce or summary
  api/models/route.ts         which models the picker can offer (based on which keys are set)
components/                   UI (InputCard, ProgressStepper, RankedList, CommentQuote, charts/, ...)
lib/
  parse-input.ts              detects video URL / channel URL / @handle / channel ID
  youtube.ts                  YouTube Data API calls (server only)
  clean.ts                    removes noise, computes comment weight
  llm.ts                      sends each call to Gemini or Claude, based on the picked model
  gemini.ts                   Gemini client, JSON output, retry with backoff (server only)
  claude.ts                   Claude client, structured outputs, error mapping (server only)
  models.ts                   the model list shown in the picker
  analyze.ts                  map / reduce / summary stages (server only)
  prompts.ts                  every Gemini prompt, in one place to edit
  rank.ts                     batching, ranking by weight, report assembly
  schemas.ts                  zod schemas for requests and Gemini replies
  types.ts                    shared types
```

## Build phases

1. **Video URL → fetch and clean comments → table** (done)
2. **Gemini map-reduce analysis for a single video → report with charts** (done)
3. **Print/PDF export with cover page, plus Claude as a second AI provider** (done)
4. Channel mode with per-video breakdown and content gaps
5. JSON export/import, polish, error handling
