import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test, { after, before } from "node:test";
import { ROOT } from "../../demo/run.mjs";
import { startSite, texts } from "../helpers/site.mjs";

let site;
before(async () => { site = await startSite(); });
after(async () => { await site.close(); });

const A = "a".repeat(40);
const search = page => new URL(page.url()).search;
const cardTitles = page => texts(page.locator(".card-title"));

test("renders one card per entry of the committed catalog", async () => {
  const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, "catalog", "projects.json"), "utf8"));
  const page = await site.open("/", { catalog: "live" });
  assert.equal(await page.locator(".project-card").count(), catalog.projects.length);
  assert.deepEqual(await cardTitles(page), [...catalog.projects].sort((a, b) => a.order - b.order).map(project => project.title));
  assert.equal(await page.locator("#result-count").textContent(), `${catalog.projects.length} of ${catalog.projects.length} projects`);
  assert.equal(await page.locator("#gallery-loading").isVisible(), false);
  // Every published hero actually loads, and every link is a plain http(s) link.
  const heroes = page.locator(".card-hero img");
  assert.equal(await heroes.count(), catalog.projects.filter(project => project.hero?.publicPath).length);
  for (const hero of await heroes.all()) {
    await hero.scrollIntoViewIfNeeded();
    await assert.doesNotReject(hero.evaluate(image => image.decode()));
    assert.ok(await hero.evaluate(image => image.naturalWidth > 0));
    assert.ok((await hero.getAttribute("alt")).length > 0);
  }
  const hrefs = await page.locator(".project-card a").evaluateAll(links => links.map(link => link.getAttribute("href")));
  assert.ok(hrefs.length > catalog.projects.length);
  for (const href of hrefs) assert.match(href, /^https?:\/\//);
  assert.deepEqual(page.problems, []);
});

test("a full card shows hero, kind, status, tags, and slot links", async () => {
  const page = await site.open("/");
  const card = page.locator('[data-slug="aurora"]');
  assert.equal(await card.locator(".card-hero img").getAttribute("alt"), "Fixture hero image: layered teal waves on a dark blue field.");
  assert.ok(await card.locator(".card-hero img").evaluate(image => image.complete && image.naturalWidth > 0));
  assert.equal(await card.locator(".card-kind").textContent(), "tool");
  assert.deepEqual(await texts(card.locator(".status")), ["Status: Active"]);
  assert.equal(await card.locator(".status").getAttribute("data-state"), "active");
  assert.match(await card.locator(".card-summary").textContent(), /every showcase slot filled/);
  assert.equal(await card.locator(".card-detail").textContent(), "Capture and replay are covered by tests.");
  assert.deepEqual(await texts(card.locator(".card-tag")), ["browser", "provenance", "replay"]);
  const link = slot => card.locator(`a[data-slot="${slot}"]`);
  assert.equal(await link("demo").getAttribute("href"), `https://github.com/example-org/aurora/blob/${A}/demo/index.html`);
  assert.equal(await link("spec").getAttribute("href"), `https://github.com/example-org/aurora/blob/${A}/docs/SPEC.md`);
  assert.equal(await link("tests").getAttribute("href"), `https://github.com/example-org/aurora/tree/${A}/tests/`);
  assert.equal(await link("tests").getAttribute("aria-label"), "Tests: Replay test suite (npm test)");
  assert.equal(await link("repo").getAttribute("href"), "https://github.com/example-org/aurora");
  assert.equal(await page.locator('[data-slug="borealis"] a[data-slot="demo"]').getAttribute("href"), "https://example.org/borealis/demo");
  assert.deepEqual(await texts(page.locator(".status")), ["Status: Active", "Status: Active research", "Status: Migrating", "Status: Seed", "Status: Paused", "Status: Archived"]);
});

test("missing hero and slots are shown as absent, not invented", async () => {
  const page = await site.open("/");
  const cinder = page.locator('[data-slug="cinder"]');
  assert.equal(await cinder.locator(".card-hero img").count(), 0);
  assert.equal(await cinder.locator(".card-monogram").textContent(), "CW");
  assert.deepEqual(await texts(cinder.locator(".card-link-missing")), ["No demo", "No spec", "No tests"]);
  assert.deepEqual(await texts(cinder.locator("a.card-link")), ["Repo"]);
  assert.equal(await cinder.locator(".card-link-missing[href]").count(), 0);
  assert.deepEqual(await texts(page.locator('[data-slug="borealis"] .card-link-missing')), ["No tests"]);
  assert.deepEqual(await texts(page.locator('[data-slug="delta"] .card-link-missing')), ["No demo", "No tests"]);
  assert.equal(await page.locator('[data-slug="delta"] .card-detail').count(), 0, "no status detail is invented");
});

