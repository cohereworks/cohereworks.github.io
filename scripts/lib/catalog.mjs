// Catalog model shared by the validator, the capsule ingester, the snapshot
// report, and the tests.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validate } from "./schema.mjs";

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const CAPSULE_SCHEMA = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "schema", "project-card.schema.json"), "utf8"));
export const LEDGER_SCHEMA = "cohere/capsule-ledger@1";
export const MAX_ASSET_BYTES = 512 * 1024;

// Fields the site adds around a capsule when it projects it into the catalog.
const ENVELOPE_FIELDS = ["order", "repository", "source", "repositoryVisibility"];
const REPOSITORY = /^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9._-]+$/;
const COMMIT = /^[0-9a-f]{40}$/;
const SHA256 = /^[0-9a-f]{64}$/;

export function sha256(data) {
  return crypto.createHash("sha256").update(data).digest("hex");
}

export function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

export function readLedger(file) {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, "utf8").split("\n").filter(line => line.trim()).map((line, index) => {
    try {
      return JSON.parse(line);
    } catch (error) {
      throw new Error(`${path.basename(file)} line ${index + 1} is not JSON: ${error.message}`);
    }
  });
}

// The capsule as the project wrote it: a catalog entry minus what the site added.
export function capsuleOf(entry) {
  const capsule = structuredClone(entry);
  for (const field of ENVELOPE_FIELDS) delete capsule[field];
  if (capsule.hero) {
    delete capsule.hero.publicPath;
    delete capsule.hero.sha256;
  }
  return capsule;
}

export function validateCapsule(capsule) {
  if (capsule === null || typeof capsule !== "object" || Array.isArray(capsule)) return ["$ must be an object"];
  return validate(CAPSULE_SCHEMA, capsule);
}

