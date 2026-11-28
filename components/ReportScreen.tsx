"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
import { fmtCompact, fmtDate, fmtInt } from "@/lib/format";
import type { CleanComment, FetchResult, RankedItem, Report } from "@/lib/types";
import { useAnalysis, type AnalysisStatus } from "./AnalysisProvider";
import { AnalysisStatusBar } from "./AnalysisStatusBar";
import { LanguageChart } from "./charts/LanguageChart";
import { SentimentDonut } from "./charts/SentimentDonut";
import { TopicsChart } from "./charts/TopicsChart";
import { CommentsTable } from "./CommentsTable";
import { ModelSelect } from "./ModelSelect";
import { makeReportPdf } from "@/lib/client/pdf/make-pdf";
import { RankedList } from "./RankedList";
import { StatCard, StatStrip } from "./StatCard";

/**
 * The report. Section order follows the brief:
 * Requested Topics → Repeated Questions → Content Gaps & Video Ideas →
 * Praise → Complaints → Audience Profile → Per-Video Breakdown (channels).
 */
export function ReportScreen() {
  const router = useRouter();
  const { fetched, report, analysis, warnings, retryAnalysis, reset } = useAnalysis();
  const comments = useMemo(() => new Map((fetched?.comments ?? []).map((c) => [c.id, c])), [fetched]);

  // Progress message while a PDF is being made in the browser; null when idle.
  const [pdfProgress, setPdfProgress] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);

  async function downloadPdf(data: FetchResult, rep: Report) {
    setPdfProgress("Preparing PDF…");
    setPdfError(null);
    try {
      await makeReportPdf(data, rep, setPdfProgress);
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setPdfProgress(null);
    }
  }

  function newAnalysis() {
    reset();
    router.push("/");
  }

  if (!fetched) return <EmptyReport />;
  const r = report;

  return (
    <>
      <header className="sticky top-0 z-20 border-b border-line bg-paper/90 backdrop-blur print:hidden">
        <TopBar onNew={newAnalysis} onPdf={r ? () => void downloadPdf(fetched, r) : null} pdf={pdfProgress} />
        {pdfError && (
          <div role="alert" className="border-t border-line bg-danger-soft">
            <p className="mx-auto w-full max-w-4xl px-4 py-2.5 text-sm text-danger sm:px-6">
              <span className="font-semibold">PDF not created.</span> {pdfError}{" "}
              <button type="button" onClick={() => setPdfError(null)} className="font-medium underline underline-offset-4">
                Dismiss
              </button>
            </p>
          </div>
        )}
        <AnalysisStatusBar />
      </header>
      <main className="mx-auto w-full max-w-4xl px-4 pt-8 pb-24 sm:px-6">
        <SourceHeader result={fetched} />

        {/* Comment figures show immediately; AI figures fill in when the analysis lands. */}
        <section aria-labelledby="stats-heading" className="mt-8 print:mt-0">
          <h2 id="stats-heading" className="sr-only">
            Key numbers
          </h2>
          <StatStrip>
            <StatCard
              label={r ? "Comments analysed" : "Comments kept"}
              value={fmtInt(r ? r.overview.analysed : fetched.stats.kept)}
              note={`of ${fmtInt(fetched.stats.fetched)} fetched`}
            />
            <StatCard
              label="Positive"
              value={r ? `${r.overview.sentimentPct.positive}%` : undefined}
              note={r ? `${r.overview.sentimentPct.negative}% negative` : "after analysis"}
            />
            <StatCard
              label="Requests found"
              value={r ? fmtInt(r.topRequestedTopics.length) : undefined}
              note={r ? "distinct topics" : "after analysis"}
            />
            <StatCard
              label={fetched.videos.length === 1 ? "Video" : "Videos"}
              value={fmtInt(fetched.videos.length)}
              note={dateRangeText(fetched.comments)}
            />
          </StatStrip>
        </section>

        {warnings.length > 0 && (
          <div role="status" className="mt-6 rounded-xl border border-line-strong bg-surface px-4 py-3 text-sm text-muted">
            {warnings.map((w) => (
              <p key={w}>{w}</p>
            ))}
          </div>
        )}

        {r ? (
          <ReportSections report={r} mode={fetched.mode} comments={comments} />
        ) : (
          <AnalysisPlaceholder status={analysis} onRun={retryAnalysis} />
        )}

        <CommentsSection comments={fetched.comments} openInitially={!r} />

        {r && (
          <footer className="mt-16 border-t border-line pt-6 text-sm text-muted">
            Analysed with {r.meta.model} on {fmtDate(r.meta.generatedAt)}. The AI extracted and grouped the items; the
            rankings, counts and likes are calculated directly from the comments.
            {r.meta.failedBatches > 0 && ` ${r.meta.failedBatches} of ${r.meta.batches} batches were skipped after errors.`}
          </footer>
        )}
      </main>
    </>
  );
}

