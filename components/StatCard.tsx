interface StatProps {
  label: string;
  /** Omit while the figure is still being calculated; a quiet placeholder shows instead. */
  value?: string;
  note?: string;
}

/**
 * One figure in the stats strip. Rendered as a cell of a shared bordered
 * strip (see StatStrip) rather than as a floating card.
 */
export function StatCard({ label, value, note }: StatProps) {
  return (
    <div className="px-5 py-4">
      <dt className="text-sm text-muted">{label}</dt>
      {value !== undefined ? (
        <dd className="tabular mt-1 text-3xl font-semibold tracking-tight text-ink">{value}</dd>
      ) : (
        <dd className="mt-1 flex h-9 items-center">
          <span className="h-6 w-16 rounded-md bg-line" aria-hidden="true" />
          <span className="sr-only">Waiting for the AI analysis</span>
        </dd>
      )}
      {note && <dd className="mt-0.5 text-sm text-muted">{note}</dd>}
    </div>
  );
}

export function StatStrip({ children }: { children: React.ReactNode }) {
  return (
    // 1px gaps over a grey background draw the dividers between cells at any column count.
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-4 [&>*]:bg-surface">
      {children}
    </dl>
  );
}
