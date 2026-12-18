import createSpglibWasm from "./vendor/spglibjs/spglib.mjs";
import { analyzeLattice, firstZone, parseCustomPath, parseNamedPath, standardPath } from "./brillouin-zone-math.mjs";
import { BrillouinZoneView } from "./brillouin-zone-view.mjs";

const byId = id => document.getElementById(`bz-${id}`);
const latticeForm = byId("lattice-form");
const latticeStatus = byId("lattice-status");
const pathStatus = byId("path-status");
const outputStatus = byId("output-status");
const fileInput = byId("cif");
const groupInput = byId("spacegroup");
const centeringInput = byId("centering");
const conventionInput = byId("convention");
const customForm = byId("custom-form");
const customFormat = byId("custom-format");
const customReference = byId("custom-reference");
const customFields = { named: byId("named-path"), coordinates: byId("custom-path") };
const exampleInput = byId("example");
const copyButton = byId("copy");
const saveButton = byId("save");
const resetLabels = byId("reset-labels");

const axes = ["a", "b", "c", "alpha", "beta", "gamma"];
const examples = {
  silicon: [5.431, 5.431, 5.431, 90, 90, 90, "Fd-3m"],
  cubic: [4, 4, 4, 90, 90, 90, "Pm-3m"],
  iron: [2.866, 2.866, 2.866, 90, 90, 90, "Im-3m"],
  hexagonal: [3.2, 3.2, 5.2, 90, 90, 120, "P 63/mmc"],
  tetragonal: [4, 4, 6, 90, 90, 90, "I 4/mmm"],
  monoclinic: [4, 5, 7, 90, 105, 90, "C 2/c"],
  triclinic: [4, 5, 7, 86, 103, 109, "P -1"]
};

const styles = {};
const view = new BrillouinZoneView(byId("canvas"), byId("labels"), moved => {
  resetLabels.disabled = !moved;
});
let spglib;
let lattice;
let zone;
let activePath;
let currentCif;
const appliedCustom = { named: null, coordinates: null };
const autoFilled = { named: "", coordinates: "" };
let latestFile = 0;

function setStatus(element, message, error = false) {
  element.textContent = message;
  element.dataset.error = String(error);
}

function format(value) {
  return Math.abs(value) < 5e-8 ? "0" : Number(value.toPrecision(7)).toString();
}

function fillTable(id, rows) {
  const fragment = document.createDocumentFragment();
  for (const [name, ...coords] of rows) {
    const row = document.createElement("tr");
    const label = document.createElement("th");
    label.scope = "row";
    label.textContent = name;
    row.append(label);
    coords.forEach(value => { row.insertCell().textContent = format(value); });
    fragment.append(row);
  }
  byId(id).replaceChildren(fragment);
}

function pathSequence(path) {
  return (path?.sections || []).map(section => section.map(node => node.label).join("–")).join(" | ");
}

function publishPath(path, { resetCamera = false, resetLabelPositions = false } = {}) {
  activePath = path;
  const sections = path?.sections || [];
  view.setScene({ zone, reciprocal: lattice.reciprocal, sections },
    { resetCamera, resetLabels: resetLabelPositions });
  byId("path-sequence").textContent = pathSequence(path);
  const unique = new Map(sections.flat().map(node => [node.label, node]));
  fillTable("point-table", [...unique.values()].map(({ label, k }) => [label, ...k]));
  byId("symmetry").textContent = [
    `${lattice.groupName} (No. ${lattice.groupNumber})`,
    path?.key || lattice.bravais
  ].join(" · ");
  byId("empty").hidden = true;
  copyButton.disabled = false;
  saveButton.disabled = false;
}

function resolveCustomPath(text, newLattice = false) {
  const mode = customFormat.value;
  const named = mode === "named";
  if (!named && text !== null) return parseCustomPath(text, lattice.reciprocal);

  byId("available-points").textContent = "";
  const reference = standardPath(lattice, customReference.value);
  if (named) {
    byId("available-points").textContent = `Available points · ${reference.points.map(point => point.label).join(", ")}`;
    if (text !== null) return parseNamedPath(text, reference);
  }

  const seed = !named && !newLattice && activePath ? activePath : reference;
  const field = customFields[mode];
  if (!field.value || field.value === autoFilled[mode]) {
    autoFilled[mode] = named ? pathSequence(seed) : seed.sections.map(section => section.map(node =>
      [node.label, ...node.k.map(value => Math.abs(value) < 5e-13 ? 0 : Number(value.toPrecision(12)))].join(" "))
      .join("\n")).join("\n\n");
    field.value = autoFilled[mode];
  }
  return { sections: seed.sections, key: "Custom" };
}