/** Where the AI sections will appear, while they are still being written. */
function AnalysisPlaceholder({ status, onRun }: { status: AnalysisStatus; onRun: () => void }) {
  const stopped = status === "error" || status === "cancelled";
  return (
    <section
      id="run-again"
      aria-label="AI report"
      className="mt-10 scroll-mt-32 rounded-2xl border border-dashed border-line-strong px-5 py-6 sm:px-7"
    >
      <h2 className="text-lg font-semibold tracking-tight text-ink">
        {stopped ? "The AI report isn't available" : "The AI report is being written"}
      </h2>
      <p className="mt-1.5 max-w-prose text-pretty text-muted">
        {stopped
          ? "The comments below are complete. Run the analysis again to get the summary, requested topics, questions, content gaps, video ideas, praise, complaints and audience profile."
          : "The summary, requested topics, questions, content gaps, video ideas, praise, complaints and audience profile will appear here. You can browse the comments below in the meantime."}
      </p>
      {stopped && (
        <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
          {/* Switching model here is the quickest fix when one provider is out of quota. */}
          <ModelSelect />
          <button
            type="button"
            onClick={onRun}
            className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-hover"
          >
            Run the analysis again
          </button>
        </div>
      )}
    </section>
  );
}

/** The comments table. Open while waiting for the AI; collapsible afterwards. */
function CommentsSection({ comments, openInitially }: { comments: CleanComment[]; openInitially: boolean }) {
  // Initial value only: the reader's own open/closed choice is never overridden later.
  const [open, setOpen] = useState(openInitially);
  return (
    <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)} className="mt-16 print:hidden">
      <summary className="cursor-pointer text-lg font-semibold tracking-tight text-ink marker:text-faint">
        All comments
        <span className="ml-2 text-base font-normal text-muted">({fmtInt(comments.length)} after cleaning)</span>
      </summary>
      <div className="mt-6">
        <CommentsTable comments={comments} />
      </div>
    </details>
  );
}

