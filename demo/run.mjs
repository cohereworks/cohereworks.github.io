#!/usr/bin/env node
// Demo storyboard runner (schema cohere/demo-storyboard@1).
//
//   node demo/run.mjs            # replay every scene and check its `expect`
//   node demo/run.mjs --record   # also record demo/out/: demo.webm (narration
//                                # burned in as captions), narration.vtt,
//                                # transcript.json, frames/<scene>.png
//
// Browser scenes drive the real site, served unbuilt from the repository root.
// A scene's `catalog` picks what catalog/projects.json answers with:
//   "fixture" (default) demo/fixtures/catalog.json, fictional and stable;
//   "live"    the committed catalog; "error" an HTTP 500; "empty" no projects.
// Command scenes run a process in the repository root and show its output.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startServer } from "../scripts/serve.mjs";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const STORYBOARD = path.join(ROOT, "demo", "storyboard.json");
const VIDEO_SIZE = { width: 1280, height: 720 };

export function loadStoryboard(file = STORYBOARD) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

export function catalogBody(mode) {
  if (mode === "live") return fs.readFileSync(path.join(ROOT, "catalog", "projects.json"), "utf8");
  if (mode === "empty") return JSON.stringify({ schemaVersion: 1, projects: [] });
  return fs.readFileSync(path.join(ROOT, "demo", "fixtures", "catalog.json"), "utf8");
}

// Install the catalog switch on a page or context. Returns a setter for the mode.
export async function routeCatalog(target, initial = "fixture") {
  let mode = initial;
  await target.route("**/catalog/projects.json", route => {
    if (mode === "error") return route.fulfill({ status: 500, contentType: "text/plain", body: "unavailable" });
    return route.fulfill({ status: 200, contentType: "application/json", body: catalogBody(mode) });
  });
  return next => { mode = next; };
}

const STEPS = {
  goto: (page, step, base) => page.goto(base + step.path, { waitUntil: "networkidle" }),
  click: (page, step) => page.click(step.selector),
  check: (page, step) => page.check(step.selector, { force: true }),
  uncheck: (page, step) => page.uncheck(step.selector, { force: true }),
  select: (page, step) => page.selectOption(step.selector, step.value),
  press: (page, step) => page.keyboard.press(step.key),
  focus: (page, step) => page.focus(step.selector),
  scrollTo: (page, step) => page.locator(step.selector).first().scrollIntoViewIfNeeded()
};
export const STEP_OPS = Object.keys(STEPS);

async function checkBrowserExpectation(page, item) {
  if (item.url !== undefined) {
    const search = new URL(page.url()).search;
    return search === item.url ? null : `expected URL query "${item.url}", got "${search}"`;
  }
  const locator = page.locator(item.selector);
  const label = `"${item.selector}"`;
  if (item.count !== undefined) {
    const count = await locator.count();
    return count === item.count ? null : `expected ${item.count} of ${label}, found ${count}`;
  }
  if (item.countFromLiveCatalog) {
    const expected = JSON.parse(catalogBody("live")).projects.length;
    const count = await locator.count();
    return count === expected ? null : `expected ${expected} of ${label} (one per catalog entry), found ${count}`;
  }
  if (item.texts !== undefined) {
    const texts = (await locator.allTextContents()).map(text => text.replace(/\s+/g, " ").trim());
    return JSON.stringify(texts) === JSON.stringify(item.texts) ? null : `expected ${label} texts ${JSON.stringify(item.texts)}, got ${JSON.stringify(texts)}`;
  }
  if (item.text !== undefined || item.includes !== undefined) {
    const text = ((await locator.first().textContent()) || "").replace(/\s+/g, " ").trim();
    if (item.text !== undefined) return text === item.text ? null : `expected ${label} text "${item.text}", got "${text}"`;
    return text.includes(item.includes) ? null : `expected ${label} to include "${item.includes}", got "${text}"`;
  }
  if (item.attr !== undefined) {
    const value = await locator.first().getAttribute(item.attr);
    return value === item.equals ? null : `expected ${label} ${item.attr}="${item.equals}", got "${value}"`;
  }
  if (item.visible !== undefined) {
    const visible = (await locator.count()) > 0 && await locator.first().isVisible();
    return visible === item.visible ? null : `expected ${label} visible=${item.visible}`;
  }
  if (item.checked !== undefined) {
    const checked = await locator.first().isChecked();
    return checked === item.checked ? null : `expected ${label} checked=${item.checked}`;
  }
  if (item.focused !== undefined) {
    const focused = await locator.first().evaluate(element => element === document.activeElement);
    return focused === item.focused ? null : `expected ${label} focused=${item.focused}`;
  }
  return `unknown expectation: ${JSON.stringify(item)}`;
}

