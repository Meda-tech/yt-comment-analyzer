import "server-only";
import puppeteer, { type Browser } from "puppeteer";

/**
 * Prints an HTML document to PDF with headless Chrome (Puppeteer).
 *
 * One browser is kept alive and reused across requests (stored on globalThis
 * so dev-server hot reloads don't leak a new Chrome each time).
 */

const store = globalThis as typeof globalThis & { __pdfBrowser?: Promise<Browser> };

async function getBrowser(): Promise<Browser> {
  store.__pdfBrowser ??= puppeteer.launch({ headless: "shell" }).catch((err) => {
    store.__pdfBrowser = undefined;
    throw err;
  });
  const browser = await store.__pdfBrowser;
  if (!browser.connected) {
    store.__pdfBrowser = undefined;
    return getBrowser();
  }
  return browser;
}

export class PdfEngineError extends Error {}

export async function renderPdf(html: string): Promise<Uint8Array> {
  let browser: Browser;
  try {
    browser = await getBrowser();
  } catch (err) {
    console.error("[pdf] couldn't start headless Chrome", err);
    throw new PdfEngineError(
      "The PDF engine (headless Chrome) isn't installed. In the project folder run: npx puppeteer browsers install chrome-headless-shell",
    );
  }

  const page = await browser.newPage();
  try {
    // Wait for web fonts and the thumbnail. If the network is slow or offline,
    // carry on after the timeout with system fonts.
    await page.setContent(html, { waitUntil: "load", timeout: 20_000 }).catch(() => {});
    await page.waitForNetworkIdle({ idleTime: 300, timeout: 15_000 }).catch(() => {});
    await page.evaluate(() => document.fonts.ready).catch(() => {});
    return await page.pdf({ preferCSSPageSize: true, printBackground: true, tagged: true, waitForFonts: true });
  } finally {
    await page.close().catch(() => {});
  }
}
