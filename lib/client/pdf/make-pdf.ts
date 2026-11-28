import { buildPdfDocument, esc, type Block } from "@/lib/pdf/document";
import type { FetchResult, Report } from "@/lib/types";
import { PAGE, PDF_CSS } from "./pdf-styles";

/**
 * Creates the report PDF entirely in the browser (nothing runs on the server).
 *
 * 1. Lay out: the report blocks are placed onto real A4-sized page elements,
 *    off-screen. A block that doesn't fit moves to the next page; tables are
 *    split by row with the header repeated, so no line or row is ever cut.
 * 2. Capture: each page is drawn to a canvas with html2canvas-pro. That uses
 *    the browser's own text rendering, so Hindi and other scripts come out
 *    right, which vector PDF libraries can't do without a shaping engine.
 * 3. Assemble: jsPDF puts one page image per A4 page and saves the file.
 *
 * Trade-off: pages are images, so text in the PDF isn't selectable.
 */

/** Space a heading needs below it on the same page, or it moves to the next one. */
const KEEP_WITH_NEXT_MIN = 130;
/** Capture resolution: 2 × 96 dpi ≈ 192 dpi, sharp in print and on screen. */
const SCALE = 2;

export type PdfProgress = (message: string) => void;

export async function makeReportPdf(fetched: FetchResult, report: Report, onProgress: PdfProgress = () => {}) {
  onProgress("Laying out pages…");
  // Load the [lazy] libraries only when someone actually downloads a PDF.
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import("html2canvas-pro"), import("jspdf")]);

  // Same-origin copy of the thumbnail (through Next's image optimiser), so the
  // capture isn't blocked by cross-origin image rules. q must be one of
  // images.qualities in next.config (Next 16 default: only 75).
  const thumb = fetched.source.thumbnail
    ? `/_next/image?url=${encodeURIComponent(fetched.source.thumbnail)}&w=1080&q=75`
    : null;
  const doc = buildPdfDocument(fetched, report, thumb);

  const style = document.createElement("style");
  style.textContent = PDF_CSS;
  const host = document.createElement("div");
  host.className = "pdfdoc-host";
  host.setAttribute("aria-hidden", "true");
  const root = document.createElement("div");
  root.className = "pdfdoc";
  host.appendChild(root);
  document.head.appendChild(style);
  document.body.appendChild(host);

  try {
    await warmUpFonts(root, doc.coverHtml + doc.blocks.map(blockText).join(""));

    const cover = pageShell(root, null);
    cover.body.remove();
    cover.page.querySelector(".pdf-header")?.remove();
    cover.page.querySelector(".pdf-footer")?.remove();
    cover.page.insertAdjacentHTML("beforeend", doc.coverHtml);
    await waitForImages(cover.page);

    const pages = layOut(root, doc.blocks, doc.headerText);
    const all = [cover.page, ...pages];
    // Page numbers count the cover as page 1.
    pages.forEach((p, i) => {
      const n = p.querySelector(".page-num");
      if (n) n.textContent = `Page ${i + 2} of ${all.length}`;
    });

    const pdf = new jsPDF({ unit: "mm", format: "a4", compress: true });
    for (let i = 0; i < all.length; i++) {
      onProgress(`Creating page ${i + 1} of ${all.length}…`);
      const canvas = await html2canvas(all[i], {
        scale: SCALE,
        backgroundColor: "#ffffff",
        useCORS: true,
        logging: false,
        windowWidth: PAGE.width + 200,
        windowHeight: PAGE.height + 200,
        // Capture from a copy of the page moved on-screen; the original stays hidden.
        onclone: (_doc, el) => {
          const clonedHost = el.closest<HTMLElement>(".pdfdoc-host");
          if (clonedHost) clonedHost.style.left = "0px";
        },
      });
      if (i > 0) pdf.addPage("a4", "portrait");
      pdf.addImage(canvas.toDataURL("image/jpeg", 0.9), "JPEG", 0, 0, 210, 297, undefined, "FAST");
      canvas.width = canvas.height = 0; // free the memory right away
      await new Promise((r) => setTimeout(r)); // let the UI update between pages
    }

    onProgress("Saving…");
    pdf.save(doc.filename);
  } finally {
    host.remove();
    style.remove();
  }
}

/* ------------------------------------------------------------------ */
/* Layout                                                              */
/* ------------------------------------------------------------------ */

