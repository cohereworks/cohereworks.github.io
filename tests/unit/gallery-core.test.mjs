import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import {
  countLabel, filterProjects, monogram, parseState, pathUrl, renderCard, safeUrl,
  serializeState, slotUrl, snapshotSummary, sortProjects, tagCounts
} from "../../assets/gallery-core.js";

const fixture = JSON.parse(fs.readFileSync(new URL("../../demo/fixtures/catalog.json", import.meta.url), "utf8"));
const projects = fixture.projects;
const bySlug = slug => projects.find(project => project.slug === slug);
const titles = list => list.map(project => project.title);

test("slot links pin repository paths to the capsule commit and pass through https URLs", () => {
  const aurora = bySlug("aurora");
  const commit = aurora.source.commit;
  assert.equal(slotUrl(aurora, aurora.slots.demo), `https://github.com/example-org/aurora/blob/${commit}/demo/index.html`);
  assert.equal(slotUrl(aurora, aurora.slots.tests), `https://github.com/example-org/aurora/tree/${commit}/tests/`);
  assert.equal(slotUrl(bySlug("borealis"), bySlug("borealis").slots.demo), "https://example.org/borealis/demo");
  // Bootstrap entries have no commit and link to the default branch.
  assert.equal(slotUrl(bySlug("delta"), bySlug("delta").slots.spec), "https://github.com/example-org/delta/blob/main/README.md");
  assert.equal(pathUrl({ repository: "o/r" }, "/docs/a b#c.md"), "https://github.com/o/r/blob/main/docs/a%20b%23c.md");
});

test("rendered cards escape capsule text and drop non-http links", () => {
  const hostile = {
    repository: "o/r", slug: "x", title: `<img src=x onerror=alert(1)>`, summary: `"><script>alert(1)</script>`, kind: "tool",
    status: { state: "active", label: "<b>hi</b>" }, tags: ["<i>"], source: { kind: "bootstrap" },
    slots: { demo: { label: "bad", url: "javascript:alert(1)" }, spec: { label: "ok", url: "https://example.org/a?b=1&c=2" } }
  };
  const html = renderCard(hostile);
  assert.ok(!/<script|<img src=x|<b>|<i>/.test(html), html);
  assert.ok(!html.includes("javascript:"));
  assert.match(html, /data-slot="demo" data-missing="true">No demo</);
  assert.match(html, /href="https:\/\/example\.org\/a\?b=1&amp;c=2"/);
  assert.equal(safeUrl("javascript:alert(1)"), null);
  assert.equal(safeUrl("data:text/html,x"), null);
  assert.equal(safeUrl("https://example.org/x"), "https://example.org/x");
  assert.equal(safeUrl(undefined), null);
});

test("a card states status, absent slots, and provenance", () => {
  const cinder = renderCard(bySlug("cinder"));
  assert.match(cinder, /data-state="migrating"/);
  assert.equal((cinder.match(/data-missing="true"/g) || []).length, 3);
  assert.match(cinder, /Bootstrap entry: this project has not published a capsule yet · Private repository/);
  assert.match(cinder, /class="card-fallback" aria-hidden="true"/);
  const aurora = renderCard(bySlug("aurora"));
  assert.match(aurora, /<img src="demo\/fixtures\/assets\/aurora\.svg" alt="Fixture hero image/);
  assert.match(aurora, /Project capsule at <a href="https:\/\/github\.com\/example-org\/aurora\/commit\/a{40}"><code>aaaaaaa<\/code>/);
  assert.ok(!aurora.includes("data-missing"));
});

test("snapshot summary counts capsule and bootstrap entries", () => {
  assert.equal(snapshotSummary(fixture), "Catalog snapshot of 2026-01-15: 4 from project capsules, 2 bootstrap entries awaiting a capsule.");
  assert.equal(snapshotSummary({ projects: [{ source: { kind: "capsule" } }] }), "Catalog snapshot: 1 from project capsule.");
  assert.equal(snapshotSummary({ projects: [{}] }), "Catalog snapshot: 0 from project capsules, 1 bootstrap entry awaiting a capsule.");
});

test("tag counts are alphabetical with per-tag totals", () => {
  const counts = tagCounts(projects);
  assert.deepEqual(counts.map(([tag]) => tag), [...counts.map(([tag]) => tag)].sort());
  assert.deepEqual(Object.fromEntries(counts), {
    agents: 1, browser: 2, "formal-methods": 2, protocol: 1, provenance: 3, replay: 2, research: 2, workbench: 1
  });
});

test("filtering requires every selected tag", () => {
  assert.equal(filterProjects(projects, new Set()).length, 6);
  assert.deepEqual(titles(filterProjects(projects, new Set(["provenance"]))), ["Aurora Replay", "Borealis Proofs", "Cinder Workbench"]);
  assert.deepEqual(titles(filterProjects(projects, new Set(["provenance", "browser"]))), ["Aurora Replay"]);
  assert.deepEqual(filterProjects(projects, new Set(["browser", "research"])), []);
});

test("sorting supports curated order, name, and lifecycle", () => {
  const shuffled = [...projects].reverse();
  assert.deepEqual(titles(sortProjects(shuffled, "curated")), ["Aurora Replay", "Borealis Proofs", "Cinder Workbench", "Delta Protocol", "Ember Library", "Atlas Archive"]);
  assert.deepEqual(titles(sortProjects(shuffled, "title")), ["Atlas Archive", "Aurora Replay", "Borealis Proofs", "Cinder Workbench", "Delta Protocol", "Ember Library"]);
  assert.deepEqual(sortProjects(shuffled, "status").map(project => project.status.state), ["active", "active", "migrating", "seed", "paused", "archived"]);
  assert.deepEqual(titles(shuffled), titles([...projects].reverse()), "sorting must not mutate its input");
});

test("URL state round-trips and ignores unknown values", () => {
  const state = parseState("?tag=provenance&tag=browser&sort=title", ["browser", "provenance"]);
  assert.deepEqual([...state.tags].sort(), ["browser", "provenance"]);
  assert.equal(state.sort, "title");
  assert.equal(serializeState(state), "tag=browser&tag=provenance&sort=title");
  const stale = parseState("?tag=retired&tag=browser&tag=browser&sort=sideways", ["browser"]);
  assert.deepEqual([...stale.tags], ["browser"]);
  assert.equal(stale.sort, "curated");
  assert.equal(serializeState(parseState("", [])), "");
});

test("count label and monogram handle edge cases", () => {
  assert.equal(countLabel(0, 0), "No projects");
  assert.equal(countLabel(1, 1), "1 of 1 project");
  assert.equal(countLabel(2, 14), "2 of 14 projects");
  assert.equal(monogram("GEAR"), "GEAR");
  assert.equal(monogram("IDC Vision Round-Trip"), "IVRT");
  assert.equal(monogram("—"), "?");
});
