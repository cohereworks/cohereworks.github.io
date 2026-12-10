#!/usr/bin/env node
// Capsule ingestion: the drop-in path by which a new version of a project
// capsule (.cohere/site/project.json in a project repository) reaches the site.
//
//   node scripts/ingest-capsules.mjs                 # refresh catalog/ from GitHub (needs `gh` with read access)
//   node scripts/ingest-capsules.mjs --check         # report drift, write nothing; exit 1 on drift
//   node scripts/ingest-capsules.mjs --transport local --root .. [--ref origin/main | --ref WORKTREE]
//
// For every repository in catalog/sources.json it reads the capsule at one
// commit, validates it against schema/project-card.schema.json, copies only the
// declared hero asset, and rewrites catalog/projects.json. A repository that is
// unreachable, has no capsule, or has an invalid capsule keeps its previous
// entry untouched: the site never invents or overwrites project claims. Every
// run that writes appends one record to catalog/ledger.jsonl and regenerates
// catalog/SNAPSHOT.md from the ledger.
//
// Exit codes: 0 ok; 1 drift found by --check; 2 a capsule was rejected or a
// registered repository has neither a capsule nor an existing entry.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  LEDGER_SCHEMA, REPO_ROOT, assetProblems, capsuleOf, readJson, readLedger, sha256, validateCapsule
} from "./lib/catalog.mjs";
import { renderSnapshot } from "./snapshot-report.mjs";

function parseArgs(argv) {
  const options = { transport: "github", root: path.resolve(REPO_ROOT, ".."), ref: null, check: false, catalogDir: path.join(REPO_ROOT, "catalog"), now: null };
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    const value = () => {
      index += 1;
      if (argv[index] === undefined) throw new Error(`${flag} needs a value`);
      return argv[index];
    };
    if (flag === "--check") options.check = true;
    else if (flag === "--transport") options.transport = value();
    else if (flag === "--root") options.root = path.resolve(value());
    else if (flag === "--ref") options.ref = value();
    else if (flag === "--catalog-dir") options.catalogDir = path.resolve(value());
    else if (flag === "--now") options.now = value();
    else throw new Error(`unknown argument: ${flag}`);
  }
  if (!["github", "local"].includes(options.transport)) throw new Error(`unknown transport: ${options.transport}`);
  return options;
}

function run(command, args, cwd) {
  return execFileSync(command, args, { cwd, stdio: ["ignore", "pipe", "pipe"], maxBuffer: 16 * 1024 * 1024 });
}

// Transport: local checkouts under --root, read at a git ref (default
// origin/main) so a moving working tree cannot leak into the snapshot.
function localTransport({ root, ref }) {
  const wanted = ref || "origin/main";
  return {
    describe: `local checkouts under ${path.relative(process.cwd(), root) || "."} at ${wanted}`,
    ref: wanted,
    resolve(repository) {
      const dir = path.join(root, repository.split("/")[1]);
      if (!fs.existsSync(dir)) return { reachable: false, reason: "no local checkout" };
      if (wanted === "WORKTREE") {
        return {
          reachable: true, commit: null, visibility: null,
          read: file => { const full = path.join(dir, file); return fs.existsSync(full) ? fs.readFileSync(full) : null; }
        };
      }
      let commit;
      try {
        commit = run("git", ["rev-parse", "--verify", "--quiet", `${wanted}^{commit}`], dir).toString().trim();
      } catch {
        return { reachable: false, reason: `ref ${wanted} not found in local checkout` };
      }
      return {
        reachable: true, commit, visibility: null,
        read: file => { try { return run("git", ["show", `${commit}:${file}`], dir); } catch { return null; } }
      };
    }
  };
}

// Transport: the GitHub REST API through the `gh` CLI, using whatever
// credentials `gh` already has. No token is stored in this repository.
function githubTransport({ ref }) {
  const api = args => run("gh", ["api", ...args]);
  return {
    describe: `GitHub API at ${ref || "each repository's default branch"}`,
    ref: ref || "default-branch",
    resolve(repository) {
      let meta;
      try {
        meta = JSON.parse(api([`repos/${repository}`]).toString());
      } catch (error) {
        const detail = `${error.stderr || ""}${error.stdout || ""}`;
        const reason = /404|Not Found/.test(detail) ? "not found or not readable with the available credentials" : "GitHub API request failed";
        return { reachable: false, reason };
      }
      let commit;
      try {
        commit = api([`repos/${repository}/commits/${encodeURIComponent(ref || meta.default_branch)}`, "--jq", ".sha"]).toString().trim();
      } catch {
        return { reachable: false, reason: `ref ${ref || meta.default_branch} not found` };
      }
      return {
        reachable: true, commit, visibility: meta.private ? "private" : "public",
        read: file => {
          try {
            const encoded = file.split("/").map(encodeURIComponent).join("/");
            return api(["-H", "Accept: application/vnd.github.raw", `repos/${repository}/contents/${encoded}?ref=${commit}`]);
          } catch {
            return null;
          }
        }
      };
    }
  };
}