// Curated assets are served from the site's own origin, so an SVG must be inert.
export function assetProblems(name, bytes) {
  const problems = [];
  if (bytes.length === 0) problems.push(`${name} is empty`);
  if (bytes.length > MAX_ASSET_BYTES) problems.push(`${name} is ${bytes.length} bytes; the limit is ${MAX_ASSET_BYTES}`);
  if (name.toLowerCase().endsWith(".svg")) {
    const text = bytes.toString("utf8");
    if (!/<svg[\s>]/i.test(text)) problems.push(`${name} is not an SVG document`);
    const banned = [
      [/<script[\s>/]/i, "a <script> element"],
      [/<foreignObject[\s>/]/i, "a <foreignObject> element"],
      [/\son[a-z]+\s*=/i, "an event-handler attribute"],
      [/javascript:/i, "a javascript: URL"],
      [/(?:href|src)\s*=\s*["']\s*(?:https?:)?\/\//i, "an external reference"],
      [/<!ENTITY/i, "an entity declaration"]
    ];
    for (const [pattern, what] of banned) {
      if (pattern.test(text)) problems.push(`${name} contains ${what}`);
    }
  }
  return problems;
}

export function validateCatalog({ catalog, sources, ledger = null, catalogDir = null }) {
  const errors = [];
  const sourceSet = new Set(sources.repositories || []);
  const slugs = new Set();
  const repositories = new Set();

  if (catalog.schemaVersion !== 1) errors.push("catalog schemaVersion must be 1");
  if (!Array.isArray(catalog.projects)) {
    errors.push("catalog projects must be an array");
    return errors;
  }
  if (catalog.projects.length === 0) errors.push("catalog projects must be non-empty");

  for (const [index, project] of catalog.projects.entries()) {
    const at = `projects[${index}]${project?.slug ? ` (${project.slug})` : ""}`;
    if (project === null || typeof project !== "object") { errors.push(`${at} must be an object`); continue; }

    if (typeof project.repository !== "string" || !REPOSITORY.test(project.repository)) {
      errors.push(`${at} repository must be "owner/name"`);
    } else {
      if (!sourceSet.has(project.repository)) errors.push(`${at} repository is not registered in catalog/sources.json: ${project.repository}`);
      if (repositories.has(project.repository)) errors.push(`${at} duplicate repository: ${project.repository}`);
      repositories.add(project.repository);
    }
    if (!Number.isFinite(project.order)) errors.push(`${at} order must be a number`);
    if (slugs.has(project.slug)) errors.push(`${at} duplicate slug: ${project.slug}`);
    slugs.add(project.slug);
    if (!["public", "private", "unknown", undefined].includes(project.repositoryVisibility)) {
      errors.push(`${at} repositoryVisibility must be public, private, or unknown`);
    }

    for (const error of validateCapsule(capsuleOf(project))) errors.push(`${at} ${error}`);

    const source = project.source;
    if (!source || !["capsule", "bootstrap"].includes(source.kind)) {
      errors.push(`${at} source.kind must be "capsule" or "bootstrap"`);
    } else if (source.kind === "capsule") {
      if (source.commit != null && !COMMIT.test(source.commit)) errors.push(`${at} source.commit must be a full commit id`);
      if (!SHA256.test(source.capsuleSha256 || "")) errors.push(`${at} source.capsuleSha256 must be a sha256 digest`);
    }

    const hero = project.hero;
    if (hero?.publicPath != null || hero?.sha256 != null) {
      if (source?.kind !== "capsule") errors.push(`${at} only a capsule-sourced entry may carry a published hero`);
      const expected = `catalog/assets/${project.slug}/`;
      if (typeof hero.publicPath !== "string" || !hero.publicPath.startsWith(expected) || hero.publicPath.includes("..")) {
        errors.push(`${at} hero.publicPath must be under ${expected}`);
      } else if (catalogDir) {
        const file = path.join(catalogDir, hero.publicPath.slice("catalog/".length));
        if (!fs.existsSync(file)) {
          errors.push(`${at} hero asset is missing: ${hero.publicPath}`);
        } else {
          const bytes = fs.readFileSync(file);
          if (sha256(bytes) !== hero.sha256) errors.push(`${at} hero asset does not match its recorded sha256: ${hero.publicPath}`);
          for (const problem of assetProblems(hero.publicPath, bytes)) errors.push(`${at} ${problem}`);
        }
      }
    } else if (hero && source?.kind === "capsule") {
      errors.push(`${at} capsule declares a hero but no asset was published for it`);
    }
  }

  const missing = [...sourceSet].filter(repo => !repositories.has(repo));
  if (missing.length) errors.push(`registered repositories missing from catalog: ${missing.join(", ")}`);

  if (ledger) {
    const last = ledger.at(-1);
    if (!last) {
      errors.push("catalog/ledger.jsonl has no ingestion record");
    } else {
      for (const [index, record] of ledger.entries()) {
        if (record.schema !== LEDGER_SCHEMA) errors.push(`ledger record ${index + 1} has schema ${record.schema}`);
        if (Number.isNaN(Date.parse(record.ingestedAt))) errors.push(`ledger record ${index + 1} has no valid ingestedAt`);
        if (index > 0 && Date.parse(record.ingestedAt) < Date.parse(ledger[index - 1].ingestedAt)) {
          errors.push(`ledger record ${index + 1} is older than the record before it (the ledger is append-only)`);
        }
      }
      if (catalog.generatedAt !== last.ingestedAt) {
        errors.push(`catalog generatedAt (${catalog.generatedAt}) does not match the last ledger record (${last.ingestedAt}); run npm run catalog:refresh`);
      }
      const latest = latestCapsuleRecords(ledger);
      for (const project of catalog.projects) {
        if (project?.source?.kind !== "capsule") continue;
        const record = latest.get(project.repository);
        if (!record) {
          errors.push(`${project.slug}: no ledger record of the capsule this entry was built from`);
        } else if (record.capsuleSha256 !== project.source.capsuleSha256 || (record.commit ?? null) !== (project.source.commit ?? null)) {
          errors.push(`${project.slug}: catalog entry does not match the latest ledger record for ${project.repository}`);
        }
      }
    }
  }
  return errors;
}

// repository -> most recent ledger result in which a capsule was ingested.
export function latestCapsuleRecords(ledger) {
  const latest = new Map();
  for (const record of ledger) {
    for (const result of record.results || []) {
      if (result.outcome === "capsule") latest.set(result.repository, { ...result, ingestedAt: record.ingestedAt });
    }
  }
  return latest;
}

export function loadCatalogDir(catalogDir) {
  return {
    catalogDir,
    catalog: readJson(path.join(catalogDir, "projects.json")),
    sources: readJson(path.join(catalogDir, "sources.json")),
    ledger: readLedger(path.join(catalogDir, "ledger.jsonl"))
  };
}