function showPath({ newLattice = false } = {}) {
  if (!lattice) return;
  try {
    const convention = conventionInput.value;
    const path = convention === "custom"
      ? resolveCustomPath(appliedCustom[customFormat.value], newLattice)
      : standardPath(lattice, convention);
    publishPath(path, { resetCamera: newLattice, resetLabelPositions: true });
    setStatus(pathStatus, "");
  } catch (error) {
    if (newLattice || !activePath) publishPath(null, { resetCamera: newLattice, resetLabelPositions: true });
    setStatus(pathStatus, `${error.message}${!newLattice && activePath ? " Showing the previous path." : ""}`, true);
  }
}

function applyLattice(input, source) {
  const next = analyzeLattice(input, spglib);
  const nextZone = firstZone(next.reciprocal);
  lattice = next;
  zone = nextZone;
  currentCif = source;
  fillTable("basis-table", lattice.reciprocal.map((axis, index) => [`b${index + 1}`, ...axis]));
  showPath({ newLattice: true });
  const sourceMessage = source
    ? `Loaded ${source.filename}. ${next.useSites ? "Symmetry determined from atomic positions." : "Lattice and symmetry read from the CIF."}`
    : "Lattice applied.";
  const mismatch = next.groupChanged ? ` Detected ${next.groupName} (No. ${next.groupNumber}) from the supplied sites.` : "";
  setStatus(latticeStatus, sourceMessage + mismatch);
}

function readLatticeForm() {
  const cell = Object.fromEntries(axes.map(key => [key, byId(key).valueAsNumber]));
  const group = groupInput.value.trim();
  const centering = centeringInput.value;
  const source = currentCif?.group === group && centering === "auto" ? currentCif : null;
  return {
    cell, group, centering, source,
    hall: source?.hall, atoms: source?.atoms, symmetryOperations: source?.symmetryOperations
  };
}

function updateFromForm() {
  if (!spglib) return;
  const input = readLatticeForm();
  try {
    applyLattice(input, input.source);
  } catch (error) {
    setStatus(latticeStatus, `${error.message}${lattice ? " Showing the previous lattice." : ""}`, true);
  }
}

latticeForm.addEventListener("submit", event => {
  event.preventDefault();
  latestFile += 1;
  updateFromForm();
});

function writeCell(cell) {
  for (const key of axes) byId(key).value = cell[key];
}

exampleInput.addEventListener("change", () => {
  const preset = examples[exampleInput.value];
  if (!preset) return;
  latestFile += 1;
  currentCif = null;
  groupInput.value = preset[6];
  centeringInput.value = "auto";
  writeCell(Object.fromEntries(axes.map((key, index) => [key, preset[index]])));
  updateFromForm();
});

for (const key of [...axes, "spacegroup", "centering"]) {
  byId(key).addEventListener("input", () => {
    latestFile += 1;
    exampleInput.value = "";
  });
}

byId("load-cif").addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", async () => {
  const file = fileInput.files[0];
  fileInput.value = "";
  if (!file || !spglib) return;
  const request = ++latestFile;
  try {
    const data = window.parseCif(await file.text());
    if (request !== latestFile) return;
    const cell = Object.fromEntries(axes.map(key => [key, data[key]]));
    if (axes.some(key => !Number.isFinite(cell[key]))) {
      throw new Error("The CIF must contain all six unit-cell parameters.");
    }
    if (data.incompleteAtomSites?.length || data.incompleteSymmetryOperations) {
      throw new Error("The CIF contains incomplete atomic positions or symmetry operations.");
    }
    const group = data.spaceGroupNameRaw || data.spaceGroupName || String(data.spaceGroupNumber || "");
    const source = {
      filename: file.name, group, hall: data.spaceGroupHallSymbol, atoms: data.atoms,
      symmetryOperations: data.symmetryOperations
    };
    applyLattice({ cell, centering: "auto", ...source }, source);
    exampleInput.value = "";
    centeringInput.value = "auto";
    groupInput.value = group;
    writeCell(cell);
  } catch (error) {
    if (request !== latestFile) return;
    setStatus(latticeStatus, `${error.message}${lattice ? " Showing the previous lattice." : ""}`, true);
  }
});

conventionInput.addEventListener("change", () => {
  customForm.hidden = conventionInput.value !== "custom";
  if (customForm.hidden && appliedCustom.named === null) customReference.value = conventionInput.value;
  showPath();
});

customFormat.addEventListener("change", () => {
  const named = customFormat.value === "named";
  byId("named-field").hidden = !named;
  byId("coordinate-field").hidden = named;
  byId("custom-reference-field").hidden = !named;
  customFields.named.disabled = !named;
  customFields.coordinates.disabled = named;
  showPath();
});

