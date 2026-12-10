# Changelog

## 1.0.0-rc.1 - 2026-12-10

First release candidate of the site and project gallery.

### Added

- Capsule ingestion (`scripts/ingest-capsules.mjs`): reads each registered repository's capsule at one commit, validates it, copies only the declared hero asset, and rewrites the catalog. Unreachable, missing, or invalid capsules keep the previous entry.
- Append-only ingestion ledger (`catalog/ledger.jsonl`) and a provenance report generated from it (`catalog/SNAPSHOT.md`), with a CI check that the report is current.
- Drift check (`npm run catalog:check`), staleness check (`scripts/check-staleness.mjs`), and a scheduled read-only `Capsule staleness` workflow.
- Catalog validation against the capsule JSON Schema (dependency-free validator), published asset hashes, and the ledger.
- Gallery: provenance line on every card, "private repository" label, explicit "No demo / No spec / No tests" for unfilled slots, a catalog snapshot line, an empty-catalog state, an error notice when the catalog cannot be loaded, and a no-JavaScript notice.
- Accessibility: skip link, labeled tag fieldset, list semantics for tags and links, labeled cards, visible focus rings, status text for screen readers.
- Demo storyboard (`demo/storyboard.json`), a runner that replays it and records a captioned animation, and a regression test tying every scene to defending tests.
- Unit and browser test suites; CI installs Chromium and runs them.
- Release gate workflow, `.cohere/release.json`, `RELEASE.md`.

### Changed

- The catalog was refreshed from project capsules: five entries now come from capsules (Alignment Lab, Causal Transparency Lab, GEAR, Spread LEQs, Statistical Text Watermark Workbench), three with hero images; nine remain bootstrap entries and are labeled as such.
- Slot links of capsule-sourced entries point at the capsule's commit instead of the default branch.
- Unknown tags or sort orders in a URL are ignored instead of producing an empty gallery.
- Long status labels wrap instead of being clipped.
- CI also runs on `claude/**` branches.

### Fixed

- The capsule schema rejected the `command` field on the tests slot that the capsule contract allows.
- Slot URLs are restricted to `http(s)`; the page no longer renders other URL schemes as links. Slot and hero paths must be repository-relative without `..`.