export function ingest(options) {
  const { catalogDir } = options;
  const sources = readJson(path.join(catalogDir, "sources.json"));
  const catalogFile = path.join(catalogDir, "projects.json");
  const previous = fs.existsSync(catalogFile) ? readJson(catalogFile) : { projects: [] };
  const previousByRepo = new Map((previous.projects || []).map(project => [project.repository, project]));
  const transport = options.transport === "local" ? localTransport(options) : githubTransport(options);
  const capsulePath = sources.capsulePath || ".cohere/site/project.json";

  const results = [];
  const entries = [];
  const assets = new Map(); // path relative to catalogDir -> bytes
  let nextOrder = Math.max(0, ...(previous.projects || []).map(project => project.order || 0));

  const keepPrevious = (repository, visibility) => {
    const kept = previousByRepo.get(repository);
    if (!kept) return false;
    const entry = structuredClone(kept);
    if (!entry.source) entry.source = { kind: "bootstrap" };
    if (visibility) entry.repositoryVisibility = visibility;
    if (entry.hero?.publicPath) {
      const relative = entry.hero.publicPath.slice("catalog/".length);
      const file = path.join(catalogDir, relative);
      if (fs.existsSync(file)) assets.set(relative, fs.readFileSync(file));
    }
    entries.push(entry);
    return true;
  };

  for (const repository of sources.repositories) {
    const resolved = transport.resolve(repository);
    if (!resolved.reachable) {
      const kept = keepPrevious(repository, null);
      results.push({ repository, outcome: "unreachable", reason: resolved.reason, keptPreviousEntry: kept });
      continue;
    }
    const base = { repository, commit: resolved.commit, visibility: resolved.visibility || previousByRepo.get(repository)?.repositoryVisibility || "unknown" };
    const raw = resolved.read(capsulePath);
    if (raw === null) {
      const kept = keepPrevious(repository, resolved.visibility);
      results.push({ ...base, outcome: "no-capsule", keptPreviousEntry: kept });
      continue;
    }

    const capsuleSha256 = sha256(raw);
    let capsule = null;
    let errors = [];
    try {
      capsule = JSON.parse(raw.toString("utf8"));
      errors = validateCapsule(capsule);
    } catch (error) {
      errors = [`capsule is not valid JSON: ${error.message}`];
    }

    let hero = null;
    if (errors.length === 0 && capsule.hero) {
      const bytes = resolved.read(capsule.hero.path);
      if (bytes === null) {
        errors.push(`declared hero asset not found: ${capsule.hero.path}`);
      } else {
        errors.push(...assetProblems(capsule.hero.path, bytes));
        hero = { relative: `assets/${capsule.slug}/${path.posix.basename(capsule.hero.path)}`, bytes };
      }
    }
    if (errors.length === 0) {
      const clash = entries.find(entry => entry.slug === capsule.slug)
        || (previous.projects || []).find(project => project.slug === capsule.slug && project.repository !== repository);
      if (clash) errors.push(`slug "${capsule.slug}" is already used by ${clash.repository}`);
    }

    if (errors.length) {
      const kept = keepPrevious(repository, resolved.visibility);
      results.push({ ...base, outcome: "invalid", capsuleSha256, errors, keptPreviousEntry: kept });
      continue;
    }

    const before = previousByRepo.get(repository);
    const entry = {
      order: before?.order ?? (nextOrder += 10),
      repository,
      ...capsule,
      source: { kind: "capsule", ref: transport.ref, commit: resolved.commit, capsuleSha256 },
      repositoryVisibility: base.visibility
    };
    if (hero) {
      entry.hero = { ...capsule.hero, publicPath: `catalog/${hero.relative}`, sha256: sha256(hero.bytes) };
      assets.set(hero.relative, hero.bytes);
    }
    entries.push(entry);
    results.push({ ...base, outcome: "capsule", capsuleSha256 });
  }

  entries.sort((a, b) => a.order - b.order);
  const unplaced = results.filter(result => result.outcome !== "capsule" && !result.keptPreviousEntry);
  const rejected = results.filter(result => result.outcome === "invalid");

  // Drift: what a write would change, ignoring timestamps.
  const drift = [];
  for (const entry of entries) {
    const before = previousByRepo.get(entry.repository);
    if (!before) drift.push(`${entry.repository}: new entry`);
    else if (JSON.stringify(before) !== JSON.stringify(entry)) {
      const changed = before.source?.kind === "capsule" && entry.source.kind === "capsule"
        ? (before.source.commit && entry.source.commit && before.source.commit !== entry.source.commit
          ? `capsule changed (${before.source.commit.slice(0, 7)} -> ${entry.source.commit.slice(0, 7)})`
          : "capsule changed")
        : JSON.stringify(capsuleOf(before)) !== JSON.stringify(capsuleOf(entry)) ? "capsule content differs from the catalog entry" : "site metadata differs";
      drift.push(`${entry.repository}: ${changed}`);
    }
  }
  for (const [relative, bytes] of assets) {
    const file = path.join(catalogDir, relative);
    if (!fs.existsSync(file) || !fs.readFileSync(file).equals(bytes)) drift.push(`asset ${relative}: new or changed`);
  }
  const assetRoot = path.join(catalogDir, "assets");
  const existingAssets = fs.existsSync(assetRoot)
    ? fs.readdirSync(assetRoot, { recursive: true, withFileTypes: true }).filter(item => item.isFile())
      .map(item => path.relative(catalogDir, path.join(item.parentPath, item.name)).split(path.sep).join("/"))
    : [];
  const staleAssets = existingAssets.filter(relative => !assets.has(relative));
  for (const relative of staleAssets) drift.push(`asset ${relative}: no longer declared`);

  const ingestedAt = options.now || new Date().toISOString();
  if (!options.check) {
    for (const relative of staleAssets) fs.rmSync(path.join(catalogDir, relative));
    for (const [relative, bytes] of assets) {
      const file = path.join(catalogDir, relative);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, bytes);
    }
    if (fs.existsSync(assetRoot)) {
      for (const dir of fs.readdirSync(assetRoot)) {
        const full = path.join(assetRoot, dir);
        if (fs.statSync(full).isDirectory() && fs.readdirSync(full).length === 0) fs.rmdirSync(full);
      }
    }
    const catalog = { schemaVersion: 1, generatedBy: "scripts/ingest-capsules.mjs", generatedAt: ingestedAt, projects: entries };
    fs.writeFileSync(catalogFile, `${JSON.stringify(catalog, null, 2)}\n`);
    const record = { schema: LEDGER_SCHEMA, ingestedAt, transport: options.transport, ref: transport.ref, results };
    fs.appendFileSync(path.join(catalogDir, "ledger.jsonl"), `${JSON.stringify(record)}\n`);
    const ledger = readLedger(path.join(catalogDir, "ledger.jsonl"));
    fs.writeFileSync(path.join(catalogDir, "SNAPSHOT.md"), renderSnapshot({ catalog, ledger }));
  }
  return { transport: transport.describe, results, drift, rejected, unplaced, ingestedAt, entries };
}

