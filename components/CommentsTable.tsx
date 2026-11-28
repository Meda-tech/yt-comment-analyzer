"use client";

import { useId, useMemo, useState } from "react";
import { fmtDate, fmtInt } from "@/lib/format";
import type { CleanComment } from "@/lib/types";

type SortKey = "weight" | "likes" | "newest" | "oldest";

const SORTS: Record<SortKey, { label: string; fn: (a: CleanComment, b: CleanComment) => number }> = {
  weight: { label: "Most weight", fn: (a, b) => b.weight - a.weight },
  likes: { label: "Most likes", fn: (a, b) => b.likeCount - a.likeCount },
  newest: { label: "Newest", fn: (a, b) => b.publishedAt.localeCompare(a.publishedAt) },
  oldest: { label: "Oldest", fn: (a, b) => a.publishedAt.localeCompare(b.publishedAt) },
};

const PAGE = 50;

/** Phase 1 view of the cleaned comments: searchable, sortable, paged. */
export function CommentsTable({ comments }: { comments: CleanComment[] }) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("weight");
  const [shown, setShown] = useState(PAGE);
  const ids = { search: useId(), sort: useId() };

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q ? comments.filter((c) => c.text.toLowerCase().includes(q)) : comments;
    return [...filtered].sort(SORTS[sort].fn);
  }, [comments, query, sort]);

  const visible = rows.slice(0, shown);

  return (
    <div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex-1">
          <label htmlFor={ids.search} className="block text-sm font-medium text-ink">
            Search comments
          </label>
          <input
            id={ids.search}
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setShown(PAGE);
            }}
            placeholder="Words in any language"
            className="mt-1.5 w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-ink placeholder:text-faint"
          />
        </div>
        <div>
          <label htmlFor={ids.sort} className="block text-sm font-medium text-ink">
            Sort by
          </label>
          <select
            id={ids.sort}
            value={sort}
            onChange={(e) => setSort(e.target.value as SortKey)}
            className="mt-1.5 w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-ink sm:w-44"
          >
            {Object.entries(SORTS).map(([key, s]) => (
              <option key={key} value={key}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <p className="tabular mt-4 text-sm text-muted" aria-live="polite">
        Showing {fmtInt(visible.length)} of {fmtInt(rows.length)}
        {query && ` matching “${query}”`}
      </p>

      {rows.length === 0 ? (
        <div className="mt-3 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-muted">
          No comments contain “{query}”. Try a shorter word.
        </div>
      ) : (
        <div className="mt-3 overflow-x-auto rounded-xl border border-line bg-surface">
          <table className="w-full min-w-[640px] border-collapse text-left">
            <caption className="sr-only">Cleaned comments, sorted by {SORTS[sort].label.toLowerCase()}</caption>
            <thead>
              <tr className="border-b border-line text-sm text-muted">
                <th scope="col" className="px-4 py-3 font-medium">
                  Comment
                </th>
                <th scope="col" className="px-4 py-3 text-right font-medium">
                  Likes
                </th>
                <th scope="col" className="px-4 py-3 text-right font-medium">
                  Replies
                </th>
                <th scope="col" className="px-4 py-3 text-right font-medium">
                  <abbr title="1 + ln(1 + likes) + 0.5 × ln(1 + replies)" className="no-underline">
                    Weight
                  </abbr>
                </th>
                <th scope="col" className="px-4 py-3 font-medium whitespace-nowrap">
                  Posted
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {visible.map((c) => (
                <tr key={c.id} className="align-top">
                  <td className="max-w-xl px-4 py-3 text-[15px] leading-relaxed break-words whitespace-pre-line text-ink">
                    {c.isReply && <span className="mr-2 text-sm font-medium text-muted">Reply</span>}
                    {c.text}
                  </td>
                  <td className="tabular px-4 py-3 text-right text-ink">{fmtInt(c.likeCount)}</td>
                  <td className="tabular px-4 py-3 text-right text-ink">{fmtInt(c.replyCount)}</td>
                  <td className="tabular px-4 py-3 text-right text-muted">{c.weight.toFixed(2)}</td>
                  <td className="tabular px-4 py-3 text-sm whitespace-nowrap text-muted">{fmtDate(c.publishedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {shown < rows.length && (
        <div className="mt-4 text-center">
          <button
            type="button"
            onClick={() => setShown((n) => n + PAGE)}
            className="rounded-lg border border-line-strong bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-paper"
          >
            Show {fmtInt(Math.min(PAGE, rows.length - shown))} more
          </button>
        </div>
      )}
    </div>
  );
}