interface Shell {
  page: HTMLElement;
  body: HTMLElement;
}

function pageShell(root: HTMLElement, headerText: string | null): Shell {
  const page = document.createElement("div");
  page.className = "pdf-page";
  page.innerHTML = `<div class="pdf-header">${esc(headerText ?? "")}</div>
    <div class="pdf-body"></div>
    <div class="pdf-footer"><span class="brand-foot">Comment Intelligence</span><span class="page-num"></span></div>`;
  root.appendChild(page);
  return { page, body: page.querySelector<HTMLElement>(".pdf-body")! };
}

/** Bottom edge of the last thing on the page body, in px. */
function used(body: HTMLElement): number {
  const last = body.lastElementChild as HTMLElement | null;
  return last ? last.offsetTop + last.offsetHeight : 0;
}

const fits = (body: HTMLElement) => used(body) <= body.clientHeight + 0.5;

function layOut(root: HTMLElement, blocks: Block[], headerText: string): HTMLElement[] {
  const pages: HTMLElement[] = [];
  let current = pageShell(root, headerText);
  pages.push(current.page);

  const nextPage = () => {
    current = pageShell(root, headerText);
    pages.push(current.page);
    return current.body;
  };
  const place = (el: HTMLElement, space: number) => {
    const body = current.body;
    // No gap at the top of a page.
    el.style.marginTop = body.childElementCount === 0 ? "0px" : `${space}px`;
    body.appendChild(el);
  };
  const isEmpty = () => current.body.childElementCount === 0;

  for (const block of blocks) {
    if (block.breakBefore && !isEmpty()) nextPage();

    if (block.kind === "html") {
      const el = document.createElement("div");
      el.className = "blk";
      el.innerHTML = block.html;
      place(el, block.space);
      // Too tall for what's left: start a new page (unless the page is already empty).
      if (!fits(current.body) && current.body.childElementCount > 1) {
        el.remove();
        nextPage();
        place(el, block.space);
      }
      // Keep headings with what follows them.
      if (block.keepWithNext && current.body.childElementCount > 1 && current.body.clientHeight - used(current.body) < KEEP_WITH_NEXT_MIN) {
        el.remove();
        nextPage();
        place(el, block.space);
      }
      continue;
    }

    // Tables: add rows one at a time; when a row doesn't fit, continue on a new
    // page with the header repeated.
    const newTable = () => {
      const t = document.createElement("table");
      t.className = "ranked";
      t.innerHTML = `<thead>${block.head}</thead><tbody></tbody>`;
      return t;
    };
    let table = newTable();
    place(table, block.space);
    for (const row of block.rows) {
      const tbody = table.tBodies[0];
      tbody.insertAdjacentHTML("beforeend", row);
      if (fits(current.body)) continue;
      tbody.lastElementChild?.remove();
      if (tbody.childElementCount === 0) table.remove(); // nothing of it fit here: move it whole
      nextPage();
      table = newTable();
      place(table, block.space);
      table.tBodies[0].insertAdjacentHTML("beforeend", row);
    }
  }
  return pages;
}

/* ------------------------------------------------------------------ */
/* Readiness                                                           */
/* ------------------------------------------------------------------ */

function blockText(b: Block): string {
  return b.kind === "html" ? b.html : `<table>${b.head}${b.rows.join("")}</table>`;
}

/**
 * Fonts for Hindi and other scripts load only once their characters appear,
 * and their metrics change the layout. Render everything once off-screen and
 * wait for the fonts before measuring anything.
 */
async function warmUpFonts(root: HTMLElement, content: string) {
  const warm = document.createElement("div");
  warm.style.width = `${PAGE.width - PAGE.side * 2}px`;
  warm.innerHTML = content;
  root.appendChild(warm);
  await new Promise((r) => requestAnimationFrame(() => r(null)));
  await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 8000))]);
  warm.remove();
}

/** Waits for images (the thumbnail); hides any that fail so the layout stays clean. */
async function waitForImages(el: HTMLElement) {
  const imgs = Array.from(el.querySelectorAll("img"));
  await Promise.all(
    imgs.map((img) =>
      Promise.race([
        img.decode().catch(() => {
          img.style.visibility = "hidden";
        }),
        new Promise((r) => setTimeout(r, 8000)),
      ]),
    ),
  );
}
