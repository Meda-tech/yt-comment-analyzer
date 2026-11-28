"use client";

import { useId, useState } from "react";
import { fmtInt } from "@/lib/format";
import type { CleanComment, RankedItem } from "@/lib/types";
import { CommentQuote } from "./CommentQuote";

interface Props {
  items: RankedItem[];
  comments: Map<string, CleanComment>;
  /** Shown when the list is empty. */
  emptyText: string;
  /** How many example comments to show when a row is expanded. */
  examples?: number;
}

/**
 * A ranked list: rank, label, mention count and likes, with the top real
 * comments behind each item one click away. Rank order comes from code
 * (sum of comment weights), never from the AI.
 */
export function RankedList({ items, comments, emptyText, examples = 3 }: Props) {
  if (items.length === 0) {
    return <p className="rounded-xl border border-dashed border-line-strong px-5 py-6 text-muted">{emptyText}</p>;
  }
  return (
    <ol className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
      {items.map((item, i) => (
        <Row key={item.id} item={item} rank={i + 1} comments={comments} examples={examples} />
      ))}
    </ol>
  );
}

function Row({
  item,
  rank,
  comments,
  examples,
}: {
  item: RankedItem;
  rank: number;
  comments: Map<string, CleanComment>;
  examples: number;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const quotes = item.evidenceIds
    .slice(0, examples)
    .map((id) => comments.get(id))
    .filter((c): c is CleanComment => !!c);

  return (
    <li id={item.id} className="scroll-mt-20 px-4 py-3.5 sm:px-5">
      <div className="flex gap-3 sm:gap-4">
        <span className="tabular w-6 shrink-0 pt-px text-right text-sm font-semibold text-faint" aria-hidden="true">
          {rank}
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-medium text-pretty text-ink">
            <span className="sr-only">Rank {rank}: </span>
            {item.label}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
            <span className="tabular">
              <span className="font-semibold text-ink">{fmtInt(item.mentions)}</span>{" "}
              {item.mentions === 1 ? "mention" : "mentions"}
            </span>
            <span className="tabular">
              <span className="font-semibold text-ink">{fmtInt(item.likes)}</span> {item.likes === 1 ? "like" : "likes"}
            </span>
            {quotes.length > 0 && (
              <button
                type="button"
                aria-expanded={open}
                aria-controls={panelId}
                onClick={() => setOpen((v) => !v)}
                className="inline-flex items-center gap-1 font-medium text-accent hover:text-accent-hover print:hidden"
              >
                {open ? "Hide examples" : `Show ${quotes.length === 1 ? "example" : `${quotes.length} examples`}`}
                <svg aria-hidden="true" viewBox="0 0 16 16" className={`size-3.5 ${open ? "rotate-180" : ""}`}>
                  <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
                </svg>
              </button>
            )}
          </div>
          {/* Always in the DOM so print (phase 3) can show examples; hidden on screen until opened. */}
          <div id={panelId} className={`mt-3 space-y-5 ${open ? "" : "hidden print:block"}`}>
            {quotes.map((c) => (
              <CommentQuote key={c.id} comment={c} />
            ))}
          </div>
        </div>
      </div>
    </li>
  );
}
