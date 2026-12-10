// Demo regression gate (rc1 contract 2a): every storyboard scene replays and
// meets its `expect`; every scene names defending tests; every defending test
// exists, is not skipped, and is run by the command ordinary CI gates on; and
// the README's feature claims and the storyboard agree.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { ROOT, STEP_OPS, loadStoryboard, runStoryboard } from "../demo/run.mjs";

const storyboard = loadStoryboard();
const read = relative => fs.readFileSync(path.join(ROOT, relative), "utf8");
const testNames = source => [...source.matchAll(/^test\("((?:[^"\\]|\\.)*)"/gm)].map(match => match[1]);

test("the storyboard is well formed", () => {
  assert.equal(storyboard.schema, "cohere/demo-storyboard@1");
  assert.ok(storyboard.title.length > 0);
  assert.ok(storyboard.scenes.length > 0);
  const ids = storyboard.scenes.map(scene => scene.id);
  assert.equal(new Set(ids).size, ids.length, "scene ids are unique");
  for (const scene of storyboard.scenes) {
    assert.match(scene.id, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    assert.ok(scene.narration.trim().length >= 20, `${scene.id}: narration`);
    assert.ok(["browser", "command"].includes(scene.action.kind), `${scene.id}: action kind`);
    if (scene.action.kind === "browser") {
      assert.equal(scene.action.steps[0].op, "goto", `${scene.id}: starts from a fresh page load`);
      for (const step of scene.action.steps) assert.ok(STEP_OPS.includes(step.op), `${scene.id}: step ${step.op}`);
      assert.ok(Array.isArray(scene.expect) && scene.expect.length > 0, `${scene.id}: expect`);
    } else {
      assert.ok(Array.isArray(scene.action.run) && scene.action.run.length > 0, `${scene.id}: run`);
      assert.equal(typeof scene.expect.exitCode, "number", `${scene.id}: expect.exitCode`);
    }
  }
});

test("every scene replays and meets its expectations", async () => {
  const results = await runStoryboard();
  assert.equal(results.length, storyboard.scenes.length);
  const failed = results.filter(result => !result.ok).map(result => `${result.id}: ${result.failures.join("; ")}`);
  assert.deepEqual(failed, []);
});

test("every scene is defended by tests that exist and gate CI", () => {
  const scripts = JSON.parse(read("package.json")).scripts;
  // What `npm test` runs, by expanding the npm scripts it chains.
  const gated = [scripts.test, scripts["test:unit"], scripts["test:browser"]].join(" ");
  assert.match(scripts.test, /npm run test:unit/);
  assert.match(scripts.test, /npm run test:browser/);
  for (const workflow of [".github/workflows/ci.yml", ".github/workflows/release.yml"]) {
    assert.match(read(workflow), /^\s*- run: npm test$/m, `${workflow} must run npm test`);
  }
  assert.match(gated, /tests\/storyboard\.test\.mjs/, "this regression test is itself part of the gate");

  for (const scene of storyboard.scenes) {
    assert.ok(Array.isArray(scene.defended_by) && scene.defended_by.length > 0, `${scene.id} has no defending test`);
    for (const id of scene.defended_by) {
      const [file, name] = id.split("::");
      assert.ok(file && name, `${scene.id}: test id "${id}" must be <file>::<test name>`);
      assert.ok(fs.existsSync(path.join(ROOT, file)), `${scene.id}: ${file} does not exist`);
      const source = read(file);
      assert.ok(testNames(source).includes(name), `${scene.id}: no test named "${name}" in ${file}`);
      assert.ok(!/\b(?:test|it|describe)\.(?:skip|todo|only)\b|\{\s*(?:skip|todo|only)\s*:/.test(source), `${file} must not skip, defer, or isolate tests`);
      const pattern = `${path.posix.dirname(file)}/*.test.mjs`;
      assert.ok(gated.includes(pattern) || gated.includes(file), `${scene.id}: ${file} is not run by npm test`);
    }
  }
});

test("README feature claims and the storyboard agree", () => {
  const readme = read("README.md");
  const section = readme.split(/^## Features$/m)[1]?.split(/^## /m)[0];
  assert.ok(section, "README has a Features section");
  const bullets = section.split("\n").filter(line => line.startsWith("- "));
  assert.ok(bullets.length > 0);
  const ids = new Set(storyboard.scenes.map(scene => scene.id));
  const claimed = new Set();
  for (const bullet of bullets) {
    const scenes = [...(bullet.match(/\(scenes?: ([^)]+)\)/)?.[1] || "").matchAll(/`([^`]+)`/g)].map(match => match[1]);
    assert.ok(scenes.length > 0, `feature claim names no demo scene: ${bullet}`);
    for (const scene of scenes) {
      assert.ok(ids.has(scene), `README names a scene the storyboard does not have: ${scene}`);
      claimed.add(scene);
    }
  }
  assert.deepEqual([...ids].filter(id => !claimed.has(id)), [], "every scene backs a README feature claim");
});
