# Release status: 1.0.0-rc.1

## Classification

**product**: the organization site and project gallery is software with a definable V1 scope. It reports no research findings of its own, so no research write-up applies (rc1 contract 2b).

## Stop condition

**rc1 reached** (contract section 3, condition 1): every requirement of section 2 that applies holds, and only owner decisions remain. They are listed under "Owner decisions" below.

## V1 scope

Assumptions made about what V1 is, stated so they can be corrected:

1. V1 is a single static page, served unbuilt by GitHub Pages, whose gallery is a projection of project capsules under PROJECT-CAPSULE.md v1.
2. The gallery renders every validated catalog entry with kind, lifecycle status, summary, tags, hero, and demo/spec/tests/repository links; filters by tags (all selected must match); sorts by curated order, name, or lifecycle; keeps that state in the URL; and states absence, provenance, and failure honestly.
3. Capsules reach the site through one ingestion command run by a maintainer, validated against the schema, recorded in a ledger, and checked for drift and staleness. Unattended aggregation of private repositories is outside V1 because it needs a credential only the owner can grant.
4. Project detail pages, search, and any server-side component are outside V1.

The feature list in the README is the complete V1 claim; each item names the demo scenes that show it.

## How section 2 is met

| Requirement | Where |
| --- | --- |
| 2a storyboard | `demo/storyboard.json` (20 scenes: 16 browser, 4 command) |
| 2a runner and animation | `demo/run.mjs`; `npm run demo:record` writes `demo/out/demo.webm` (captioned), `narration.vtt`, `transcript.json`, frames. The release workflow records and uploads it. |
| 2a regression test in ordinary CI | `tests/storyboard.test.mjs`, part of `npm test`: replays every scene, checks every `defended_by` test exists, is not skipped, and is run by `npm test`, and checks the README feature list against the scenes |
| 2b research write-up | not applicable (product) |
| 2c closed bounds | "Open residue" below |
| 2d indexical dependencies | declared place: `catalog/SNAPSHOT.md` (generated) and `catalog/sources.json`; rerun: `npm run catalog:refresh`, plus the scheduled and dispatchable `Capsule staleness` workflow; ledger: `catalog/ledger.jsonl` (append-only); generated report rebuilt from the ledger with a CI up-to-date check (`npm run validate`) |
| 2e license and delivery gate | `scripts/license_gate.py`, `.cohere/release.json`, `.github/workflows/release.yml`; ordinary CI runs the gate with `--warn` |

## Owner decisions

1. **License.** None is chosen; `.cohere/release.json` records `license.status: "undecided"`, so the release workflow fails on the owner-decision job, and only there. Delivery is recorded as `public` because the repository is already public and served by GitHub Pages.
2. **Merge.** Merging this branch to `main` changes the live site. In particular it publishes the summaries, status text, and hero images of five project capsules whose repositories are private. The capsule contract defines these as curated public-facing material, and the catalog on `main` already names those repositories, but the content is new to the public site and should be reviewed before merging.
3. **Tag.** `v1.0.0-rc.1` after the merge, if wanted. The tag triggers the release workflow.

## Open residue

- **Unattended refresh of private capsules.** The scheduled workflow uses the default read-only token and cannot read private repositories, so for them freshness depends on a maintainer running `npm run catalog:refresh`; the 45-day age limit is the backstop. Next step: the owner decides whether to install a read-only GitHub App (contents and metadata) on the project repositories; the ingester would then run in a workflow that opens a pull request. This needs a secret and a broader workflow permission, so it was not added.
- **Client Source Reconstruction capsule is rejected.** Its `status.detail` is 252 characters; the schema limit is 240. The entry therefore remains the older bootstrap text. Next step: the project shortens the field, or the owner raises the limit in `schema/project-card.schema.json`.
- **Three registered repositories were not reachable** from the environment that produced this snapshot (`chat-export-kit`, `tupac`, `browser-execution-ledger`). Their bootstrap entries are unchanged and unverified. Next step: run the refresh with credentials that can read them.
- **Five reachable repositories publish no capsule** (`searillion`, `idc-vision-roundtrip`, `idc-formal-diagram-roundtrip`, `idc-image-workbench`, `idc-lab`). Their cards are hand-written bootstrap entries from the initial repository inspection and may be out of date; the cards say so. Next step: each project publishes a capsule.
- **Links into private repositories** return "not found" for visitors without organization access. Cards label private repositories, but the links remain. Next step: decide whether such links should be hidden for the public.
- **The workflows added here that do not run on a branch push are unverified in GitHub Actions**: `Release gate` (tag or manual) and `Capsule staleness` (schedule or manual, default branch only). Their commands were run locally. Next step: dispatch each once after merge.
- **No audio narration.** The animation carries narration as burned-in captions and a WebVTT file; no voice track is synthesized.
- **Accessibility coverage is basic.** Automated checks cover labels, landmarks, heading order, keyboard operation, focus visibility, and text contrast. No screen-reader session or full WCAG audit was performed.
- **Schema validator is a subset.** `scripts/lib/schema.mjs` implements only the JSON Schema keywords the capsule schema uses and refuses others.
