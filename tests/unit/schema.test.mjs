import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { capsuleOf, validateCapsule } from "../../scripts/lib/catalog.mjs";
import { validate } from "../../scripts/lib/schema.mjs";

const read = relative => JSON.parse(fs.readFileSync(new URL(`../../${relative}`, import.meta.url), "utf8"));
const valid = () => read("demo/fixtures/sources/aurora/.cohere/site/project.json");

test("real-shaped capsules validate and malformed ones are rejected", () => {
  assert.deepEqual(validateCapsule(valid()), []);
  assert.deepEqual(validateCapsule({ schemaVersion: 1, slug: "a", title: "A", summary: "s", kind: "tool", status: { state: "seed" }, tags: ["x"] }), []);

  const broken = [
    [capsule => { delete capsule.summary; }, /missing required property "summary"/],
    [capsule => { capsule.schemaVersion = 2; }, /schemaVersion must equal 1/],
    [capsule => { capsule.slug = "Not A Slug"; }, /\$\.slug must match/],
    [capsule => { capsule.kind = "startup"; }, /\$\.kind must be one of/],
    [capsule => { capsule.status.state = "finished"; }, /\$\.status\.state must be one of/],
    [capsule => { capsule.status.detail = "x".repeat(241); }, /at most 240 characters \(has 241\)/],
    [capsule => { capsule.summary = "x".repeat(321); }, /at most 320 characters/],
    [capsule => { capsule.tags = []; }, /at least 1 items/],
    [capsule => { capsule.tags = ["a", "a"]; }, /must not contain duplicates/],
    [capsule => { capsule.tags = ["Has Space"]; }, /\$\.tags\[0\] must match/],
    [capsule => { capsule.extra = true; }, /unknown property "extra"/],
    [capsule => { capsule.slots.demo = { label: "x" }; }, /\$\.slots\.demo needs one of: path, url/],
    [capsule => { capsule.slots.demo = { label: "x", url: "javascript:alert(1)" }; }, /\$\.slots\.demo\.url must match/],
    [capsule => { capsule.slots.spec.path = "/etc/passwd"; }, /\$\.slots\.spec\.path must match/],
    [capsule => { capsule.slots.spec.path = "docs/../../secret"; }, /\$\.slots\.spec\.path must match/],
    [capsule => { capsule.slots.spec.command = "make"; }, /unknown property "command"/],
    [capsule => { capsule.slots.other = { label: "x", path: "y" }; }, /unknown property "other"/],
    [capsule => { capsule.hero.path = "docs/screenshot.png"; }, /\$\.hero\.path must match/],
    [capsule => { capsule.hero.path = ".cohere/site/assets/../../secret.svg"; }, /\$\.hero\.path must match/],
    [capsule => { delete capsule.hero.alt; }, /missing required property "alt"/],
    [capsule => { capsule.title = 7; }, /\$\.title must be string/]
  ];
  for (const [mutate, expected] of broken) {
    const capsule = valid();
    mutate(capsule);
    const errors = validateCapsule(capsule);
    assert.ok(errors.some(error => expected.test(error)), `expected ${expected}, got ${JSON.stringify(errors)}`);
  }
  assert.deepEqual(validateCapsule([]), ["$ must be an object"]);
});

test("the tests slot may carry a command, as the capsule contract says", () => {
  const capsule = valid();
  assert.equal(capsule.slots.tests.command, "npm test");
  assert.deepEqual(validateCapsule(capsule), []);
});

test("the validator refuses schema keywords it does not implement", () => {
  assert.throws(() => validate({ type: "string", format: "uri" }, "x"), /unsupported schema keyword: format/);
  assert.throws(() => validate({ $ref: "other.json#/x" }, "x"), /unsupported \$ref/);
});

test("the demo fixture catalog is made of schema-valid capsules", () => {
  for (const project of read("demo/fixtures/catalog.json").projects) {
    assert.deepEqual(validateCapsule(capsuleOf(project)), [], project.slug);
  }
});
