/**
 * Puppeteer config. On Vercel, skip downloading Puppeteer's own Chrome during
 * the build: it isn't deployed with the functions, and the PDF route uses
 * @sparticuz/chromium there instead (see lib/pdf/render.ts). Locally the
 * download is still allowed: `npx puppeteer browsers install chrome-headless-shell`.
 *
 * @type {import("puppeteer").Configuration}
 */
module.exports = {
  skipDownload: !!process.env.VERCEL,
};