function report(outcome, check) {
  const lines = [`capsule ingestion via ${outcome.transport}`];
  for (const result of outcome.results) {
    const commit = result.commit ? ` @ ${result.commit.slice(0, 7)}` : "";
    const kept = result.outcome === "capsule" ? "" : result.keptPreviousEntry ? "; previous entry kept" : "; NO ENTRY";
    const reason = result.reason ? ` (${result.reason})` : "";
    lines.push(`  ${result.outcome.padEnd(11)} ${result.repository}${commit}${reason}${kept}`);
    for (const error of result.errors || []) lines.push(`      - ${error}`);
  }
  const unverified = outcome.results.filter(result => result.outcome === "unreachable").length;
  if (unverified) lines.push(`${unverified} repositor${unverified === 1 ? "y was" : "ies were"} unreachable with the available credentials and could not be checked.`);
  if (check) {
    lines.push(outcome.drift.length ? `DRIFT: the catalog snapshot is behind its sources:` : "no drift among the reachable sources");
    for (const item of outcome.drift) lines.push(`  * ${item}`);
    if (outcome.drift.length) lines.push("Refresh with: npm run catalog:refresh (then commit catalog/).");
  } else {
    lines.push(`wrote projects.json and SNAPSHOT.md, appended ledger.jsonl (${outcome.drift.length} change${outcome.drift.length === 1 ? "" : "s"})`);
  }
  return lines.join("\n");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exit(64);
  }
  const outcome = ingest(options);
  console.log(report(outcome, options.check));
  if (outcome.rejected.length || outcome.unplaced.length) process.exitCode = 2;
  if (options.check && outcome.drift.length) process.exitCode = 1;
}
