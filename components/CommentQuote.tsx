import { fmtDate, fmtInt } from "@/lib/format";
import type { CleanComment } from "@/lib/types";

/** One real comment, quoted as evidence, with a link to it on YouTube. */
export function CommentQuote({ comment }: { comment: CleanComment }) {
  // `lc` opens the video with this comment highlighted at the top.
  const href = `https://www.youtube.com/watch?v=${comment.videoId}&lc=${comment.id}`;
  return (
    <figure className="m-0 border-l-2 border-line-strong py-0.5 pl-4">
      <blockquote className="text-[15px] leading-relaxed break-words whitespace-pre-line text-ink">
        {comment.text.length > 600 ? `${comment.text.slice(0, 600)}…` : comment.text}
      </blockquote>
      <figcaption className="tabular mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
        <span>
          {fmtInt(comment.likeCount)} {comment.likeCount === 1 ? "like" : "likes"}
        </span>
        {comment.replyCount > 0 && (
          <span>
            {fmtInt(comment.replyCount)} {comment.replyCount === 1 ? "reply" : "replies"}
          </span>
        )}
        {comment.isReply && <span>Reply</span>}
        <span>{fmtDate(comment.publishedAt)}</span>
        <a href={href} target="_blank" rel="noreferrer" className="underline decoration-line-strong underline-offset-4 hover:text-ink print:hidden">
          View on YouTube<span className="sr-only"> (opens in a new tab)</span>
        </a>
      </figcaption>
    </figure>
  );
}
