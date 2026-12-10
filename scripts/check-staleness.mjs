#!/usr/bin/env node
// Staleness check: how old is the last capsule ingestion recorded in the ledger?
//   node scripts/check-staleness.mjs [--max-age-days 45] [--warn] [--now <iso>]
// Exit 1 when older than the limit (0 with --warn, for ordinary CI).
import path from "node:path";
import { fileURLToPath } from "node:url";
import { REPO_ROOT, readLedger } from "./lib/catalog.mjs";

export function staleness(ledger, now, maxAgeDays) {
  const last = ledger.at(-1);
  if (!last) return { stale: true, message: "the ledger has no ingestion record" };
  const ageDays = (now.getTime() - Date.parse(last.ingestedAt)) / 86_400_000;
  const rounded = Math.max(0, Math.floor(ageDays));
  return {
    stale: ageDays > maxAgeDays,
    ageDays,
    message: `last capsule ingestion was ${rounded} day${rounded === 1 ? "" : "s"} ago (${last.ingestedAt}); limit is ${maxAgeDays} days`
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const valueOf = (flag, fallback) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : fallback);
  const warn = args.includes("--warn");
  const maxAgeDays = Number(valueOf("--max-age-days", "45"));
  const now = new Date(valueOf("--now", new Date().toISOString()));
  const result = staleness(readLedger(path.join(REPO_ROOT, "catalog", "ledger.jsonl")), now, maxAgeDays);
  if (!result.stale) {
    console.log(`catalog snapshot is fresh: ${result.message}`);
  } else {
    console.log(`CATALOG SNAPSHOT IS STALE: ${result.message}`);
    console.log("Refresh with: npm run catalog:refresh (see README, 'Refreshing the catalog').");
    console.log(`::${warn ? "warning" : "error"} title=Catalog snapshot is stale::${result.message}`);
    if (!warn) process.exit(1);
  }
}
