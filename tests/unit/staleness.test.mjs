import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { REPO_ROOT } from "../../scripts/lib/catalog.mjs";
import { staleness } from "../../scripts/check-staleness.mjs";

const ledger = [{ ingestedAt: "2026-01-01T00:00:00.000Z" }, { ingestedAt: "2026-03-01T00:00:00.000Z" }];

test("a snapshot older than the limit is stale", () => {
  assert.equal(staleness(ledger, new Date("2026-03-20T00:00:00Z"), 45).stale, false);
  const late = staleness(ledger, new Date("2026-05-01T00:00:00Z"), 45);
  assert.equal(late.stale, true);
  assert.match(late.message, /61 days ago \(2026-03-01T00:00:00\.000Z\); limit is 45 days/);
  assert.equal(staleness([], new Date(), 45).stale, true);
});

test("the staleness command fails when stale and only warns with --warn", () => {
  const run = (...args) => spawnSync("node", ["scripts/check-staleness.mjs", ...args], { cwd: REPO_ROOT, encoding: "utf8" });
  const stale = run("--now", "2099-01-01T00:00:00.000Z");
  assert.equal(stale.status, 1);
  assert.match(stale.stdout, /CATALOG SNAPSHOT IS STALE/);
  assert.match(stale.stdout, /::error title=Catalog snapshot is stale::/);
  const warned = run("--now", "2099-01-01T00:00:00.000Z", "--warn");
  assert.equal(warned.status, 0);
  assert.match(warned.stdout, /::warning title=Catalog snapshot is stale::/);
});
