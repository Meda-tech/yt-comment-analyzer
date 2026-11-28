import { buildReportHtml } from "@/lib/pdf/template";
import { PdfEngineError, renderPdf } from "@/lib/pdf/render";
import { pdfRequestSchema } from "@/lib/schemas";

/**
 * POST /api/pdf
 * Body: the finished report (see pdfRequestSchema), sent by the browser.
 * Returns: a designed A4 PDF as a file download.
 */

export const maxDuration = 60;

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Request body must be JSON." }, { status: 400 });
  }

  const parsed = pdfRequestSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return Response.json(
      { error: `This report can't be turned into a PDF (${issue?.path.join(".")}: ${issue?.message}).` },
      { status: 400 },
    );
  }

  try {
    const pdf = await renderPdf(buildReportHtml(parsed.data));
    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": contentDisposition(parsed.data.source.title, parsed.data.report.meta.generatedAt),
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    if (err instanceof PdfEngineError) return Response.json({ error: err.message }, { status: 500 });
    console.error("[pdf]", err);
    return Response.json({ error: "The PDF couldn't be created. Check the server log." }, { status: 500 });
  }
}

/** "comment-report-<title>-<date>.pdf", with a UTF-8 variant for non-Latin titles. */
function contentDisposition(title: string, generatedAt: string): string {
  const date = generatedAt.slice(0, 10);
  const ascii =
    title
      .normalize("NFKD")
      .replace(/[^\w\s-]/g, "")
      .trim()
      .replace(/\s+/g, "-")
      .toLowerCase()
      .slice(0, 50) || "youtube";
  const fallback = `comment-report-${ascii}-${date}.pdf`;
  const utf8 = `comment-report-${title.replace(/[\\/:*?"<>|\n\r]+/g, " ").trim().slice(0, 60)}-${date}.pdf`;
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(utf8)}`;
}
