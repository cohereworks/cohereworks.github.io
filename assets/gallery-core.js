// Pure gallery logic: no DOM access, so the same module runs in the browser
// (imported by gallery.js) and under `node --test` (tests/unit/).

export const STATUS_ORDER = { active: 0, migrating: 1, seed: 2, paused: 3, archived: 4 };
export const SORTS = ["curated", "title", "status"];
export const SLOT_NAMES = [
  ["demo", "Demo"],
  ["spec", "Spec"],
  ["tests", "Tests"]
];

export function escapeHtml(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

// Only http(s) links are ever rendered; anything else (javascript:, data:, ...)
// is treated as absent.
export function safeUrl(value) {
  if (typeof value !== "string") return null;
  return /^https?:\/\/[^\s]+$/i.test(value) ? value : null;
}

export function repoUrl(project) {
  return `https://github.com/${project.repository}`;
}

function refOf(project) {
  return project.source?.commit || project.ref || "main";
}

export function pathUrl(project, path) {
  const clean = String(path).replace(/^\/+/, "");
  const isTree = clean.endsWith("/");
  const ref = encodeURIComponent(refOf(project)).replace(/%2F/g, "/");
  const encoded = clean.split("/").map(encodeURIComponent).join("/");
  return `${repoUrl(project)}/${isTree ? "tree" : "blob"}/${ref}/${encoded}`;
}

export function slotUrl(project, slot) {
  if (slot.url) return safeUrl(slot.url);
  if (slot.path) return pathUrl(project, slot.path);
  return null;
}

export function monogram(title) {
  const words = String(title).replace(/[^A-Za-z0-9 ]/g, " ").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 5).toUpperCase();
  return words.slice(0, 4).map(word => word[0]).join("").toUpperCase();
}

