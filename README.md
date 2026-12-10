# cohereworks.github.io

High-agency collaboration across substrates.

This repository is the COHERE organization site and project gallery, served by GitHub Pages from `main` at <https://cohereworks.github.io/>. It is a static site with **no build step**: `index.html`, `assets/`, and `catalog/` are served exactly as committed.

The gallery is a projection of project-owned *capsules* (`.cohere/site/project.json` in each project repository) under the contract in [PROJECT-CAPSULE.md](PROJECT-CAPSULE.md). The site validates and displays what projects publish; it does not invent or overwrite project claims.

Release status: `1.0.0-rc.1`, see [RELEASE.md](RELEASE.md) and [CHANGELOG.md](CHANGELOG.md).

## Features

Every claim below is shown by a scene of the demo storyboard ([demo/storyboard.json](demo/storyboard.json)) and defended by tests that gate CI. What is not listed here is not claimed.

- One card per entry of the committed catalog snapshot, rendered without a build step (scene: `live-gallery`).
- A card shows the capsule's hero image, kind, lifecycle status, summary, tags, and links to its demo, spec, tests, and repository (scene: `card-anatomy`).
- Absence is stated: a missing hero is a plain monogram, and an unfilled slot reads "No demo", "No spec", or "No tests" (scene: `honest-empty-slots`).
- Each card states its provenance (capsule commit, or hand-written bootstrap entry), private repositories are labeled, and a snapshot line summarizes the catalog (scene: `provenance`).
- Tag filtering with per-tag counts; multiple tags narrow to projects carrying all of them (scenes: `filter-one-tag`, `filter-all-tags`).
- A plain empty state when nothing matches, with one-click clearing of filters (scenes: `no-match`, `clear-filters`).
- Sorting by curated order, name, or lifecycle (scenes: `sort-by-name`, `sort-by-lifecycle`).
- Filter and sort live in the URL, so a view can be shared; unknown tags or sorts in a link are ignored (scenes: `shareable-url`, `stale-link`).
- On narrow screens the filter panel starts collapsed (scene: `mobile-filters`).
- Keyboard operation: a skip link and checkbox-based tag chips (scene: `keyboard-filter`).
- Honest failure states when the catalog cannot be loaded or is empty (scenes: `catalog-unavailable`, `empty-catalog`).
- One command validates the catalog against the capsule schema, the published assets, and the ingestion ledger (scene: `validate-catalog`).
- One command ingests new capsule versions; invalid, missing, or unreachable capsules keep the previous entry (scene: `ingest-capsules`).
- Drift and staleness checks tell when the snapshot is behind its sources or too old (scenes: `detect-drift`, `detect-staleness`).

## Develop and test

Requirements: Node 22. The site itself needs nothing; the tests use Playwright's Chromium.

```sh
npm ci
npx playwright install chromium   # once
npm start                         # preview at http://127.0.0.1:8080
npm test                          # catalog validation, unit tests, browser tests, demo replay
```

`npm test` is the CI gate (`.github/workflows/ci.yml`). Tests live in `tests/unit/` (pure logic, schema, ingestion), `tests/browser/` (the real page in Chromium, including accessibility basics: labels, landmarks, heading order, keyboard operation, and WCAG AA text contrast in light and dark schemes), and `tests/storyboard.test.mjs` (the demo regression gate).

## Demo

```sh
npm run demo          # replay all scenes and check their expectations
npm run demo:record   # also write demo/out/: demo.webm, narration.vtt, transcript.json, frames/
```

`demo/out/demo.webm` is the narrated animation: a Playwright recording of every scene with its narration burned in as captions; `narration.vtt` carries the same narration as timed cues for a voice-over. No synthesized audio track is produced. Scenes other than `live-gallery` run against the fictional fixture catalog in `demo/fixtures/` so the demo does not change when the real catalog does.

## Refreshing the catalog

`catalog/projects.json` is a snapshot of capsules that change in other repositories. The single declared place naming the versions currently shown is [catalog/SNAPSHOT.md](catalog/SNAPSHOT.md), generated from the append-only ledger `catalog/ledger.jsonl`.

To ingest new capsule versions:

```sh
npm run catalog:check     # read-only: report what a refresh would change
npm run catalog:refresh   # rewrite catalog/projects.json, catalog/assets/, SNAPSHOT.md; append ledger.jsonl
npm test
git add catalog && git commit   # publishing happens when the commit reaches main
```

Both commands read each repository in `catalog/sources.json` through the GitHub API using the `gh` CLI and whatever credentials it already has; read access to the project repositories is required because most of them are private. Nothing is stored in this repository. To read local checkouts instead (siblings of this directory, at their `origin/main`), add `-- --transport local`.

For each repository the ingester reads the capsule at one commit, validates it against `schema/project-card.schema.json`, and copies only the hero asset the capsule declares (size-limited; SVGs must be inert). If a repository is unreachable, has no capsule, or has an invalid capsule, its previous entry is kept unchanged and the reason is recorded in the ledger and in `SNAPSHOT.md`. A rejected capsule makes the command exit with status 2.

To add a project: add its repository to `catalog/sources.json`, publish a capsule in that repository, and run the refresh. Curated card order is site-owned (`order` in the catalog) and preserved across refreshes.

Staleness is checked in three places: ordinary CI warns when the last ingestion is older than 45 days; the release workflow fails on it; and the scheduled `Capsule staleness` workflow fails on age or on drift in any source it can read. That workflow uses only the default read-only token, so it cannot see private repositories: for those, the age limit and the manual refresh above are the check. Automatic refresh of private capsules needs a read-only credential (see "Authentication boundary" in the capsule contract) and is an open owner decision recorded in RELEASE.md.

## Release gate

`.github/workflows/release.yml` runs every technical gate and then `scripts/license_gate.py`, which fails while an owner decision in `.cohere/release.json` is open. No license has been chosen for this repository yet, so that gate currently fails by design. Ordinary CI only warns, and the Pages deployment is not affected.