/** Everything the AI produced, in the order the brief asks for. */
function ReportSections({
  report: r,
  mode,
  comments,
}: {
  report: Report;
  mode: FetchResult["mode"];
  comments: Map<string, CleanComment>;
}) {
  return (
    <>
      {r.executiveSummary.length > 0 && (
        <section aria-labelledby="summary-heading" className="mt-10 rounded-2xl bg-accent-soft px-5 py-6 sm:px-7">
          <h2 id="summary-heading" className="text-lg font-semibold tracking-tight text-ink">
            Summary
          </h2>
          <ul className="mt-3 space-y-2.5">
            {r.executiveSummary.map((s) => (
              <li key={s} className="flex gap-3 leading-relaxed text-pretty text-ink">
                <span aria-hidden="true" className="mt-2.5 size-1.5 shrink-0 rounded-full bg-accent" />
                {s}
              </li>
            ))}
          </ul>
        </section>
      )}

      <Section
        id="topics"
        title="Requested topics"
        description="What viewers ask you to make a video about, ranked by how many people asked and how much their comments were liked."
      >
        {/* One or two bars say nothing a list doesn't; chart only from three topics up. */}
        {r.topRequestedTopics.length >= 3 && (
          <div className="mb-6 rounded-xl border border-line bg-surface p-4 sm:p-5">
            <TopicsChart items={r.topRequestedTopics} />
          </div>
        )}
        <RankedList
          items={r.topRequestedTopics}
          comments={comments}
          emptyText="No one asked for a specific topic in these comments."
        />
      </Section>

      <Section
        id="questions"
        title="Repeated questions"
        description="Questions viewers keep asking. Answer them in a pinned comment, the description, or a follow-up video."
      >
        <RankedList items={r.topQuestions} comments={comments} emptyText="No questions came up in these comments." />
      </Section>

      <Section
        id="ideas"
        title="Content gaps and video ideas"
        description={
          mode === "channel"
            ? "Requested topics that none of the analysed videos cover yet, and ideas built from them."
            : "Requested topics this video doesn't cover, and ideas built from what viewers asked for."
        }
      >
        <h3 className="text-base font-semibold text-ink">Content gaps</h3>
        <div className="mt-3">
          <RankedList
            items={r.contentGaps}
            comments={comments}
            examples={2}
            emptyText="Every requested topic is already covered by an existing video title."
          />
        </div>
        <h3 className="mt-10 text-base font-semibold text-ink">Video ideas</h3>
        <VideoIdeas report={r} />
      </Section>

      <Section id="praise" title="Praise" description="What viewers specifically liked. Keep doing these.">
        <RankedList items={r.praise} comments={comments} emptyText="No specific praise came up." />
      </Section>

      <Section id="complaints" title="Complaints" description="Problems viewers raised, most-supported first.">
        <RankedList items={r.complaints} comments={comments} emptyText="No complaints came up. Nice." />
      </Section>

      <Section id="audience" title="Audience profile" description="Who is commenting, how they feel, and how they write.">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-line bg-surface p-5">
            <h3 className="text-sm font-medium text-muted">Sentiment</h3>
            <div className="mt-4">
              <SentimentDonut pct={r.overview.sentimentPct} />
            </div>
          </div>
          <div className="rounded-xl border border-line bg-surface p-5">
            <h3 className="text-sm font-medium text-muted">Language mix</h3>
            <div className="mt-4">
              <LanguageChart pct={r.audienceProfile.languagesPct} />
            </div>
          </div>
        </div>
        <SignalGroup title="Beginner signals" items={r.audienceProfile.beginner} comments={comments} />
        <SignalGroup title="Advanced signals" items={r.audienceProfile.advanced} comments={comments} />
        <SignalGroup title="Other signals" items={r.audienceProfile.other} comments={comments} />
      </Section>
    </>
  );
}

/** "comments 3 Jun 2024 to 10 Nov 2026", from the comments themselves. */
function dateRangeText(comments: CleanComment[]): string | undefined {
  if (comments.length === 0) return undefined;
  const dates = comments.map((c) => c.publishedAt).sort(); // ISO strings sort by time
  const from = fmtDate(dates[0]);
  const to = fmtDate(dates[dates.length - 1]);
  return from === to ? `comments from ${from}` : `comments ${from} to ${to}`;
}


function Section({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="mt-16 scroll-mt-20">
      <h2 id={`${id}-heading`} className="text-2xl font-semibold tracking-tight text-ink">
        {title}
      </h2>
      <p className="mt-1.5 max-w-prose text-pretty text-muted">{description}</p>
      <div className="mt-6">{children}</div>
    </section>
  );
}

function SignalGroup({
  title,
  items,
  comments,
}: {
  title: string;
  items: RankedItem[];
  comments: Map<string, CleanComment>;
}) {
  if (items.length === 0) return null;
  return (
    <div className="mt-8">
      <h3 className="text-base font-semibold text-ink">{title}</h3>
      <div className="mt-3">
        <RankedList items={items} comments={comments} examples={2} emptyText="" />
      </div>
    </div>
  );
}

