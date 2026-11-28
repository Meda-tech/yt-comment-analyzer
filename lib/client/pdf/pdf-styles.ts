/**
 * Styles for the PDF pages, scoped under .pdfdoc so they can't affect the
 * app and the app's Tailwind reset can't affect them (lists, headings and
 * images are restated explicitly).
 *
 * Sizes are CSS px at 96 dpi: an A4 page is 794 × 1123 px.
 * No letter-spacing anywhere: the page capture draws spaced text letter by
 * letter, which would break up Hindi (Devanagari) conjuncts.
 */

export const PAGE = {
  width: 794,
  height: 1123,
  bodyTop: 80,
  bodyBottom: 70,
  side: 68,
} as const;

export const PDF_CSS = `
.pdfdoc-host { position: fixed; top: 0; left: -12000px; width: ${PAGE.width}px; z-index: -1; pointer-events: none; }
.pdfdoc {
  --ink: #18211f; --muted: #5a6663; --faint: #8a9491; --line: #e2e6e4; --line-strong: #c9d0cd;
  --paper: #f7f8f6; --accent: #0b6e66; --accent-soft: #e4f1ee; --series: #0a9384;
  --pos: #0a9384; --neu: #aab4b1; --neg: #d4583b;
  font-family: var(--font-instrument), var(--font-devanagari), 'Nirmala UI', 'Segoe UI', 'Noto Sans Gurmukhi', 'Noto Naskh Arabic', 'Segoe UI Emoji', 'Apple Color Emoji', 'Noto Color Emoji', sans-serif;
  font-size: 12.5px; line-height: 1.5; color: var(--ink); text-align: left;
  /* The capture draws text on a canvas, which ignores OpenType features; turn off the
     app's (inherited from body) so measured and drawn text widths match. */
  font-feature-settings: normal; font-variant-numeric: normal; font-kerning: normal;
}
.pdfdoc *, .pdfdoc *::before, .pdfdoc *::after { box-sizing: border-box; letter-spacing: normal; font-feature-settings: normal; font-variant-numeric: normal; }
.pdfdoc h1, .pdfdoc h2, .pdfdoc h3, .pdfdoc h4, .pdfdoc p, .pdfdoc dl, .pdfdoc dd, .pdfdoc dt, .pdfdoc blockquote, .pdfdoc ol, .pdfdoc ul { margin: 0; padding: 0; }
.pdfdoc .muted { color: var(--muted); font-weight: 400; }

/* Page frame */
.pdfdoc .pdf-page { position: relative; width: ${PAGE.width}px; height: ${PAGE.height}px; background: #fff; overflow: hidden; margin-bottom: 24px; }
.pdfdoc .pdf-header { position: absolute; top: 34px; left: ${PAGE.side}px; right: ${PAGE.side}px; font-size: 10px; color: var(--faint); white-space: nowrap; overflow: hidden; }
.pdfdoc .pdf-body { position: absolute; top: ${PAGE.bodyTop}px; left: ${PAGE.side}px; right: ${PAGE.side}px; bottom: ${PAGE.bodyBottom}px; }
.pdfdoc .pdf-footer { position: absolute; bottom: 30px; left: ${PAGE.side}px; right: ${PAGE.side}px; display: flex; justify-content: space-between; font-size: 10px; color: var(--faint); }
.pdfdoc .pdf-footer .brand-foot { color: var(--accent); font-weight: 600; }

/* Cover */
.pdfdoc .cover { position: absolute; inset: 0; display: flex; flex-direction: column; }
.pdfdoc .cover-band { background: var(--accent); color: #fff; padding: 82px 76px 58px; }
.pdfdoc .brand { font-size: 13px; font-weight: 600; opacity: 0.9; }
.pdfdoc .doc-type { font-size: 32px; font-weight: 600; margin-top: 14px; line-height: 1.2; }
.pdfdoc .cover-body { padding: 52px 76px 64px; display: flex; flex-direction: column; flex: 1; }
.pdfdoc .thumb { display: block; width: 446px; height: 251px; object-fit: cover; border-radius: 10px; border: 1px solid var(--line); background: var(--paper); }
.pdfdoc .cover h1 { font-size: 28px; line-height: 1.25; font-weight: 600; margin-top: 36px; max-width: 600px; }
.pdfdoc .channel { font-size: 15px; color: var(--muted); margin-top: 10px; }
.pdfdoc .cover-meta { margin-top: auto; border-top: 1px solid var(--line); display: grid; grid-template-columns: 1fr 1fr; column-gap: 38px; }
.pdfdoc .cover-meta div { padding: 11px 0; border-bottom: 1px solid var(--line); }
.pdfdoc .cover-meta dt { font-size: 10px; color: var(--muted); }
.pdfdoc .cover-meta dd { font-size: 13px; font-weight: 500; margin-top: 2px; }

/* Headings */
.pdfdoc .sec-head { display: flex; align-items: baseline; gap: 12px; padding-bottom: 10px; border-bottom: 2px solid var(--accent); }
.pdfdoc .sec-num { font-size: 24px; font-weight: 600; color: var(--accent); }
.pdfdoc h2 { font-size: 24px; font-weight: 600; line-height: 1.2; }
.pdfdoc .lede { color: var(--muted); font-size: 13px; margin-top: 11px; max-width: 570px; }
.pdfdoc h3 { font-size: 14.5px; font-weight: 600; }
.pdfdoc h4 { font-size: 12.5px; font-weight: 600; margin-bottom: 6px; }
.pdfdoc .empty { color: var(--muted); font-style: italic; }
.pdfdoc .note { font-size: 10px; color: var(--muted); margin-top: 8px; }

/* Summary */
.pdfdoc .stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 1px; background: var(--line); border: 1px solid var(--line); border-radius: 10px; overflow: hidden; }
.pdfdoc .stats > div { background: #fff; padding: 14px; display: flex; flex-direction: column; }
.pdfdoc .stat-label { font-size: 10px; color: var(--muted); }
.pdfdoc .stat-value { font-size: 25px; font-weight: 600; line-height: 1.15; margin-top: 4px; }
.pdfdoc .stat-note { font-size: 10px; color: var(--muted); margin-top: 2px; }
.pdfdoc .findings { background: var(--accent-soft); border-radius: 10px; padding: 18px 22px; }
.pdfdoc .finding { display: flex; gap: 14px; margin-bottom: 10px; }
.pdfdoc .finding:last-child { margin-bottom: 0; }
.pdfdoc .fnum { font-weight: 600; color: var(--accent); width: 14px; flex-shrink: 0; }
.pdfdoc .two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 38px; }
.pdfdoc .two-col h3 { margin-bottom: 10px; }
.pdfdoc ol.mini { list-style: decimal; padding-left: 20px; }
.pdfdoc ol.mini li { margin-bottom: 6px; padding-left: 2px; }

/* Bars */
.pdfdoc .bar-row { display: grid; grid-template-columns: 236px 1fr 38px; align-items: center; gap: 12px; padding: 4px 0; }
.pdfdoc .bars.compact .bar-row { grid-template-columns: 70px 1fr 38px; }
.pdfdoc .bar-label { font-size: 11.5px; line-height: 1.3; }
.pdfdoc .bar-track { height: 12px; }
.pdfdoc .bar { height: 100%; background: var(--series); border-radius: 0 4px 4px 0; }
.pdfdoc .bar-value { font-size: 11.5px; color: var(--muted); }

/* Sentiment */
.pdfdoc .seg { display: flex; gap: 2px; height: 26px; border-radius: 6px; overflow: hidden; }
.pdfdoc .seg-part { display: flex; align-items: center; justify-content: center; font-size: 10px; font-weight: 600; color: #fff; }
.pdfdoc .seg-part.neu { color: var(--ink); }
.pdfdoc .pos { background: var(--pos); } .pdfdoc .neu { background: var(--neu); } .pdfdoc .neg { background: var(--neg); }
.pdfdoc .legend { display: flex; gap: 22px; margin-top: 9px; font-size: 11.5px; color: var(--muted); }
.pdfdoc .legend b { color: var(--ink); font-weight: 600; }
.pdfdoc .sw { display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-right: 6px; vertical-align: -1px; }

/* Tables */
.pdfdoc table.ranked { width: 100%; border-collapse: collapse; font-size: 12px; }
.pdfdoc .ranked th { text-align: left; font-size: 10px; font-weight: 500; color: var(--muted); padding: 7px 8px; border-bottom: 1.5px solid var(--line-strong); }
.pdfdoc .ranked td { padding: 8px 8px; border-bottom: 1px solid var(--line); vertical-align: top; }
.pdfdoc .ranked .num { text-align: right; white-space: nowrap; width: 1%; }
.pdfdoc .ranked .rank { color: var(--faint); font-weight: 600; text-align: left; }
.pdfdoc .ranked .strong { font-weight: 600; }
.pdfdoc .tag { display: inline-block; font-size: 10px; font-weight: 600; padding: 2px 7px; border-radius: 4px; white-space: nowrap; }
.pdfdoc .tag.gap { background: var(--accent-soft); color: var(--accent); }
.pdfdoc .tag.ok { background: var(--paper); color: var(--muted); }

/* Quotes */
.pdfdoc .qlabel { font-weight: 600; font-size: 12px; margin-bottom: 6px; }
.pdfdoc blockquote { border-left: 3px solid var(--accent); background: var(--paper); padding: 9px 14px; border-radius: 0 6px 6px 0; }
.pdfdoc blockquote p { font-size: 12px; }
.pdfdoc blockquote footer { font-size: 10px; color: var(--muted); margin-top: 4px; }

/* Video ideas */
.pdfdoc .idea { display: flex; gap: 14px; padding: 11px 0; border-bottom: 1px solid var(--line); }
.pdfdoc .inum { font-weight: 600; color: var(--faint); width: 18px; flex-shrink: 0; }
.pdfdoc .idea-title { font-weight: 600; font-size: 13px; }
.pdfdoc .idea-reason { color: var(--muted); margin-top: 3px; }
.pdfdoc .answers { margin-top: 6px; font-size: 10.5px; line-height: 2; }
.pdfdoc .chip { display: inline-block; border: 1px solid var(--line-strong); border-radius: 4px; padding: 0 7px; margin-right: 4px; line-height: 1.7; }
.pdfdoc .chip b { color: var(--muted); font-weight: 500; margin-left: 3px; }

/* Audience signals */
.pdfdoc .signal-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 22px; }
.pdfdoc .signals ul { list-style: disc; padding-left: 16px; font-size: 12px; }
.pdfdoc .signals li { margin-bottom: 6px; }

/* About */
.pdfdoc .facts div { display: grid; grid-template-columns: 106px 1fr; gap: 15px; padding: 11px 0; border-bottom: 1px solid var(--line); }
.pdfdoc .facts dt { color: var(--muted); font-size: 11.5px; }
.pdfdoc .facts dd { font-size: 12px; }
`;