test("cards and the snapshot line state provenance", async () => {
  const page = await site.open("/");
  assert.deepEqual(await texts(page.locator('[data-slug="aurora"] .card-provenance')), ["Project capsule at aaaaaaa"]);
  assert.equal(await page.locator('[data-slug="aurora"] .card-provenance a').getAttribute("href"), `https://github.com/example-org/aurora/commit/${A}`);
  assert.deepEqual(await texts(page.locator('[data-slug="cinder"] .card-provenance')), ["Bootstrap entry: this project has not published a capsule yet · Private repository: links need organization access"]);
  assert.deepEqual(await texts(page.locator('[data-slug="delta"] .card-provenance')), ["Bootstrap entry: this project has not published a capsule yet"]);
  assert.equal(await page.locator("#catalog-snapshot").textContent(), "Catalog snapshot of 2026-01-15: 4 from project capsules, 2 bootstrap entries awaiting a capsule.");
});

test("selecting a tag narrows the gallery and updates the count and URL", async () => {
  const page = await site.open("/");
  assert.deepEqual(await texts(page.locator("#tag-cloud-items .tag-choice label > span:first-child")), ["agents", "browser", "formal-methods", "protocol", "provenance", "replay", "research", "workbench"]);
  assert.deepEqual(await texts(page.locator("#tag-cloud-items .tag-count")), ["1", "2", "2", "1", "3", "2", "2", "1"]);
  assert.equal(await page.locator("#clear-filters").isVisible(), false);
  await page.locator('label[for="tag-provenance"]').click();
  assert.deepEqual(await cardTitles(page), ["Aurora Replay", "Borealis Proofs", "Cinder Workbench"]);
  assert.equal(await page.locator("#result-count").textContent(), "3 of 6 projects");
  assert.equal(search(page), "?tag=provenance");
  assert.equal(await page.locator("#clear-filters").isVisible(), true);
  await page.locator('label[for="tag-provenance"]').click();
  assert.equal(await page.locator(".project-card").count(), 6);
  assert.equal(search(page), "");
});

test("multiple tags must all match", async () => {
  const page = await site.open("/?tag=provenance");
  await page.locator('label[for="tag-browser"]').click();
  assert.deepEqual(await cardTitles(page), ["Aurora Replay"]);
  assert.equal(await page.locator("#result-count").textContent(), "1 of 6 projects");
  assert.equal(search(page), "?tag=browser&tag=provenance");
});

test("no match shows an empty state that can clear the filters", async () => {
  const page = await site.open("/?tag=browser&tag=research");
  assert.equal(await page.locator(".project-card").count(), 0);
  assert.equal(await page.locator("#empty-state").isVisible(), true);
  assert.equal(await page.locator("#empty-message").textContent(), "No project matches all selected tags.");
  assert.equal(await page.locator("#result-count").textContent(), "0 of 6 projects");
  await page.locator("#empty-clear").click();
  assert.equal(await page.locator(".project-card").count(), 6);
  assert.equal(await page.locator("#empty-state").isVisible(), false);
  assert.equal(await page.locator("#tag-cloud-items input:checked").count(), 0);
  assert.equal(search(page), "");

  await page.locator('label[for="tag-replay"]').click();
  await page.locator("#clear-filters").click();
  assert.equal(await page.locator(".project-card").count(), 6);
  assert.equal(search(page), "");
});

test("sorting by name and by lifecycle reorders the cards", async () => {
  const page = await site.open("/");
  assert.deepEqual(await cardTitles(page), ["Aurora Replay", "Borealis Proofs", "Cinder Workbench", "Delta Protocol", "Ember Library", "Atlas Archive"]);
  await page.selectOption("#sort", "title");
  assert.deepEqual(await cardTitles(page), ["Atlas Archive", "Aurora Replay", "Borealis Proofs", "Cinder Workbench", "Delta Protocol", "Ember Library"]);
  assert.equal(search(page), "?sort=title");
  await page.selectOption("#sort", "status");
  assert.deepEqual(await cardTitles(page), ["Aurora Replay", "Borealis Proofs", "Cinder Workbench", "Delta Protocol", "Ember Library", "Atlas Archive"]);
  assert.equal(search(page), "?sort=status");
  // Sort composes with a filter.
  await page.selectOption("#sort", "title");
  await page.locator('label[for="tag-replay"]').click();
  assert.deepEqual(await cardTitles(page), ["Atlas Archive", "Aurora Replay"]);
  assert.equal(search(page), "?tag=replay&sort=title");
  await page.selectOption("#sort", "curated");
  assert.equal(search(page), "?tag=replay");
});

test("a shared URL restores filter and sort", async () => {
  const page = await site.open("/?tag=provenance&sort=title");
  assert.deepEqual(await cardTitles(page), ["Aurora Replay", "Borealis Proofs", "Cinder Workbench"]);
  assert.equal(await page.locator("#tag-provenance").isChecked(), true);
  assert.equal(await page.locator("#sort").inputValue(), "title");
  assert.equal(await page.locator("#result-count").textContent(), "3 of 6 projects");
});