customReference.addEventListener("change", () => showPath());

customForm.addEventListener("submit", event => {
  event.preventDefault();
  if (!lattice) return;
  const mode = customFormat.value;
  const text = customFields[mode].value;
  try {
    const path = resolveCustomPath(text);
    appliedCustom[mode] = text;
    publishPath(path, { resetLabelPositions: true });
    setStatus(pathStatus, "");
  } catch (error) {
    setStatus(pathStatus, `${error.message}${activePath ? " Showing the previous path." : ""}`, true);
  }
});

for (const field of document.querySelectorAll("[data-style]")) {
  const update = () => {
    const key = field.dataset.style;
    if (field.type === "number" && !Number.isFinite(field.valueAsNumber)) return;
    styles[key] = field.type === "checkbox" ? field.checked : field.type === "number"
      ? Math.min(Number(field.max), Math.max(Number(field.min), field.valueAsNumber)) : field.value;
    if (key === "showCompass") byId("compass-size").disabled = !field.checked;
    view.setStyle(styles);
  };
  field.addEventListener("input", update);
  field.addEventListener("change", () => {
    if (field.type === "number") field.value = styles[field.dataset.style];
  });
  update();
}

byId("zoom-in").addEventListener("click", () => view.zoom(1.2));
byId("zoom-out").addEventListener("click", () => view.zoom(1 / 1.2));
byId("reset-view").addEventListener("click", () => view.resetView());
resetLabels.addEventListener("click", () => view.resetLabels());

saveButton.addEventListener("click", async () => {
  try {
    const format = byId("image-format").value;
    const blob = await view.capture(format);
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `brillouin-zone.${format}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus(outputStatus, `${format.toUpperCase()} saved.`);
  } catch (error) {
    setStatus(outputStatus, error.message, true);
  }
});

copyButton.addEventListener("click", async () => {
  try {
    if (!navigator.clipboard?.write || !window.ClipboardItem) {
      throw new Error("Image clipboard access is unavailable. Use Save figure to export this view.");
    }
    await navigator.clipboard.write([new ClipboardItem({ "image/png": view.capture() })]);
    setStatus(outputStatus, "Figure copied to the clipboard.");
  } catch (error) {
    const denied = error.name === "NotAllowedError";
    setStatus(outputStatus, denied ? "Clipboard permission was denied. Use Save figure to export this view." : error.message, true);
  }
});

function initWorkspaceScroll() {
  const workspace = document.querySelector(".bz-layout");
  const viewer = workspace.querySelector(".bz-viewer");
  const backLink = document.querySelector(".bz-layout + .back-link-panel");
  const stacked = window.matchMedia("(max-width: 860px)");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let scrollTimer;

  function snapIfNear() {
    clearTimeout(scrollTimer);
    if (reducedMotion.matches) return;
    const height = window.innerHeight;
    const rect = (stacked.matches ? viewer : workspace).getBoundingClientRect();
    const offset = rect.top + (rect.height - height) / 2;
    const distance = Math.abs(offset);
    if (distance < 2 || distance > Math.min(88, height * 0.075)) return;

    const current = window.scrollY;
    const target = current + offset;
    const maxScroll = document.documentElement.scrollHeight - height;
    const edgeGuard = 120;
    if (current < edgeGuard || target < edgeGuard || target > maxScroll - edgeGuard
      || backLink.getBoundingClientRect().top < height * 0.68) return;
    window.scrollTo({ top: target, behavior: "smooth" });
  }

  function updateNavigation() {
    document.body.classList.toggle("laue-nav-hidden", window.scrollY > 4);
  }

  window.addEventListener("scroll", () => {
    updateNavigation();
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(snapIfNear, 120);
  }, { passive: true });
  window.addEventListener("scrollend", snapIfNear, { passive: true });
  updateNavigation();
}

initWorkspaceScroll();

const latticeControls = [...latticeForm.querySelectorAll("input, select, button")];
latticeControls.forEach(control => { control.disabled = true; });
try {
  spglib = await window.spglibJS.createSpglib({
    moduleFactory: createSpglibWasm,
    wasmUrl: new URL("./vendor/spglibjs/spglib.wasm", import.meta.url).href
  });
  updateFromForm();
  latticeControls.forEach(control => { control.disabled = false; });
} catch {
  setStatus(latticeStatus, "The symmetry engine could not start. Reload the page over HTTP or HTTPS.", true);
}
if (!lattice) {
  byId("symmetry").textContent = "";
  byId("empty").hidden = false;
  byId("empty").textContent = "Apply a valid lattice to build the first Brillouin zone.";
}
