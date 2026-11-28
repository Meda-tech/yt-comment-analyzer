import { cleanComments } from "@/lib/clean";
import { parseInput } from "@/lib/parse-input";
import { fetchRequestSchema } from "@/lib/schemas";
import type { FetchEvent, FetchResult } from "@/lib/types";
import { fetchVideoComments, getVideos, videoUrl, YouTubeError } from "@/lib/youtube";

/**
 * POST /api/fetch-comments
 * Body: { input: string, options: FetchOptions }
 *
 * Responds with a stream of newline-delimited JSON events (see FetchEvent in
 * lib/types.ts) so the client can show live progress. The last line is
 * either { type: "done", result } or { type: "error", message }.
 *
 * If the client cancels, request.signal aborts and we stop calling YouTube.
 */

// Allow long runs on platforms that honour this (e.g. Vercel). Seconds.
export const maxDuration = 300;

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Request body must be JSON." }, { status: 400 });
  }

  const parsedBody = fetchRequestSchema.safeParse(body);
  if (!parsedBody.success) {
    return Response.json({ error: parsedBody.error.issues[0]?.message ?? "Invalid request." }, { status: 400 });
  }
  const { input, options } = parsedBody.data;

  const target = parseInput(input);
  if (!target) {
    return Response.json(
      {
        error:
          "That doesn't look like a YouTube link. Paste a video URL, a channel URL, an @handle or a channel ID (starts with UC).",
      },
      { status: 400 },
    );
  }

  if (target.kind === "channel") {
    // Channel mode lands in phase 4.
    return Response.json(
      { error: "Channel analysis isn't available yet. Paste a single video link for now." },
      { status: 400 },
    );
  }

  const signal = request.signal;
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: FetchEvent) => {
        if (signal.aborted) return;
        controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      };

      try {
        send({ type: "progress", step: "fetch", message: "Looking up the video…", fraction: 0 });
        const [video] = await getVideos([target.videoId], signal);
        if (!video) {
          throw new YouTubeError("This video could not be found. It may be private or deleted.", 404, "videoNotFound");
        }

        // Estimate the total so the progress bar has something to aim for.
        const expected = Math.max(1, Math.min(options.maxCommentsPerVideo, video.commentCount || options.maxCommentsPerVideo));

        const raw = await fetchVideoComments(video.id, {
          max: options.maxCommentsPerVideo,
          includeReplies: options.includeReplies,
          signal,
          onProgress: (collected) =>
            send({
              type: "progress",
              step: "fetch",
              message: `Fetching comments… ${collected.toLocaleString("en-US")} collected`,
              fraction: Math.min(1, collected / expected),
            }),
        });

        if (raw.length === 0) {
          throw new YouTubeError("This video has no public comments yet.", 200, "noComments");
        }

        send({ type: "progress", step: "clean", message: `Cleaning ${raw.length.toLocaleString("en-US")} comments…` });
        const { comments, stats } = cleanComments(raw);
        send({
          type: "progress",
          step: "clean",
          message: `Kept ${stats.kept.toLocaleString("en-US")} of ${stats.fetched.toLocaleString("en-US")} comments`,
          fraction: 1,
        });

        const result: FetchResult = {
          mode: "video",
          source: {
            title: video.title,
            subtitle: video.channelTitle,
            thumbnail: video.thumbnail,
            url: videoUrl(video.id),
          },
          videos: [video],
          comments,
          stats,
          skipped: [],
          options,
          fetchedAt: new Date().toISOString(),
        };
        send({ type: "done", result });
      } catch (err) {
        if (signal.aborted) return; // client cancelled; nobody is listening
        const message =
          err instanceof YouTubeError
            ? err.message
            : "Something went wrong while talking to YouTube. Check your connection and try again.";
        if (!(err instanceof YouTubeError)) console.error("[fetch-comments]", err);
        send({ type: "error", message });
      } finally {
        try {
          controller.close();
        } catch {
          /* already closed by an abort */
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
