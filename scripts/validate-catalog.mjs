#!/usr/bin/env node
// Validate catalog/projects.json: every entry against the capsule schema, the
// site envelope, the published hero assets, and the ingestion ledger.
//   node scripts/validate-catalog.mjs [--catalog-dir <dir>]
import path from "node:path";
import { REPO_ROOT, loadCatalogDir, validateCatalog } from "./lib/catalog.mjs";

const args = process.argv.slice(2);
const dirFlag = args.indexOf("--catalog-dir");
const catalogDir = path.resolve(dirFlag >= 0 ? args[dirFlag + 1] : path.join(REPO_ROOT, "catalog"));

let loaded;
try {
  loaded = loadCatalogDir(catalogDir);
} catch (error) {
  console.error(`- ${error.message}`);
  process.exit(1);
}
const errors = validateCatalog(loaded);
if (errors.length) {
  console.error(errors.map(error => `- ${error}`).join("\n"));
  process.exit(1);
}

const { projects } = loaded.catalog;
const capsules = projects.filter(project => project.source.kind === "capsule").length;
console.log(`catalog ok: ${projects.length} projects (${capsules} from capsules, ${projects.length - capsules} bootstrap), ${new Set(projects.flatMap(project => project.tags)).size} tags`);
