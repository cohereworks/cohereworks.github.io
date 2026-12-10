import {
  countLabel, escapeHtml, filterProjects, parseState, renderCard,
  serializeState, snapshotSummary, sortProjects, tagCounts
} from "./gallery-core.js";

const state = { projects: [], tags: new Set(), sort: "curated" };

const els = {
  grid: document.querySelector("#project-grid"),
  tags: document.querySelector("#tag-cloud-items"),
  sort: document.querySelector("#sort"),
  count: document.querySelector("#result-count"),
  clear: document.querySelector("#clear-filters"),
  empty: document.querySelector("#empty-state"),
  emptyClear: document.querySelector("#empty-clear"),
  loading: document.querySelector("#gallery-loading"),
  error: document.querySelector("#gallery-error"),
  filters: document.querySelector(".filters"),
  controls: document.querySelector(".gallery-controls"),
  snapshot: document.querySelector("#catalog-snapshot")
};

function applyUrl() {
  const query = serializeState(state);
  history.replaceState(null, "", query ? `?${query}` : location.pathname);
}

function buildTagCloud() {
  els.tags.innerHTML = tagCounts(state.projects).map(([tag, count]) => {
    const id = `tag-${tag}`;
    return `<span class="tag-choice">
      <input type="checkbox" id="${escapeHtml(id)}" value="${escapeHtml(tag)}" ${state.tags.has(tag) ? "checked" : ""}>
      <label for="${escapeHtml(id)}"><span>${escapeHtml(tag)}</span><span class="tag-count" aria-hidden="true">${count}</span><span class="visually-hidden">, ${count} project${count === 1 ? "" : "s"}</span></label>
    </span>`;
  }).join("");

  els.tags.querySelectorAll("input").forEach(input => {
    input.addEventListener("change", () => {
      input.checked ? state.tags.add(input.value) : state.tags.delete(input.value);
      applyUrl();
      render();
    });
  });
}

function clearFilters() {
  state.tags.clear();
  els.tags.querySelectorAll("input:checked").forEach(input => { input.checked = false; });
  applyUrl();
  render();
}

function render() {
  const projects = sortProjects(filterProjects(state.projects, state.tags), state.sort);
  els.grid.innerHTML = projects.map(renderCard).join("");
  els.count.textContent = countLabel(projects.length, state.projects.length);
  const total = state.projects.length;
  els.empty.dataset.visible = String(projects.length === 0);
  els.empty.dataset.reason = total === 0 ? "empty-catalog" : "no-match";
  els.empty.querySelector("#empty-message").textContent = total === 0
    ? "No projects are published in the catalog yet."
    : "No project matches all selected tags.";
  els.emptyClear.hidden = total === 0;
  els.clear.hidden = state.tags.size === 0;
}

async function boot() {
  const response = await fetch("catalog/projects.json", { cache: "no-cache" });
  if (!response.ok) throw new Error(`catalog fetch failed: ${response.status}`);
  const data = await response.json();
  if (!Array.isArray(data.projects)) throw new Error("catalog has no project list");
  state.projects = data.projects;

  const knownTags = tagCounts(state.projects).map(([tag]) => tag);
  Object.assign(state, parseState(location.search, knownTags));
  els.sort.value = state.sort;
  applyUrl();

  if (matchMedia("(max-width: 760px)").matches && state.tags.size === 0) {
    els.filters?.removeAttribute("open");
  }

  buildTagCloud();
  render();
  els.loading.hidden = true;
  els.controls.hidden = state.projects.length === 0;
  els.snapshot.textContent = snapshotSummary(data);

  els.sort.addEventListener("change", () => {
    state.sort = els.sort.value;
    applyUrl();
    render();
  });
  els.clear.addEventListener("click", clearFilters);
  els.emptyClear.addEventListener("click", clearFilters);
}

boot().catch(error => {
  console.error(error);
  els.loading.hidden = true;
  els.controls.hidden = true;
  els.count.textContent = "";
  els.error.hidden = false;
});