function runCommandScene(scene) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cohere-demo-"));
  try {
    if (scene.action.setup?.copy) {
      fs.cpSync(path.join(ROOT, scene.action.setup.copy), path.join(tmp, "catalog"), { recursive: true });
    }
    const [command, ...args] = scene.action.run.map(part => part.replaceAll("{tmp}", tmp));
    const result = spawnSync(command, args, { cwd: ROOT, encoding: "utf8" });
    const stdout = (result.stdout || "").replaceAll(tmp, "{tmp}");
    const stderr = (result.stderr || "").replaceAll(tmp, "{tmp}");
    const failures = [];
    const expect = scene.expect || {};
    if (expect.exitCode !== undefined && result.status !== expect.exitCode) failures.push(`expected exit code ${expect.exitCode}, got ${result.status}`);
    for (const [stream, text] of [["stdout", stdout], ["stderr", stderr]]) {
      for (const needle of expect[stream]?.includes || []) {
        if (!text.includes(needle)) failures.push(`expected ${stream} to include "${needle}"`);
      }
    }
    return { failures, display: scene.action.run.join(" "), exitCode: result.status, stdout, stderr };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

const escapeHtml = text => String(text).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

function terminalPage(result) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Command</title><style>
    body { margin: 0; background: #111211; color: #e8e9e5; font: 15px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; }
    pre { margin: 0; padding: 28px 32px 140px; white-space: pre-wrap; }
    .prompt { color: #7fc797; } .exit { color: #d9bc68; }
  </style></head><body><pre><span class="prompt">$ ${escapeHtml(result.display)}</span>
${escapeHtml(result.stdout)}${escapeHtml(result.stderr)}<span class="exit">exit code ${result.exitCode}</span></pre></body></html>`;
}

async function showCaption(page, index, total, narration) {
  await page.evaluate(({ index, total, narration }) => {
    document.querySelector("#demo-caption")?.remove();
    const caption = document.createElement("div");
    caption.id = "demo-caption";
    caption.style.cssText = "position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:99999;width:min(92vw,1100px);"
      + "padding:14px 20px;border-radius:14px;background:rgba(12,13,12,.92);color:#fff;font:500 19px/1.4 system-ui,sans-serif;"
      + "box-shadow:0 6px 30px rgba(0,0,0,.35)";
    const counter = document.createElement("span");
    counter.textContent = `${index}/${total}  `;
    counter.style.cssText = "opacity:.6;font-variant-numeric:tabular-nums";
    caption.append(counter, document.createTextNode(narration));
    document.body.append(caption);
  }, { index, total, narration });
}

const vttTime = ms => {
  const pad = (value, size = 2) => String(Math.floor(value)).padStart(size, "0");
  return `${pad(ms / 3_600_000)}:${pad((ms / 60_000) % 60)}:${pad((ms / 1000) % 60)}.${pad(ms % 1000, 3)}`;
};

export async function runStoryboard({ record = false, outDir = path.join(ROOT, "demo", "out"), storyboard = loadStoryboard(), log = () => {} } = {}) {
  const { chromium } = await import("playwright");
  const site = await startServer({ root: ROOT });
  const browser = await chromium.launch();
  if (record) {
    fs.rmSync(outDir, { recursive: true, force: true });
    fs.mkdirSync(path.join(outDir, "frames"), { recursive: true });
  }
  const context = await browser.newContext({
    viewport: VIDEO_SIZE,
    colorScheme: "light",
    reducedMotion: "reduce",
    ...(record ? { recordVideo: { dir: outDir, size: VIDEO_SIZE } } : {})
  });
  const setCatalog = await routeCatalog(context);
  const page = await context.newPage();
  const started = Date.now();
  const results = [];

  try {
    for (const [index, scene] of storyboard.scenes.entries()) {
      const failures = [];
      const begin = Date.now() - started;
      let output = null;
      try {
        if (scene.action.kind === "browser") {
          setCatalog(scene.action.catalog || "fixture");
          await page.setViewportSize(scene.action.viewport || VIDEO_SIZE);
          for (const step of scene.action.steps) {
            if (!STEPS[step.op]) throw new Error(`unknown step op: ${step.op}`);
            await STEPS[step.op](page, step, site.url);
          }
          for (const item of scene.expect || []) {
            const failure = await checkBrowserExpectation(page, item);
            if (failure) failures.push(failure);
          }
        } else if (scene.action.kind === "command") {
          output = runCommandScene(scene);
          failures.push(...output.failures);
          if (record) {
            await page.setViewportSize(VIDEO_SIZE);
            await page.setContent(terminalPage(output));
          }
        } else {
          failures.push(`unknown action kind: ${scene.action.kind}`);
        }
      } catch (error) {
        failures.push(error.message.split("\n")[0]);
      }
      if (record) {
        await showCaption(page, index + 1, storyboard.scenes.length, scene.narration);
        await page.waitForTimeout(Math.max(3500, scene.narration.length * 55));
        await page.screenshot({ path: path.join(outDir, "frames", `${String(index + 1).padStart(2, "0")}-${scene.id}.png`) });
      }
      const result = { id: scene.id, ok: failures.length === 0, failures, narration: scene.narration, startMs: begin, endMs: Date.now() - started };
      if (output) Object.assign(result, { command: output.display, exitCode: output.exitCode, stdout: output.stdout });
      results.push(result);
      log(`${result.ok ? "ok  " : "FAIL"} ${scene.id}${failures.map(failure => `\n       ${failure}`).join("")}`);
    }
  } finally {
    await context.close();
    await browser.close();
    await site.close();
  }

  if (record) {
    const video = await page.video().path();
    fs.renameSync(video, path.join(outDir, "demo.webm"));
    const cues = results.map((result, index) => `${index + 1}\n${vttTime(result.startMs)} --> ${vttTime(result.endMs)}\n${result.narration}\n`);
    fs.writeFileSync(path.join(outDir, "narration.vtt"), `WEBVTT\n\n${cues.join("\n")}`);
    fs.writeFileSync(path.join(outDir, "transcript.json"), `${JSON.stringify({ schema: storyboard.schema, title: storyboard.title, scenes: results }, null, 2)}\n`);
  }
  return results;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const record = process.argv.includes("--record");
  const results = await runStoryboard({ record, log: line => console.log(line) });
  const failed = results.filter(result => !result.ok);
  console.log(`${results.length - failed.length}/${results.length} scenes passed${record ? "; artifacts in demo/out/" : ""}`);
  process.exit(failed.length ? 1 : 0);
}
