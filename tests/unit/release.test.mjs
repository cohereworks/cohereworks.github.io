import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { REPO_ROOT } from "../../scripts/lib/catalog.mjs";

const read = relative => fs.readFileSync(path.join(REPO_ROOT, relative), "utf8");
const release = JSON.parse(read(".cohere/release.json"));

test("the candidate version is stated consistently", () => {
  assert.equal(JSON.parse(read("package.json")).version, release.candidate);
  assert.ok(read("CHANGELOG.md").includes(`## ${release.candidate}`));
  assert.ok(read("RELEASE.md").includes(release.candidate));
  assert.equal(release.classification, "product");
  assert.ok(read("RELEASE.md").includes("**product**"));
});

test("the delivery gate fails exactly while an owner decision is open", () => {
  const gate = (...args) => spawnSync("python3", ["scripts/license_gate.py", ...args], { cwd: REPO_ROOT, encoding: "utf8" });
  const open = release.license.status !== "decided" || !["public", "private"].includes(release.delivery);
  const strict = gate();
  assert.equal(strict.status, open ? 1 : 0);
  if (open) assert.match(strict.stdout, /DELIVERY BLOCKED: OWNER DECISION REQUIRED/);
  assert.equal(gate("--warn").status, 0, "ordinary CI only warns");
});

test("only the release workflow enforces the delivery gate, after the technical gates", () => {
  const ci = read(".github/workflows/ci.yml");
  assert.match(ci, /python3 scripts\/license_gate\.py --warn/);
  assert.ok(!/license_gate\.py\s*$/m.test(ci), "ordinary CI must not hard-fail on the license decision");
  const workflow = read(".github/workflows/release.yml");
  assert.match(workflow, /owner-decisions:\s*\n\s*needs: gates/);
  assert.match(workflow, /run: python3 scripts\/license_gate\.py\s*$/m);
  for (const file of fs.readdirSync(path.join(REPO_ROOT, ".github", "workflows"))) {
    const text = read(`.github/workflows/${file}`);
    assert.match(text, /^permissions:\n  contents: read$/m, `${file} is read-only`);
    assert.ok(!text.includes("secrets."), `${file} uses no repository secrets`);
    for (const runner of text.matchAll(/runs-on: (.+)/g)) assert.equal(runner[1], "blacksmith-2vcpu-ubuntu-2404");
  }
});
