// Shared harness for browser tests: the unbuilt site on a local static server,
// one Chromium, and a page whose catalog request is answered per test.
import { chromium } from "playwright";
import { ROOT, routeCatalog } from "../../demo/run.mjs";
import { startServer } from "../../scripts/serve.mjs";

export async function startSite() {
  const site = await startServer({ root: ROOT });
  const browser = await chromium.launch();
  const contexts = [];
  return {
    url: site.url,
    // catalog: "fixture" | "live" | "error" | "empty"
    async open(pathname = "/", { catalog = "fixture", viewport = { width: 1280, height: 800 }, colorScheme = "light", javaScriptEnabled = true } = {}) {
      const context = await browser.newContext({ viewport, colorScheme, javaScriptEnabled, reducedMotion: "reduce" });
      contexts.push(context);
      await routeCatalog(context, catalog);
      const page = await context.newPage();
      page.problems = [];
      page.requests = [];
      page.on("pageerror", error => page.problems.push(`pageerror: ${error.message}`));
      page.on("console", message => { if (message.type() === "error") page.problems.push(`console: ${message.text()}`); });
      page.on("request", request => page.requests.push(request.url()));
      await page.goto(site.url + pathname, { waitUntil: "networkidle" });
      return page;
    },
    async close() {
      await Promise.all(contexts.map(context => context.close()));
      await browser.close();
      await site.close();
    }
  };
}

export const texts = async locator => (await locator.allTextContents()).map(text => text.replace(/\s+/g, " ").trim());
