import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { REPO_ROOT, loadCatalogDir, readLedger, validateCatalog } from "../../scripts/lib/catalog.mjs";
import { ingest } from "../../scripts/ingest-capsules.mjs";

const FIXTURE_SOURCES = path.join(REPO_ROOT, "demo", "fixtures", "sources");
const FIXTURE_CATALOG = path.join(REPO_ROOT, "demo", "fixtures", "ingest-catalog");

function workspace(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cohere-ingest-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const catalogDir = path.join(dir, "catalog");
  fs.cpSync(FIXTURE_CATALOG, catalogDir, { recursive: true });
  const root = path.join(dir, "sources");
  fs.cpSync(FIXTURE_SOURCES, root, { recursive: true });
  return { dir, catalogDir, root };
}
const options = (space, extra = {}) => ({ transport: "local", ref: "WORKTREE", root: space.root, catalogDir: space.catalogDir, check: false, now: "2026-01-15T12:00:00.000Z", ...extra });
const outcomeOf = (result, name) => result.results.find(item => item.repository === `example-org/${name}`);
const snapshotFiles = dir => Object.fromEntries(fs.readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter(item => item.isFile()).map(item => { const file = path.join(item.parentPath, item.name); return [path.relative(dir, file), fs.readFileSync(file, "hex")]; }));

test("a valid capsule replaces its entry and publishes only the declared hero", t => {
  const space = workspace(t);
  // A file the capsule does not declare must never be copied.
  fs.writeFileSync(path.join(space.root, "aurora", ".cohere", "site", "assets", "undeclared.svg"), "<svg xmlns='http://www.w3.org/2000/svg'/>");
  const result = ingest(options(space));
  assert.equal(outcomeOf(result, "aurora").outcome, "capsule");
  const { catalog } = loadCatalogDir(space.catalogDir);
  const aurora = catalog.projects.find(project => project.slug === "aurora");
  const capsule = JSON.parse(fs.readFileSync(path.join(space.root, "aurora", ".cohere", "site", "project.json"), "utf8"));
  assert.equal(aurora.summary, capsule.summary);
  assert.deepEqual(aurora.slots, capsule.slots);
  assert.equal(aurora.order, 10, "curated order is site-owned and preserved");
  assert.equal(aurora.source.kind, "capsule");
  assert.match(aurora.source.capsuleSha256, /^[0-9a-f]{64}$/);
  assert.equal(aurora.hero.publicPath, "catalog/assets/aurora/aurora.svg");
  assert.deepEqual(fs.readdirSync(path.join(space.catalogDir, "assets"), { recursive: true }).sort(), ["aurora", path.join("aurora", "aurora.svg")]);
});

test("invalid, missing, and unreachable capsules keep the previous entry", t => {
  const space = workspace(t);
  const before = loadCatalogDir(space.catalogDir).catalog.projects;
  const result = ingest(options(space));
  assert.equal(outcomeOf(result, "borealis").outcome, "invalid");
  assert.match(outcomeOf(result, "borealis").errors.join(), /\$\.status\.state must be one of/);
  assert.equal(outcomeOf(result, "cinder").outcome, "no-capsule");
  assert.equal(outcomeOf(result, "delta").outcome, "unreachable");
  assert.equal(result.rejected.length, 1);
  const after = loadCatalogDir(space.catalogDir).catalog.projects;
  for (const slug of ["borealis", "cinder", "delta"]) {
    assert.deepEqual(after.find(project => project.slug === slug), before.find(project => project.slug === slug), slug);
  }
});

test("each write appends a ledger record and the result validates", t => {
  const space = workspace(t);
  ingest(options(space));
  ingest(options(space, { now: "2026-02-01T00:00:00.000Z" }));
  const ledger = readLedger(path.join(space.catalogDir, "ledger.jsonl"));
  assert.equal(ledger.length, 2);
  assert.deepEqual(ledger.map(record => record.ingestedAt), ["2026-01-15T12:00:00.000Z", "2026-02-01T00:00:00.000Z"]);
  assert.deepEqual(ledger[0].results.map(item => item.outcome), ["capsule", "invalid", "no-capsule", "unreachable"]);
  assert.deepEqual(validateCatalog(loadCatalogDir(space.catalogDir)), []);
  const snapshot = fs.readFileSync(path.join(space.catalogDir, "SNAPSHOT.md"), "utf8");
  assert.match(snapshot, /\| Aurora Replay \| `example-org\/aurora` \| capsule \|/);
  assert.match(snapshot, /capsule rejected: \$\.status\.state must be one of/);
  assert.equal(snapshot.match(/\| local \| `WORKTREE` \|/g).length, 2);
});