function VideoIdeas({ report }: { report: Report }) {
  const byId = new Map([...report.topRequestedTopics, ...report.topQuestions].map((i) => [i.id, i]));
  if (report.videoIdeas.length === 0) {
    return (
      <p className="mt-3 rounded-xl border border-dashed border-line-strong px-5 py-6 text-muted">
        No video ideas this time. They are written from the requested topics and questions, so this usually means
        there were too few of either.
      </p>
    );
  }
  return (
    <ol className="mt-3 divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
      {report.videoIdeas.map((idea, i) => (
        <li key={idea.title} className="flex gap-3 px-4 py-4 sm:gap-4 sm:px-5">
          <span className="tabular w-6 shrink-0 pt-px text-right text-sm font-semibold text-faint" aria-hidden="true">
            {i + 1}
          </span>
          <div className="min-w-0">
            <p className="font-semibold text-pretty text-ink">{idea.title}</p>
            <p className="mt-0.5 text-pretty text-muted">{idea.reason}</p>
            {idea.basedOn.length > 0 && (
              <div className="mt-2 flex items-baseline gap-2 text-sm">
                <span className="shrink-0 text-muted">Answers</span>
                <span className="flex flex-wrap gap-1.5">
                {idea.basedOn.map((id) => {
                  const item = byId.get(id);
                  if (!item) return null;
                  return (
                    <a
                      key={id}
                      href={`#${id}`}
                      className="rounded-md bg-paper px-2 py-0.5 text-ink ring-1 ring-line hover:ring-line-strong"
                    >
                      {item.label}
                      <span className="tabular ml-1.5 text-muted">{fmtInt(item.mentions)}</span>
                    </a>
                  );
                })}
                </span>
              </div>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}

function TopBar({
  onNew,
  onPdf,
  pdf,
}: {
  onNew: () => void;
  onPdf: (() => void) | null;
  /** Progress message while the PDF is being made; null when idle. */
  pdf: string | null;
}) {
  const working = pdf !== null;
  return (
    <div className="mx-auto flex h-14 w-full max-w-4xl items-center justify-between gap-3 px-4 sm:px-6">
      <Link href="/" className="font-semibold tracking-tight text-ink">
        Comment Intelligence
      </Link>
      <div className="flex items-center gap-2">
        {/* Builds a designed PDF in the browser and downloads it as a file. */}
        <button
          type="button"
          onClick={onPdf ?? undefined}
          disabled={!onPdf || working}
          aria-busy={working || undefined}
          title={onPdf ? undefined : "Available when the AI report is ready"}
          className="rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-sm font-semibold text-ink hover:bg-paper disabled:cursor-not-allowed disabled:text-faint"
        >
          {working ? (
            <span aria-live="polite">{pdf}</span>
          ) : (
            <>
              <span className="sm:hidden">PDF</span>
              <span className="hidden sm:inline">Download PDF</span>
            </>
          )}
        </button>
        <button
          type="button"
          onClick={onNew}
          className="rounded-lg bg-accent px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-accent-hover"
        >
          New analysis
        </button>
      </div>
    </div>
  );
}

function SourceHeader({ result }: { result: FetchResult }) {
  const v = result.mode === "video" ? result.videos[0] : undefined;
  return (
    <section aria-label="Analysed video" className="flex flex-col gap-5 sm:flex-row sm:items-center print:hidden">
      {result.source.thumbnail && (
        <a href={result.source.url} target="_blank" rel="noreferrer" className="shrink-0 sm:w-60">
          <Image
            src={result.source.thumbnail}
            alt=""
            width={480}
            height={270}
            className="aspect-video w-full rounded-xl border border-line object-cover"
            priority
          />
          <span className="sr-only">Open on YouTube (new tab)</span>
        </a>
      )}
      <div className="min-w-0">
        <p className="text-sm text-muted">{result.source.subtitle}</p>
        <h1 className="mt-1 text-2xl leading-snug font-semibold tracking-tight text-balance text-ink sm:text-3xl">
          {result.source.title}
        </h1>
        {v && (
          <dl className="tabular mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
            <div className="flex gap-1">
              <dt>Views</dt>
              <dd className="font-medium text-ink">{fmtCompact(v.viewCount)}</dd>
            </div>
            <div className="flex gap-1">
              <dt>Likes</dt>
              <dd className="font-medium text-ink">{fmtCompact(v.likeCount)}</dd>
            </div>
            <div className="flex gap-1">
              <dt>Comments</dt>
              <dd className="font-medium text-ink">{fmtCompact(v.commentCount)}</dd>
            </div>
            <div className="flex gap-1">
              <dt>Published</dt>
              <dd className="font-medium text-ink">{fmtDate(v.publishedAt)}</dd>
            </div>
          </dl>
        )}
      </div>
    </section>
  );
}

function EmptyReport() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-4 text-center">
      <h1 className="text-2xl font-semibold tracking-tight text-ink">No report open</h1>
      <p className="mt-2 text-muted">
        Reports live in this browser tab only, so they clear when the page reloads. Start a new analysis to see one
        here.
      </p>
      <Link href="/" className="mt-6 rounded-xl bg-accent px-5 py-2.5 font-semibold text-white hover:bg-accent-hover">
        Start an analysis
      </Link>
    </main>
  );
}
