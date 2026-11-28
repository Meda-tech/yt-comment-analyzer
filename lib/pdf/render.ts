import "server-only";
import { existsSync } from "node:fs";
import puppeteer, { type Browser } from "puppeteer-core";

/**
 * Prints an HTML document to PDF with headless Chrome.
 *
 * Which Chrome is used:
 * - On Vercel (or AWS Lambda): @sparticuz/chromium, a Chromium build made for
 *   serverless functions. Puppeteer's own Chrome download isn't deployed there.
 * - Locally: CHROME_PATH if set, else the headless Chrome that
 *   `npx puppeteer browsers install chrome-headless-shell` installs, else an
 *   installed Chrome or Edge.
 *
 * One browser is kept alive and reused across requests (stored on globalThis
 * so dev-server hot reloads don't leak a new Chrome each time).
 */

const store = globalThis as typeof globalThis & { __pdfBrowser?: Promise<Browser> };

const isServerless = () => !!(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);

async function launch(): Promise<Browser> {
  if (isServerless()) {
    const { default: chromium } = await import("@sparticuz/chromium");
    return puppeteer.launch({
      args: await puppeteer.defaultArgs({ args: chromium.args, headless: "shell" }),
      executablePath: await chromium.executablePath(),
      headless: "shell",
    });
  }
  return puppeteer.launch({ executablePath: await localChromePath(), headless: "shell" });
}

/** Finds a Chrome to use on a developer machine. */
async function localChromePath(): Promise<string> {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;

  // `puppeteer` (a devDependency) knows where its headless Chrome was installed.
  try {
    const { default: full } = await import("puppeteer");
    // `headless: "shell"` resolves to the chrome-headless-shell build.
    const path = await full.executablePath({ headless: "shell" });
    if (path && existsSync(path)) return path;
  } catch {
    /* not installed: try a system browser below */
  }

  const candidates = [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ];
  const found = candidates.find((p) => existsSync(p));
  if (found) return found;
  throw new Error("No Chrome found");
}

async function getBrowser(): Promise<Browser> {
  store.__pdfBrowser ??= launch().catch((err) => {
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
      isServerless()
        ? "The PDF engine couldn't start on the server. Check the function logs on Vercel for the error from @sparticuz/chromium."
        : "The PDF engine (headless Chrome) isn't installed. In the project folder run: npx puppeteer browsers install chrome-headless-shell",
    );
  }

  const page = await browser.newPage();
  try {
    // Wait for web fonts and the thumbnail. If the network is slow or offline,
    // carry on after the timeout with the fonts that are available.
    await page.setContent(html, { waitUntil: "load", timeout: 20_000 }).catch(() => {});
    await page.waitForNetworkIdle({ idleTime: 300, timeout: 15_000 }).catch(() => {});
    await page.evaluate(() => document.fonts.ready).catch(() => {});
    return await page.pdf({ preferCSSPageSize: true, printBackground: true, tagged: true, waitForFonts: true });
  } finally {
    await page.close().catch(() => {});
  }
}