test("check mode reports drift without writing", t => {
  const space = workspace(t);
  const before = snapshotFiles(space.catalogDir);
  const behind = ingest(options(space, { check: true }));
  assert.deepEqual(behind.drift, [
    "example-org/aurora: capsule content differs from the catalog entry",
    "asset assets/aurora/aurora.svg: new or changed"
  ]);
  assert.deepEqual(snapshotFiles(space.catalogDir), before);

  ingest(options(space));
  assert.deepEqual(ingest(options(space, { check: true })).drift, []);

  const capsuleFile = path.join(space.root, "aurora", ".cohere", "site", "project.json");
  const capsule = JSON.parse(fs.readFileSync(capsuleFile, "utf8"));
  capsule.status.label = "Active · v2";
  fs.writeFileSync(capsuleFile, JSON.stringify(capsule));
  assert.deepEqual(ingest(options(space, { check: true })).drift, ["example-org/aurora: capsule changed"]);
});

test("a capsule that drops its hero removes the published asset", t => {
  const space = workspace(t);
  ingest(options(space));
  const capsuleFile = path.join(space.root, "aurora", ".cohere", "site", "project.json");
  const capsule = JSON.parse(fs.readFileSync(capsuleFile, "utf8"));
  delete capsule.hero;
  fs.writeFileSync(capsuleFile, JSON.stringify(capsule));
  ingest(options(space, { now: "2026-02-01T00:00:00.000Z" }));
  assert.equal(fs.existsSync(path.join(space.catalogDir, "assets", "aurora")), false);
  assert.deepEqual(validateCatalog(loadCatalogDir(space.catalogDir)), []);
});

test("unsafe or missing hero assets and slug collisions reject the capsule", t => {
  const space = workspace(t);
  const site = path.join(space.root, "aurora", ".cohere", "site");
  fs.writeFileSync(path.join(site, "assets", "aurora.svg"), '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  let result = ingest(options(space, { check: true }));
  assert.match(outcomeOf(result, "aurora").errors.join(), /contains a <script> element/);

  fs.rmSync(path.join(site, "assets", "aurora.svg"));
  result = ingest(options(space, { check: true }));
  assert.match(outcomeOf(result, "aurora").errors.join(), /declared hero asset not found/);

  const capsule = JSON.parse(fs.readFileSync(path.join(site, "project.json"), "utf8"));
  delete capsule.hero;
  capsule.slug = "cinder";
  fs.writeFileSync(path.join(site, "project.json"), JSON.stringify(capsule));
  result = ingest(options(space, { check: true }));
  assert.match(outcomeOf(result, "aurora").errors.join(), /slug "cinder" is already used by example-org\/cinder/);

  fs.writeFileSync(path.join(site, "project.json"), "{ not json");
  result = ingest(options(space, { check: true }));
  assert.match(outcomeOf(result, "aurora").errors.join(), /not valid JSON/);
});

test("a git ref is read from committed history, not the moving working tree", t => {
  const space = workspace(t);
  const repo = path.join(space.root, "aurora");
  const git = (...args) => execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false", ...args], { cwd: repo, encoding: "utf8" });
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-q", "-m", "capsule");
  const commit = git("rev-parse", "HEAD").trim();
  const capsuleFile = path.join(repo, ".cohere", "site", "project.json");
  const capsule = JSON.parse(fs.readFileSync(capsuleFile, "utf8"));
  fs.writeFileSync(capsuleFile, JSON.stringify({ ...capsule, title: "Uncommitted working-tree edit" }));

  const result = ingest(options(space, { ref: "main" }));
  assert.equal(outcomeOf(result, "aurora").commit, commit);
  // Sources that are not git repositories cannot resolve the ref.
  assert.equal(outcomeOf(result, "borealis").outcome, "unreachable");
  const aurora = loadCatalogDir(space.catalogDir).catalog.projects.find(project => project.slug === "aurora");
  assert.equal(aurora.title, "Aurora Replay");
  assert.equal(aurora.source.commit, commit);
});

test("the command line reports outcomes and uses distinct exit codes", t => {
  const space = workspace(t);
  const run = (...args) => spawnSync("node", ["scripts/ingest-capsules.mjs", "--transport", "local", "--ref", "WORKTREE", "--root", space.root, "--catalog-dir", space.catalogDir, ...args], { cwd: REPO_ROOT, encoding: "utf8" });
  const check = run("--check");
  assert.equal(check.status, 1);
  assert.match(check.stdout, /DRIFT: the catalog snapshot is behind its sources/);
  const write = run();
  assert.equal(write.status, 2, "a rejected capsule is a non-zero exit");
  assert.match(write.stdout, /invalid {5}example-org\/borealis/);
  fs.rmSync(path.join(space.root, "borealis"), { recursive: true });
  const clean = run("--check");
  assert.equal(clean.status, 0);
  assert.match(clean.stdout, /no drift among the reachable sources/);
  assert.equal(run("--bogus").status, 64);
});