test("unknown tags and sorts in a URL are dropped", async () => {
  const page = await site.open("/?tag=retired-tag&tag=replay&sort=sideways");
  assert.deepEqual(await cardTitles(page), ["Aurora Replay", "Atlas Archive"]);
  assert.equal(await page.locator("#sort").inputValue(), "curated");
  assert.equal(search(page), "?tag=replay");
});

test("filters start collapsed on a narrow viewport and expand on demand", async () => {
  const page = await site.open("/", { viewport: { width: 390, height: 800 } });
  assert.equal(await page.locator(".filters").getAttribute("open"), null);
  assert.equal(await page.locator(".filter-body").isVisible(), false);
  assert.equal(await page.locator(".project-card").count(), 6);
  await page.locator(".filters summary").click();
  assert.equal(await page.locator(".filter-body").isVisible(), true);
  await page.locator('label[for="tag-agents"]').click();
  assert.deepEqual(await cardTitles(page), ["Delta Protocol"]);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, "no horizontal overflow");
  // A shared filtered link opens with the filters visible, so the active filter is not hidden.
  const shared = await site.open("/?tag=agents", { viewport: { width: 390, height: 800 } });
  assert.equal(await shared.locator(".filter-body").isVisible(), true);
  const wide = await site.open("/");
  assert.equal(await wide.locator(".filter-body").isVisible(), true);
});

test("tag chips are keyboard-operable checkboxes", async () => {
  const page = await site.open("/");
  await page.focus("#tag-agents");
  assert.equal(await page.locator("#tag-agents").evaluate(input => input.type), "checkbox");
  await page.keyboard.press("Space");
  assert.equal(await page.locator("#tag-agents").isChecked(), true);
  assert.deepEqual(await cardTitles(page), ["Delta Protocol"]);
  assert.equal(await page.locator("#tag-agents").evaluate(input => input === document.activeElement), true, "focus stays on the chip after the gallery re-renders");
  const outline = await page.locator('label[for="tag-agents"]').evaluate(label => getComputedStyle(label).outlineStyle);
  assert.notEqual(outline, "none", "the focused chip has a visible focus ring");
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement.id), "tag-browser");
  await page.keyboard.press("Space");
  assert.equal(await page.locator(".project-card").count(), 0);
});

test("the first Tab stop is a skip link to the projects", async () => {
  const page = await site.open("/");
  await page.keyboard.press("Tab");
  const focused = page.locator(":focus");
  assert.equal(await focused.getAttribute("class"), "skip-link");
  assert.equal(await focused.getAttribute("href"), "#projects-title");
  const box = await focused.boundingBox();
  assert.ok(box.y >= 0, "the skip link is on screen while focused");
  await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(() => document.activeElement.id), "projects-title");
});

test("landmarks, labels, and live regions are present", async () => {
  const page = await site.open("/");
  assert.equal(await page.locator("html").getAttribute("lang"), "en");
  assert.equal(await page.locator("main").count(), 1);
  assert.equal(await page.locator("h1").count(), 1);
  assert.equal(await page.locator("#result-count").getAttribute("aria-live"), "polite");
  assert.equal(await page.locator("#gallery-error").getAttribute("role"), "alert");
  assert.equal(await page.locator("#tag-cloud legend").textContent(), "Project tags");
  assert.equal(await page.locator('label[for="sort"]').textContent(), "Sort projects");
  // Every form control has a label, every image has alt text, every card is a labeled article.
  const unlabeled = await page.evaluate(() => [...document.querySelectorAll("input, select")]
    .filter(control => !control.labels?.length && !control.getAttribute("aria-label")).map(control => control.id));
  assert.deepEqual(unlabeled, []);
  assert.equal(await page.locator("img:not([alt])").count(), 0);
  const cards = await page.locator("article.project-card").evaluateAll(list => list.map(card => document.getElementById(card.getAttribute("aria-labelledby"))?.textContent.trim()));
  assert.deepEqual(cards, ["Aurora Replay", "Borealis Proofs", "Cinder Workbench", "Delta Protocol", "Ember Library", "Atlas Archive"]);
  assert.equal(await page.locator('nav[aria-label="Aurora Replay links"]').count(), 1);
  // Headings do not skip levels.
  const levels = await page.locator("h1, h2, h3").evaluateAll(list => list.map(heading => Number(heading.tagName[1])));
  levels.reduce((previous, level) => { assert.ok(level <= previous + 1, `heading level jumps from ${previous} to ${level}`); return level; }, 0);
  const ids = await page.evaluate(() => [...document.querySelectorAll("[id]")].map(element => element.id));
  assert.equal(new Set(ids).size, ids.length, "ids are unique");
});

