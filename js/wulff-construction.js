(function () {
  "use strict";

  const $ = id => document.getElementById(`wulff-${id}`);
  const { construct, parseMiller } = window.WulffGeometry;
  const { fitArea } = window.WulffInverse;
  const { drawCanvas, font, pdf, svg } = window.WulffFigure;
  const { directLatticeVectors, dot } = window.LaueMath;
  const groupEngine = window.SpaceGroupEngine;
  const cellKeys = ["a", "b", "c", "alpha", "beta", "gamma"];
  const canvas = $("canvas");
  const context = canvas.getContext("2d");
  const rowList = $("surface-rows");
  const rows = new Map();
  const exampleSurfaces = [["100", 1.04], ["110", 1], ["111", 1.035], ["210", 1.06], ["211", 1.045], ["310", 1.065]];
  const palette = ["#4f95d0", "#45af9e", "#e1b54d", "#c27bb3", "#8e87cf", "#e08a6f",
    "#93b65b", "#63b1c3", "#c4a26e", "#a66da0", "#93a9cd", "#c5a294"];
  const ink = "#22303a";
  const muted = "#536371";
  const initialCamera = { yaw: 0.56, pitch: 0.32, zoom: 1 };
  const camera = { ...initialCamera };
  let importedOperations = [];
  let exampleEnergies = false;
  let nextRowId = 0;
  let colorIndex = 0;
  let shape = null;
  let frame = 0;
  let rebuildTimer;
  let importRequest = 0;
  let drag = null;
  let areaFit = null;
  let selectedFace = null;
  let visibleFaces = [];

  function indexLabel(indices, family = false) {
    const chars = indices.map(index => index < 0 ? String(-index).replace(/\d/g, "$&\u0305") : String(index));
    const body = chars.join(indices.some(index => Math.abs(index) > 9) ? " " : "");
    return family ? `{${body}}` : `(${body})`;
  }

  function percent(fraction) {
    if (fraction > 0 && fraction < 0.0005) return "<0.1%";
    return `${(fraction * 100).toFixed(1)}%`;
  }

  function addSurface(hkl = "", energy = "") {
    const row = document.createElement("tr");
    row.innerHTML = `<td><div class="wulff-plane-field">
        <input type="color" class="wulff-family-color" />
        <input type="text" placeholder="1 0 0" spellcheck="false" />
      </div></td><td><input type="number" step="any" placeholder="1.0" /></td>
      <td><input type="number" class="wulff-row-area" min="0" max="100" step="any" placeholder="—" disabled /></td>
      <td><button type="button" class="wulff-remove">×</button></td>`;
    const [colorInput, planeInput, energyInput, areaInput] = row.querySelectorAll("input");
    const id = nextRowId++;
    const index = (colorIndex * 5) % palette.length;
    const variation = Math.floor(colorIndex / palette.length);
    const color = variation ? tint(palette[index], variation % 2 ? "#ffffff" : ink, 0.12 + (variation % 4) * 0.07) : palette[colorIndex];
    colorIndex += 1;
    planeInput.value = hkl;
    energyInput.value = energy;
    colorInput.value = color;
    colorInput.title = "Default color for this family";
    colorInput.addEventListener("input", () => {
      const family = shape?.families.find(family => family.id === id);
      if (family) family.color = colorInput.value;
      updateKey();
      updateFaceEditor();
      requestDraw();
    });
    areaInput.addEventListener("change", () => applyArea(id, areaInput.valueAsNumber));
    const button = row.querySelector("button");
    button.addEventListener("click", () => {
      const adjacent = row.nextElementSibling || row.previousElementSibling;
      row.remove();
      rows.delete(id);
      labelRows();
      (adjacent?.querySelector("button") || $("add")).focus();
      markCustomEnergies();
      rebuild();
    });
    rows.set(id, { id, planeInput, energyInput, colorInput, areaInput, button, faceColors: new Map() });
    rowList.append(row);
    labelRows();
    return planeInput;
  }

  function labelRows() {
    [...rows.values()].forEach(({ planeInput, energyInput, colorInput, areaInput, button }, i) => {
      planeInput.setAttribute("aria-label", `Miller indices, row ${i + 1}`);
      energyInput.setAttribute("aria-label", `Surface energy, row ${i + 1}`);
      colorInput.setAttribute("aria-label", `Family color, row ${i + 1}`);
      areaInput.setAttribute("aria-label", `Surface area percentage, row ${i + 1}`);
      button.setAttribute("aria-label", `Remove surface row ${i + 1}`);
    });
  }

  function clearRows() {
    rows.clear();
    rowList.replaceChildren();
    colorIndex = 0;
  }

  function markCustomEnergies() {
    exampleEnergies = false;
    $("example-note").hidden = true;
  }

  function groupSettings(preferredHall) {
    const value = $("spacegroup").value;
    const choices = groupEngine.listSpaceGroupSettings(value);
    const hall = preferredHall || groupEngine.lookupSpaceGroup(value)?.hallSymbol;
    $("setting").replaceChildren(...choices.map(setting => new Option(
      `${setting.hermannMauguin} · ${setting.hallSymbol}`, setting.hallSymbol
    )));
    if (choices.some(setting => setting.hallSymbol === hall)) $("setting").value = hall;
    $("setting-field").hidden = choices.length < 2;
  }

  function readCell() {
    return {
      ...Object.fromEntries(cellKeys.map(key => [key, $(key).valueAsNumber])),
      spaceGroup: $("spacegroup").value.trim(),
      spaceGroupSetting: $("setting").value,
      symmetryOperations: importedOperations
    };
  }

  function readSurfaces(draftId) {
    const surfaces = [];
    [...rows.values()].forEach(({ id, planeInput, energyInput, colorInput }, i) => {
      const draft = !energyInput.value && !energyInput.validity.badInput;
      if (draft && id !== draftId) return;
      const hkl = parseMiller(planeInput.value);
      if (!hkl) throw new Error(`Enter three Miller indices in row ${i + 1}, such as 1 −1 0.`);
      surfaces.push({ id, hkl, energy: draft ? null : energyInput.valueAsNumber, color: colorInput.value, row: i + 1 });
    });
    return surfaces;
  }

  function displayedFamilies() {
    if (!shape || $("key-mode").value === "none") return [];
    const families = shape.families.filter(family => family.count > 0);
    if ($("key-mode").value === "area") families.sort((a, b) => b.fraction - a.fraction);
    return families;
  }

  function updateKey() {
    const families = displayedFamilies();
    const showArea = $("key-mode").value === "area";
    $("key").hidden = families.length === 0;
    $("key-heading").textContent = showArea ? "Surface area share" : "Surface energy γ";
    $("area-bar").hidden = !showArea;
    $("area-bar").replaceChildren();
    $("key-items").replaceChildren(...families.map(family => {
      if (showArea) {
        const band = document.createElement("span");
        band.style.flex = `${family.fraction} 0 0px`;
        band.style.backgroundColor = family.color;
        $("area-bar").append(band);
      }
      const li = document.createElement("li");
      const swatch = document.createElement("span");
      swatch.className = "wulff-swatch";
      swatch.style.setProperty("--swatch", family.color);
      swatch.setAttribute("aria-hidden", "true");
      const label = document.createElement("span");
      label.textContent = indexLabel(family.hkl, true);
      const value = document.createElement("span");
      value.textContent = showArea ? percent(family.fraction) : Number(family.energy.toPrecision(6));
      li.append(swatch, label, value);
      return li;
    }));
  }

  function updateShapeStatus(message, error = false) {
    $("shape-status").textContent = message;
    $("shape-status").classList.toggle("wulff-error", error);
  }

  function areaStatus(message, error = false) {
    $("area-status").textContent = message;
    $("area-status").classList.toggle("wulff-error", error);
  }

  function updateAreaInputs() {
    const families = new Map(shape?.families.map(family => [family.id, family]));
    for (const { id, areaInput, planeInput } of rows.values()) {
      const family = families.get(id);
      areaInput.value = family ? Number((family.fraction * 100).toFixed(4)) : "";
      areaInput.disabled = !shape || !parseMiller(planeInput.value);
    }
  }

  function cancelAreaFit() {
    areaFit?.abort();
    areaFit = null;
    areaStatus("");
  }

  async function applyArea(id, amount) {
    if (rebuildTimer) rebuild();
    if (!shape) return;
    cancelAreaFit();
    const job = new AbortController();
    areaFit = job;
    areaStatus("Fitting surface energies…");
    $("export").disabled = true;
    try {
      const surfaces = readSurfaces(id);
      const family = surfaces.findIndex(surface => surface.id === id);
      const result = await fitArea(readCell(), surfaces, family, amount / 100, {
        signal: job.signal,
        yieldFrame: () => new Promise(resolve => window.setTimeout(resolve, 0))
      });
      if (areaFit !== job) return;
      surfaces.forEach((surface, i) => {
        if (surface.energy !== result.energies[i]) rows.get(surface.id).energyInput.value = Number(result.energies[i].toPrecision(11));
      });
      markCustomEnergies();
      rebuild();
      areaStatus(`Fitted ${indexLabel(surfaces[family].hkl, true)} to ${percent(result.achieved)}.${result.approximate ? " The other area ratios are approximate." : ""}`);
    } catch (error) {
      if (areaFit !== job) return;
      updateAreaInputs();
      areaStatus(error.message, true);
    } finally {
      if (areaFit === job) {
        areaFit = null;
        $("export").disabled = !shape;
      }
    }
  }

  function rebuild() {
    cancelAreaFit();
    window.clearTimeout(rebuildTimer);
    rebuildTimer = null;
    shape = null;
    visibleFaces = [];
    let error = "";
    try {
      shape = construct(readCell(), readSurfaces());
    } catch (failure) {
      error = failure.message;
    }

    if (shape) {
      const visibleFamilies = shape.families.filter(family => family.count > 0).length;
      updateShapeStatus(`${shape.faces.length} facets · ${visibleFamilies} surface ${visibleFamilies === 1 ? "family" : "families"}`);
    } else {
      updateShapeStatus("");
    }
    $("empty").hidden = Boolean(shape);
    $("empty").textContent = error || "Add surface energies to build the shape.";
    $("export").disabled = !shape;
    updateAreaInputs();
    updateFaceEditor();
    updateKey();
    requestDraw();
  }

  function queueRebuild() {
    cancelAreaFit();
    window.clearTimeout(rebuildTimer);
    rebuildTimer = window.setTimeout(rebuild, 120);
  }

  function applyExample() {
    importRequest += 1;
    $("cif-status").textContent = "";
    importedOperations = [];
    for (const [i, key] of cellKeys.entries()) $(key).value = i < 3 ? 3.6 : 90;
    $("spacegroup").value = "F m -3 m";
    groupSettings();
    clearRows();
    for (const [hkl, energy] of exampleSurfaces) addSurface(hkl, energy);
    exampleEnergies = true;
    $("example-note").hidden = false;
    Object.assign(camera, initialCamera);
    rebuild();
  }

  function symmetryFromCif(data) {
    const hall = groupEngine.lookupSpaceGroup(data.spaceGroupHallSymbol);
    const suffix = data.spaceGroupNameRaw?.match(/(?:\s|:)([HR12])$/i);
    const name = suffix ? data.spaceGroupNameRaw.slice(0, suffix.index).trim() : data.spaceGroupNameRaw;
    const group = hall || groupEngine.lookupSpaceGroup(name) || groupEngine.lookupSpaceGroup(data.spaceGroupNumber);
    const suppliedGroup = [data.spaceGroupName, data.spaceGroupHallSymbol, data.spaceGroupNumber]
      .some(value => value && value !== "?" && value !== ".");
    if (!group && !data.symmetryOperations?.length && suppliedGroup) {
      throw new Error("The CIF space group could not be resolved. Enter its lattice and space group manually.");
    }
    let setting = group?.hallSymbol;
    if (suffix && !hall && group) {
      const settings = groupEngine.listSpaceGroupSettings(group.id);
      const suffixValue = suffix[1].toUpperCase();
      const match = suffixValue === "H" ? settings.find(option => /^-?R /.test(option.hallSymbol))
        : suffixValue === "R" ? settings.find(option => option.hallSymbol.includes("3*"))
        : settings[Number(suffixValue) - 1];
      if (match) setting = match.hallSymbol;
    }
    const assumedP1 = !group && !data.symmetryOperations?.length;
    return { spaceGroup: group ? String(group.id) : assumedP1 ? "P 1" : "CIF symmetry", spaceGroupSetting: setting, assumedP1 };
  }

  async function importCif() {
    const file = $("cif").files[0];
    if (!file) return;
    $("cif").value = "";
    const request = ++importRequest;
    const status = $("cif-status");
    try {
      const data = window.parseCif(await file.text());
      if (request !== importRequest) return;
      if (cellKeys.some(key => !Number.isFinite(data[key]))) throw new Error("The CIF must include all six unit-cell parameters.");
      const symmetry = symmetryFromCif(data);
      directLatticeVectors(data);
      window.LaueIntensity.symmetryOperations({ ...data, ...symmetry });
      importedOperations = data.symmetryOperations || [];
      for (const key of cellKeys) $(key).value = data[key];
      $("spacegroup").value = symmetry.spaceGroup;
      groupSettings(symmetry.spaceGroupSetting);
      if (exampleEnergies) {
        clearRows();
        addSurface();
        markCustomEnergies();
      }
      const source = symmetry.assumedP1 ? " No symmetry supplied. Using P 1."
        : importedOperations.length ? " Using CIF symmetry operations." : "";
      status.textContent = `Loaded ${file.name}.${source}`;
      status.classList.remove("wulff-error");
      rebuild();
    } catch (error) {
      if (request !== importRequest) return;
      status.textContent = error.message;
      status.classList.add("wulff-error");
    }
  }

  function tint(hex, target, amount) {
    return "#" + [1, 3, 5].map(i => {
      const a = Number.parseInt(hex.slice(i, i + 2), 16);
      const b = Number.parseInt(target.slice(i, i + 2), 16);
      return Math.round(a + (b - a) * amount).toString(16).padStart(2, "0");
    }).join("");
  }

  function containsPoints(polygon, points) {
    // Front faces wind clockwise on the screen.
    return polygon.every(([ax, ay], i) => {
      const [bx, by] = polygon[(i + 1) % polygon.length];
      return points.every(([px, py]) => (bx - ax) * (py - ay) - (by - ay) * (px - ax) <= 1e-8);
    });
  }

  function updateFaceEditor() {
    if (selectedFace && !shape?.faces.some(face => shape.families[face.family].id === selectedFace.id &&
      face.indices.join(",") === selectedFace.key)) selectedFace = null;
    $("face-editor").hidden = !selectedFace;
    if (!selectedFace) return;
    const { colorInput, faceColors } = rows.get(selectedFace.id);
    $("face-label").textContent = `Face ${indexLabel(selectedFace.indices)} color`;
    $("face-color").value = faceColors.get(selectedFace.key) || colorInput.value;
    $("face-reset").disabled = !faceColors.has(selectedFace.key);
  }

  function selectAt(x, y) {
    const face = visibleFaces.find(face => containsPoints(face.polygon, [[x, y]]));
    selectedFace = face ? { id: shape.families[face.family].id, key: face.indices.join(","), indices: face.indices } : null;
    updateFaceEditor();
    requestDraw();
  }

  function projectShape(width, height, top = 0, showSelection = false) {
    const opacity = $("opacity").valueAsNumber / 100;
    const perspective = $("projection").value === "perspective";
    const sy = Math.sin(camera.yaw), cy = Math.cos(camera.yaw);
    const sp = Math.sin(camera.pitch), cp = Math.cos(camera.pitch);
    const right = [cy, 0, -sy], up = [-sy * sp, cp, -cy * sp], toward = [sy * cp, sp, cy * cp];
    const vertices = shape.faces.flatMap(face => face.vertices);
    const bounds = [0, 1, 2].map(i => vertices.reduce(
      ([min, max], v) => [Math.min(min, v[i]), Math.max(max, v[i])], [Infinity, -Infinity]
    ));
    const center = bounds.map(([min, max]) => (min + max) / 2);
    const radius = vertices.reduce((r, v) => Math.max(r, Math.hypot(...v.map((n, i) => n - center[i]))), 0);
    const scale = Math.min(width, height) * 0.44 * camera.zoom / radius;
    const distance = radius * 3.2;
    const project = v => {
      const vector = v.map((n, i) => n - center[i]);
      const factor = perspective ? distance / (distance - dot(vector, toward)) : 1;
      return [width / 2 + dot(vector, right) * scale * factor, top + height / 2 - dot(vector, up) * scale * factor];
    };
    const front = [], back = [];
    for (const face of shape.faces) {
      const normalComponent = dot(face.normal, toward);
      const facing = perspective ? normalComponent - dot(face.normal, face.center.map((v, i) => v - center[i])) / distance : normalComponent;
      if (Math.abs(facing) <= 1e-9 || (facing < 0 && opacity === 1)) continue;
      (facing > 0 ? front : back).push({ ...face, front: facing > 0, polygon: face.vertices.map(project) });
    }

    // On a convex crystal, visible front facets never overlap one another.
    // The rear facets form a separate layer seen through translucent fills.
    const polygons = [...back, ...front].map(face => {
      const { normal, polygon, family } = face;
      const entry = shape.families[family];
      const color = rows.get(entry.id).faceColors.get(face.indices.join(",")) || entry.color;
      const light = 0.38 * dot(normal, toward) - 0.28 * dot(normal, right) + 0.41 * dot(normal, up);
      return {
        points: polygon,
        fill: tint(color, light > 0.24 ? "#ffffff" : ink, Math.abs(light - 0.24) * 0.26),
        stroke: "#3c4a52", fillOpacity: opacity, strokeOpacity: face.front ? 1 : (1 - opacity) * 0.6,
        lineWidth: width > 750 ? 1.2 : 0.85
      };
    });
    const labels = [];
    if ($("labels").checked) {
      const size = width > 750 ? 15 : 12;
      context.font = font(size, true);
      for (const face of front) {
        const text = indexLabel(face.indices);
        const [x, y] = project(face.center);
        const halfWidth = context.measureText(text).width / 2 + 2;
        const halfHeight = size / 2 + 1;
        const corners = [[x - halfWidth, y - halfHeight], [x + halfWidth, y - halfHeight],
          [x + halfWidth, y + halfHeight], [x - halfWidth, y + halfHeight]];
        if (!containsPoints(face.polygon, corners)) continue;
        labels.push({ text, x, y: y + size * 0.32, size, align: "center", bold: true, color: "#18242c", halo: true });
      }
    }
    if (showSelection && selectedFace) {
      const face = front.find(face => shape.families[face.family].id === selectedFace.id && face.indices.join(",") === selectedFace.key);
      if (face) {
        polygons.push({ points: face.polygon, fillOpacity: 0, strokeOpacity: 1, lineWidth: 2, stroke: "#244d74" });
      }
    }
    return { clip: { x: 0, y: top, width, height }, polygons, labels, front };
  }

  function requestDraw() {
    if (frame) return;
    frame = window.requestAnimationFrame(() => {
      frame = 0;
      const { width, height } = canvas.getBoundingClientRect();
      if (!width || !height) return;
      const ratio = window.devicePixelRatio || 1;
      const pixelWidth = Math.round(width * ratio), pixelHeight = Math.round(height * ratio);
      if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
      if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, pixelWidth / ratio, pixelHeight / ratio);
      if (!shape) {
        visibleFaces = [];
        return;
      }
      const projected = projectShape(width, height, 0, true);
      drawCanvas(context, projected);
      visibleFaces = projected.front;
    });
  }

  function exportFigure() {
    const families = displayedFamilies();
    const useArea = $("key-mode").value === "area";
    const plotWidth = 780, plotHeight = 720;
    const entries = families.map(family => ({
      family, label: indexLabel(family.hkl, true), value: useArea ? percent(family.fraction) : String(Number(family.energy.toPrecision(6)))
    }));
    context.font = font(14);
    const keyWidth = entries.length ? Math.ceil(entries.reduce((width, { label, value }) => Math.max(width,
      context.measureText(label).width + context.measureText(value).width + (useArea ? 75 : 57)), 180)) : 0;
    const keyHeight = 25 + families.length * 24;
    const height = Math.max(plotHeight, keyHeight + 32);
    const key = { rects: [], labels: [] };
    if (entries.length) {
      const x = plotWidth, y = (height - keyHeight) / 2;
      key.labels.push({ text: useArea ? "Surface area share" : "Surface energy γ", x, y: y + 13, size: 15, bold: true, color: ink, align: "left" });
      let bandY = y + 25;
      for (const [i, { family, label, value }] of entries.entries()) {
        const rowY = y + 25 + i * 24;
        if (useArea) {
          const band = family.fraction * families.length * 24;
          key.rects.push({ x, y: bandY, width: 9, height: band, color: family.color });
          bandY += band;
        }
        const start = x + (useArea ? 18 : 0);
        key.rects.push({ x: start, y: rowY + 6, width: 11, height: 11, color: family.color });
        key.labels.push({ text: label, x: start + 17, y: rowY + 17, size: 14, color: ink, align: "left" });
        key.labels.push({ text: value, x: x + keyWidth - 22, y: rowY + 17, size: 14, color: muted, align: "right" });
      }
    }
    return { ...projectShape(plotWidth, plotHeight, (height - plotHeight) / 2), width: plotWidth + keyWidth, height, key };
  }

  function download(blob, format) {
    if (!blob) {
      updateShapeStatus(`The browser could not export the ${format.toUpperCase()}.`, true);
      return;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `wulff-shape.${format}`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportView() {
    if (rebuildTimer) rebuild();
    if (!shape) return;
    const figure = exportFigure();
    const format = $("export-format").value;
    if (format === "svg") {
      download(new Blob([svg(figure)], { type: "image/svg+xml;charset=utf-8" }), format);
    } else if (format === "pdf") {
      download(new Blob([pdf(figure)], { type: "application/pdf" }), format);
    } else {
      const raster = document.createElement("canvas");
      raster.width = figure.width * 2;
      raster.height = figure.height * 2;
      const ctx = raster.getContext("2d");
      ctx.scale(2, 2);
      drawCanvas(ctx, figure);
      raster.toBlob(blob => download(blob, format), "image/png");
    }
  }

  function rotate(dx, dy) {
    camera.yaw = (camera.yaw + dx) % (2 * Math.PI);
    camera.pitch = Math.min(Math.PI / 2, Math.max(-Math.PI / 2, camera.pitch + dy));
    requestDraw();
  }

  function zoom(factor) {
    camera.zoom = Math.min(3, Math.max(0.45, camera.zoom * factor));
    requestDraw();
  }

  $("example").addEventListener("click", applyExample);
  $("import").addEventListener("click", () => $("cif").click());
  $("cif").addEventListener("change", importCif);
  $("cell-fields").addEventListener("input", queueRebuild);
  $("spacegroup").addEventListener("input", () => {
    importedOperations = [];
    groupSettings();
    queueRebuild();
  });
  $("setting").addEventListener("change", () => {
    importedOperations = [];
    rebuild();
  });
  rowList.addEventListener("input", event => {
    if (event.target.matches(".wulff-row-area, .wulff-family-color")) return;
    markCustomEnergies();
    queueRebuild();
  });
  rowList.addEventListener("keydown", event => {
    if (event.key !== "Enter" || event.target.tagName !== "INPUT") return;
    if (event.target.matches(".wulff-row-area")) event.target.blur();
    else if (event.target.type !== "color") rebuild();
  });
  $("add").addEventListener("click", () => addSurface().focus());
  $("clear").addEventListener("click", () => {
    clearRows();
    markCustomEnergies();
    addSurface().focus();
    rebuild();
  });
  $("key-mode").addEventListener("change", updateKey);
  $("labels").addEventListener("change", requestDraw);
  $("projection").addEventListener("change", requestDraw);
  $("opacity").addEventListener("input", () => {
    $("opacity-value").value = `${$("opacity").value}%`;
    requestDraw();
  });
  $("face-color").addEventListener("input", () => {
    if (!selectedFace) return;
    rows.get(selectedFace.id).faceColors.set(selectedFace.key, $("face-color").value);
    $("face-reset").disabled = false;
    requestDraw();
  });
  $("face-reset").addEventListener("click", () => {
    if (!selectedFace) return;
    rows.get(selectedFace.id).faceColors.delete(selectedFace.key);
    updateFaceEditor();
    $("face-color").focus();
    requestDraw();
  });
  $("export-format").addEventListener("change", () => {
    $("export").textContent = `Download ${$("export-format").value.toUpperCase()}`;
  });
  $("export").addEventListener("click", exportView);
  $("reset").addEventListener("click", () => {
    Object.assign(camera, initialCamera);
    requestDraw();
  });
  $("zoom-in").addEventListener("click", () => zoom(1.15));
  $("zoom-out").addEventListener("click", () => zoom(1 / 1.15));

  canvas.addEventListener("pointerdown", event => {
    if (!shape || drag || event.button !== 0) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", event => {
    if (drag?.id !== event.pointerId) return;
    if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 4) return;
    drag.moved = true;
    rotate((drag.x - event.clientX) * 0.008, (event.clientY - drag.y) * 0.008);
    drag.x = event.clientX;
    drag.y = event.clientY;
  });
  canvas.addEventListener("pointerup", event => {
    if (!shape || drag?.id !== event.pointerId || drag.moved) return;
    const { left, top } = canvas.getBoundingClientRect();
    selectAt(event.clientX - left, event.clientY - top);
  });
  canvas.addEventListener("lostpointercapture", event => {
    if (drag?.id === event.pointerId) drag = null;
  });
  canvas.addEventListener("wheel", event => {
    if (!shape || event.ctrlKey) return;
    event.preventDefault();
    const steps = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaMode === 2 ? event.deltaY * 160 : event.deltaY;
    zoom(Math.exp(-steps * 0.0015));
  }, { passive: false });
  canvas.addEventListener("keydown", event => {
    if (!shape) return;
    const directions = { ArrowLeft: [0.12, 0], ArrowRight: [-0.12, 0], ArrowUp: [0, -0.12], ArrowDown: [0, 0.12] };
    if (Object.hasOwn(directions, event.key)) rotate(...directions[event.key]);
    else if (event.key === "+" || event.key === "=") zoom(1.12);
    else if (event.key === "-" || event.key === "−") zoom(1 / 1.12);
    else if (event.key === "Enter") {
      const { width, height } = canvas.getBoundingClientRect();
      selectAt(width / 2, height / 2);
      if (selectedFace) $("face-color").focus();
    }
    else return;
    event.preventDefault();
  });
  new ResizeObserver(requestDraw).observe(canvas);
  window.addEventListener("resize", requestDraw);
  applyExample();
})();