export function tagCounts(projects) {
  const counts = new Map();
  for (const project of projects) {
    for (const tag of project.tags || []) counts.set(tag, (counts.get(tag) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

// Multiple selected tags narrow by ALL selected tags.
export function filterProjects(projects, tags) {
  const selected = [...tags];
  if (selected.length === 0) return [...projects];
  return projects.filter(project => selected.every(tag => (project.tags || []).includes(tag)));
}

export function sortProjects(projects, sort) {
  const sorted = [...projects];
  if (sort === "title") {
    sorted.sort((a, b) => a.title.localeCompare(b.title));
  } else if (sort === "status") {
    sorted.sort((a, b) =>
      (STATUS_ORDER[a.status?.state] ?? 99) - (STATUS_ORDER[b.status?.state] ?? 99)
      || a.title.localeCompare(b.title));
  } else {
    sorted.sort((a, b) => (a.order ?? 9999) - (b.order ?? 9999));
  }
  return sorted;
}

// URL query string -> state. Unknown sorts fall back to curated; when the set
// of known tags is supplied, unknown tags are dropped so a stale link cannot
// leave the gallery filtered by something no chip represents.
export function parseState(search, knownTags) {
  const params = new URLSearchParams(search);
  let tags = [...new Set(params.getAll("tag"))];
  if (knownTags) {
    const known = new Set(knownTags);
    tags = tags.filter(tag => known.has(tag));
  }
  const sort = SORTS.includes(params.get("sort")) ? params.get("sort") : "curated";
  return { tags: new Set(tags), sort };
}

export function serializeState(state) {
  const params = new URLSearchParams();
  [...state.tags].sort().forEach(tag => params.append("tag", tag));
  if (state.sort !== "curated") params.set("sort", state.sort);
  return params.toString();
}

export function countLabel(shown, total) {
  if (total === 0) return "No projects";
  return `${shown} of ${total} project${total === 1 ? "" : "s"}`;
}

export function snapshotSummary(catalog) {
  const projects = catalog.projects || [];
  const capsules = projects.filter(project => project.source?.kind === "capsule").length;
  const bootstrap = projects.length - capsules;
  const parts = [`${capsules} from project capsule${capsules === 1 ? "" : "s"}`];
  if (bootstrap) parts.push(`${bootstrap} bootstrap entr${bootstrap === 1 ? "y" : "ies"} awaiting a capsule`);
  const date = typeof catalog.generatedAt === "string" ? catalog.generatedAt.slice(0, 10) : null;
  return `Catalog snapshot${date ? ` of ${date}` : ""}: ${parts.join(", ")}.`;
}

function renderHero(project) {
  if (project.hero?.publicPath) {
    return `<img src="${escapeHtml(project.hero.publicPath)}" alt="${escapeHtml(project.hero.alt)}" loading="lazy">`;
  }
  return `<div class="card-fallback" aria-hidden="true"><div class="card-monogram">${escapeHtml(monogram(project.title))}</div></div>`;
}

function renderSlot(project, key, name) {
  const slot = project.slots?.[key];
  const url = slot ? slotUrl(project, slot) : null;
  if (!url) {
    return `<li><span class="card-link card-link-missing" data-slot="${key}" data-missing="true">No ${name.toLowerCase()}</span></li>`;
  }
  const description = slot.command ? `${slot.label} (${slot.command})` : slot.label;
  return `<li><a class="card-link" data-slot="${key}" href="${escapeHtml(url)}" title="${escapeHtml(description)}" aria-label="${escapeHtml(`${name}: ${description}`)}">${name}</a></li>`;
}

function renderProvenance(project) {
  const notes = [];
  if (project.source?.kind === "capsule") {
    const commit = String(project.source.commit || "");
    notes.push(commit
      ? `Project capsule at <a href="${escapeHtml(`${repoUrl(project)}/commit/${encodeURIComponent(commit)}`)}"><code>${escapeHtml(commit.slice(0, 7))}</code></a>`
      : "Project capsule");
  } else {
    notes.push("Bootstrap entry: this project has not published a capsule yet");
  }
  if (project.repositoryVisibility === "private") {
    notes.push("Private repository: links need organization access");
  }
  return `<p class="card-provenance" data-source="${escapeHtml(project.source?.kind || "bootstrap")}">${notes.join(" · ")}</p>`;
}

export function renderCard(project) {
  const status = project.status || { state: "seed" };
  const tags = (project.tags || []).map(tag => `<li class="card-tag">${escapeHtml(tag)}</li>`).join("");
  return `
    <article class="project-card" data-slug="${escapeHtml(project.slug)}" aria-labelledby="card-title-${escapeHtml(project.slug)}">
      <div class="card-hero">
        ${renderHero(project)}
        <span class="card-kind">${escapeHtml(project.kind)}</span>
      </div>
      <div class="card-body">
        <div class="card-title-row">
          <h3 class="card-title" id="card-title-${escapeHtml(project.slug)}"><a href="${escapeHtml(repoUrl(project))}">${escapeHtml(project.title)}</a></h3>
          <span class="status" data-state="${escapeHtml(status.state)}">
            <span class="status-dot" aria-hidden="true"></span><span class="visually-hidden">Status: </span>${escapeHtml(status.label || status.state)}
          </span>
        </div>
        <p class="card-summary">${escapeHtml(project.summary)}</p>
        ${status.detail ? `<p class="card-detail">${escapeHtml(status.detail)}</p>` : ""}
        <ul class="card-tags" aria-label="Tags">${tags}</ul>
        <nav aria-label="${escapeHtml(project.title)} links">
          <ul class="card-links">
            ${SLOT_NAMES.map(([key, name]) => renderSlot(project, key, name)).join("\n            ")}
            <li><a class="card-link" data-slot="repo" href="${escapeHtml(repoUrl(project))}" aria-label="${escapeHtml(`${project.title} repository`)}">Repo</a></li>
          </ul>
        </nav>
        ${renderProvenance(project)}
      </div>
    </article>`;
}
