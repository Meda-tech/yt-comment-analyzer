import type { PdfRequest } from "@/lib/schemas";
import type { FetchResult, Report } from "@/lib/types";

/** How many top evidence comments per item are sent, so the PDF can pick good quotes. */
const QUOTE_CANDIDATES = 8;

/**
 * Builds the /api/pdf body: the report plus only the comments the PDF might
 * quote (the top evidence of each listed item), not every comment.
 */
export function buildPdfRequest(fetched: FetchResult, report: Report): PdfRequest {
  const lists = [report.topRequestedTopics, report.topQuestions, report.contentGaps, report.complaints, report.praise];
  const ids = new Set(lists.flatMap((list) => list.flatMap((item) => item.evidenceIds.slice(0, QUOTE_CANDIDATES))));
  const comments = fetched.comments
    .filter((c) => ids.has(c.id))
    .map(({ id, videoId, text, likeCount, replyCount, publishedAt, weight }) => ({
      id,
      videoId,
      text,
      likeCount,
      replyCount,
      publishedAt,
      weight,
    }));

  return {
    mode: fetched.mode,
    source: fetched.source,
    videos: fetched.videos.map(({ id, title, channelTitle, publishedAt, viewCount, likeCount, commentCount }) => ({
      id,
      title,
      channelTitle,
      publishedAt,
      viewCount,
      likeCount,
      commentCount,
    })),
    stats: fetched.stats,
    options: fetched.options,
    fetchedAt: fetched.fetchedAt,
    report,
    comments,
  };
}

/** Asks the server for the designed PDF and saves it as a file. */
export async function downloadReportPdf(fetched: FetchResult, report: Report): Promise<void> {
  const res = await fetch("/api/pdf", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(buildPdfRequest(fetched, report)),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(data?.error ?? `The PDF couldn't be created (${res.status}).`);
  }

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filenameFrom(res.headers.get("Content-Disposition")) ?? "comment-report.pdf";
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Give the browser a moment to start the download before freeing the blob.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function filenameFrom(header: string | null): string | null {
  if (!header) return null;
  const utf8 = header.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf8) return decodeURIComponent(utf8[1]);
  return header.match(/filename="([^"]+)"/i)?.[1] ?? null;
}