test("text contrast meets WCAG AA in light and dark schemes", async () => {
  for (const colorScheme of ["light", "dark"]) {
    const page = await site.open("/?tag=provenance", { colorScheme });
    const failures = await page.evaluate(() => {
      const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
      const rgba = color => { canvas.clearRect(0, 0, 1, 1); canvas.fillStyle = color; canvas.fillRect(0, 0, 1, 1); return [...canvas.getImageData(0, 0, 1, 1).data]; };
      const over = (top, bottom) => { const alpha = top[3] / 255; return [0, 1, 2].map(i => top[i] * alpha + bottom[i] * (1 - alpha)).concat(255); };
      const luminance = color => color.slice(0, 3).map(value => { const c = value / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; })
        .reduce((sum, value, i) => sum + value * [0.2126, 0.7152, 0.0722][i], 0);
      const background = element => {
        const layers = [];
        for (let node = element; node; node = node.parentElement) layers.push(rgba(getComputedStyle(node).backgroundColor));
        return layers.reverse().reduce((bottom, top) => over(top, bottom), [255, 255, 255, 255]);
      };
      const selectors = [".tagline", ".intro", ".expansion", ".result-count", ".filter-note", ".tag-choice label", ".tag-choice input:checked + label",
        ".card-title a", ".status", ".card-summary", ".card-detail", ".card-tag", "a.card-link", ".card-link-missing", ".card-provenance",
        ".catalog-snapshot", ".principle p", "footer", ".sort-control label", "#clear-filters"];
      const failures = [];
      for (const selector of selectors) {
        const elements = [...document.querySelectorAll(selector)];
        if (elements.length === 0) failures.push(`${selector}: not found`);
        for (const element of elements) {
          const back = background(element);
          const fore = over(rgba(getComputedStyle(element).color), back);
          const [light, dark] = [luminance(fore), luminance(back)].sort((a, b) => b - a);
          const ratio = (light + 0.05) / (dark + 0.05);
          if (ratio < 4.5) failures.push(`${selector}: ${ratio.toFixed(2)}`);
        }
      }
      return [...new Set(failures)];
    });
    assert.deepEqual(failures, [], `${colorScheme} scheme`);
  }
});

test("a failed catalog load shows an error notice", async () => {
  const page = await site.open("/", { catalog: "error" });
  assert.equal(await page.locator("#gallery-error").isVisible(), true);
  assert.match(await page.locator("#gallery-error").textContent(), /The project catalog could not be loaded\./);
  assert.equal(await page.locator("#gallery-error a").getAttribute("href"), "https://github.com/cohereworks");
  assert.equal(await page.locator("#gallery-loading").isVisible(), false);
  assert.equal(await page.locator(".gallery-controls").isVisible(), false);
  assert.equal(await page.locator(".project-card").count(), 0);
  assert.equal(await page.locator("#empty-state").isVisible(), false);
});

test("an empty catalog is stated as empty", async () => {
  const page = await site.open("/", { catalog: "empty" });
  assert.equal(await page.locator("#empty-state").isVisible(), true);
  assert.equal(await page.locator("#empty-message").textContent(), "No projects are published in the catalog yet.");
  assert.equal(await page.locator("#result-count").textContent(), "No projects");
  assert.equal(await page.locator("#empty-clear").isVisible(), false);
  assert.equal(await page.locator(".gallery-controls").isVisible(), false);
  assert.equal(await page.locator("#gallery-error").isVisible(), false);
});

test("without JavaScript the page points to the plain catalog", async () => {
  const page = await site.open("/", { javaScriptEnabled: false });
  const notice = page.locator("noscript .notice");
  assert.equal(await notice.isVisible(), true);
  assert.equal(await notice.locator("a").first().getAttribute("href"), "catalog/projects.json");
  assert.equal(await page.locator("h1").textContent(), "COHERE");
  assert.equal(await page.locator("#gallery-loading").isVisible(), false, "no perpetual loading message");
  assert.equal(await page.locator(".gallery-controls").isVisible(), false);
  assert.equal(await page.locator(".principle").count(), 4);
});

test("the site runs unbuilt and loads only same-origin resources", async () => {
  const page = await site.open("/", { catalog: "live" });
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForLoadState("networkidle");
  const foreign = page.requests.filter(url => !url.startsWith(site.url));
  assert.deepEqual(foreign, []);
  assert.deepEqual(page.problems, []);
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const local = [...html.matchAll(/<(?:script|link)[^>]+(?:src|href)="([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(local, ["assets/site.css", "assets/gallery.js"]);
  for (const file of [...local, "assets/gallery-core.js", ".nojekyll"]) assert.ok(fs.existsSync(path.join(ROOT, file)), file);
});
