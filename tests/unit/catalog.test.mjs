import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { REPO_ROOT, assetProblems, loadCatalogDir, validateCatalog } from "../../scripts/lib/catalog.mjs";
import { renderSnapshot } from "../../scripts/snapshot-report.mjs";

const catalogDir = path.join(REPO_ROOT, "catalog");
const load = () => structuredClone(loadCatalogDir(catalogDir));

test("the committed catalog, ledger, and assets validate", () => {
  assert.deepEqual(validateCatalog(load()), []);
  const output = execFileSync("node", ["scripts/validate-catalog.mjs"], { cwd: REPO_ROOT, encoding: "utf8" });
  assert.match(output, /^catalog ok: \d+ projects \(\d+ from capsules, \d+ bootstrap\), \d+ tags/);
});

test("validation rejects malformed entries", () => {
  const cases = [
    [state => { state.catalog.projects[0].status.state = "done"; }, /status\.state must be one of/],
    [state => { state.catalog.projects[1].slug = state.catalog.projects[0].slug; }, /duplicate slug/],
    [state => { state.catalog.projects[0].repository = "cohereworks/unregistered"; }, /not registered in catalog\/sources\.json/],
    [state => { state.catalog.projects.pop(); }, /registered repositories missing from catalog/],
    [state => { delete state.catalog.projects[0].source; }, /source\.kind must be/],
    [state => { state.catalog.projects[0].slots = { demo: { label: "x", url: "javascript:alert(1)" } }; }, /slots\.demo\.url must match/],
    [state => { state.catalog.projects[0].inventedClaim = true; }, /unknown property "inventedClaim"/],
    [state => { state.catalog.generatedAt = "2020-01-01T00:00:00.000Z"; }, /does not match the last ledger record/],
    [state => { state.ledger.length = 0; }, /no ingestion record/],
    [state => { state.catalog.projects.find(project => project.source.kind === "capsule").source.capsuleSha256 = "0".repeat(64); }, /does not match the latest ledger record/],
    [state => { state.catalog.projects.find(project => project.hero?.publicPath).hero.sha256 = "0".repeat(64); }, /does not match its recorded sha256/],
    [state => { state.catalog.projects.find(project => project.hero?.publicPath).hero.publicPath = "catalog/assets/../../index.html"; }, /hero\.publicPath must be under/],
    [state => { const bootstrap = state.catalog.projects.find(project => project.source.kind === "bootstrap"); bootstrap.hero = { kind: "artifact", path: ".cohere/site/assets/a.svg", alt: "a", publicPath: `catalog/assets/${bootstrap.slug}/a.svg`, sha256: "0".repeat(64) }; }, /only a capsule-sourced entry may carry a published hero/]
  ];
  for (const [mutate, expected] of cases) {
    const state = load();
    mutate(state);
    const errors = validateCatalog(state);
    assert.ok(errors.some(error => expected.test(error)), `expected ${expected}, got ${JSON.stringify(errors)}`);
  }
});

test("only inert, bounded assets are published", () => {
  const svg = body => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg">${body}</svg>`);
  assert.deepEqual(assetProblems("a.svg", svg("<rect/>")), []);
  assert.match(assetProblems("a.svg", svg("<script>alert(1)</script>")).join(), /<script> element/);
  assert.match(assetProblems("a.svg", svg('<rect onload="x()"/>')).join(), /event-handler/);
  assert.match(assetProblems("a.svg", svg('<a href="javascript:x()"/>')).join(), /javascript: URL/);
  assert.match(assetProblems("a.svg", svg('<image href="https://tracker.example/x.png"/>')).join(), /external reference/);
  assert.match(assetProblems("a.svg", svg("<foreignObject><p/></foreignObject>")).join(), /foreignObject/);
  assert.match(assetProblems("a.svg", Buffer.from("not an image")).join(), /not an SVG document/);
  assert.match(assetProblems("a.png", Buffer.alloc(600 * 1024, 1)).join(), /the limit is/);
  assert.match(assetProblems("a.png", Buffer.alloc(0)).join(), /is empty/);
});

test("every published asset is declared by a catalog entry", () => {
  const { catalog } = load();
  const declared = new Set(catalog.projects.filter(project => project.hero?.publicPath).map(project => project.hero.publicPath));
  const assetRoot = path.join(catalogDir, "assets");
  const present = fs.existsSync(assetRoot)
    ? fs.readdirSync(assetRoot, { recursive: true, withFileTypes: true }).filter(item => item.isFile())
      .map(item => path.relative(REPO_ROOT, path.join(item.parentPath, item.name)).split(path.sep).join("/"))
    : [];
  assert.deepEqual(present.sort(), [...declared].sort());
});

test("catalog/SNAPSHOT.md is generated from the ledger and up to date", () => {
  const committed = fs.readFileSync(path.join(catalogDir, "SNAPSHOT.md"), "utf8");
  assert.equal(committed, renderSnapshot(load()), "run npm run catalog:report");
});
