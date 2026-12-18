(function (global) {
  "use strict";

  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  function aligned(bytes, padByte) {
    const padding = (4 - bytes.byteLength % 4) % 4;
    const out = new Uint8Array(bytes.byteLength + padding);
    out.set(bytes);
    out.fill(padByte || 0, bytes.byteLength);
    return out;
  }

  function base64UrlFromText(text) {
    const bytes = encoder.encode(text);
    let binary = "";
    bytes.forEach((byte) => {
      binary += String.fromCharCode(byte);
    });
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  }

  function textFromBase64Url(value) {
    const padded = String(value || "").replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(String(value || "").length / 4) * 4, "=");
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return decoder.decode(bytes);
  }

  function finiteNumber(value, fallback) {
    return value != null && value !== "" && Number.isFinite(Number(value)) ? Number(value) : fallback;
  }

  function compactNumber(value, digits) {
    const number = Number(value) || 0;
    return Number(number.toFixed(digits));
  }

  function compactPoint(point) {
    return [
      compactNumber(point && point.x, 5),
      compactNumber(point && point.y, 5),
      compactNumber(point && point.z, 5)
    ];
  }

  function normalize3(vector) {
    const len = Math.hypot(vector[0], vector[1], vector[2]) || 1;
    return [vector[0] / len, vector[1] / len, vector[2] / len];
  }

  function cross3(a, b) {
    return [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0]
    ];
  }

  function matrixFromLookDirection(x, y, z) {
    const forward = normalize3([x, y, z]);
    const reference = Math.abs(forward[2]) > 0.96 ? [0, 1, 0] : [0, 0, 1];
    const right = normalize3(cross3(reference, forward));
    const up = normalize3(cross3(forward, right));
    return [...right, ...up, ...forward];
  }

  function defaultViewRotationMatrix() {
    const z = Math.SQRT2 * Math.tan((25 * Math.PI) / 180);
    return matrixFromLookDirection(1, 1, z);
  }

  function lightDirectionFromAngles(azimuth, elevation) {
    const az = (Number(azimuth) || 0) * Math.PI / 180;
    const el = (Number(elevation) || 0) * Math.PI / 180;
    return normalize3([
      Math.cos(el) * Math.cos(az),
      Math.cos(el) * Math.sin(az),
      Math.sin(el)
    ]);
  }

  function cameraRelativeLightDirection(lighting, viewRotation) {
    const matrix = Array.isArray(viewRotation) && viewRotation.length === 9 ?
      viewRotation :
      [1, 0, 0, 0, 1, 0, 0, 0, 1];
    const settings = lighting || {};
    const light = lightDirectionFromAngles(settings.azimuth, settings.elevation);
    const right = [matrix[0], matrix[1], matrix[2]];
    const up = [matrix[3], matrix[4], matrix[5]];
    const forward = [matrix[6], matrix[7], matrix[8]];
    return normalize3([
      right[0] * light[0] + up[0] * light[2] + forward[0] * light[1],
      right[1] * light[0] + up[1] * light[2] + forward[1] * light[1],
      right[2] * light[0] + up[2] * light[2] + forward[2] * light[1]
    ]);
  }

  function expandPoint(point) {
    return {
      x: point && Number(point[0]) || 0,
      y: point && Number(point[1]) || 0,
      z: point && Number(point[2]) || 0
    };
  }

  function compactColor(color, fallback) {
    return String(color || fallback || "#999999").replace(/^#/, "");
  }

  function expandColor(color, fallback) {
    const clean = String(color || fallback || "999999").replace(/^#/, "");
    return `#${clean}`;
  }

  function compactScene(scene) {
    return {
      v: 2,
      n: scene.name || "crystal",
      bg: compactColor(scene.background, "#ffffff"),
      a: (scene.atoms || []).map((atom) => [
        compactPoint(atom.pos),
        compactColor(atom.color, "#999999"),
        compactNumber(atom.radius || 0.08, 4)
      ]),
      b: (scene.bonds || []).map((bond) => [
        compactPoint(bond.a),
        compactPoint(bond.b),
        compactNumber(bond.radius || 0.03, 4),
        compactColor(bond.colorA || bond.color, "#6b7280"),
        compactColor(bond.colorB || bond.colorA || bond.color, "#6b7280")
      ]),
      p: (scene.polyhedra || []).map((polyhedron) => [
        compactPoint(polyhedron.center),
        (polyhedron.vertices || []).map(compactPoint),
        compactColor(polyhedron.color, "#6b7280"),
        compactNumber(finiteNumber(polyhedron.opacity, 0.32), 4),
        compactNumber(finiteNumber(polyhedron.edgeRadius, 0.027), 4),
        compactColor(polyhedron.edgeColor || polyhedron.color, "#374151")
      ]),
      e: (scene.edges || []).map((edge) => [
        compactPoint(edge.a),
        compactPoint(edge.b),
        compactNumber(edge.radius || 0.01, 4),
        compactColor(edge.color, "#111827")
      ])
    };
  }

  function expandScene(compact) {
    if (!compact || compact.v !== 2) return compact;
    return {
      name: compact.n || "crystal",
      background: expandColor(compact.bg, "#ffffff"),
      atoms: (compact.a || []).map((atom, index) => ({
        label: `Atom${index + 1}`,
        element: "",
        pos: expandPoint(atom[0]),
        color: expandColor(atom[1], "#999999"),
        radius: Number(atom[2]) || 0.08
      })),
      bonds: (compact.b || []).map((bond) => ({
        a: expandPoint(bond[0]),
        b: expandPoint(bond[1]),
        radius: Number(bond[2]) || 0.03,
        colorA: expandColor(bond[3], "#6b7280"),
        colorB: expandColor(bond[4], "#6b7280")
      })),
      polyhedra: (compact.p || []).map((polyhedron) => ({
        center: expandPoint(polyhedron[0]),
        vertices: (polyhedron[1] || []).map(expandPoint),
        color: expandColor(polyhedron[2], "#6b7280"),
        opacity: finiteNumber(polyhedron[3], 0.32),
        edgeRadius: finiteNumber(polyhedron[4], 0.027),
        edgeColor: expandColor(polyhedron[5] || polyhedron[2], "#374151")
      })),
      edges: (compact.e || []).map((edge) => ({
        a: expandPoint(edge[0]),
        b: expandPoint(edge[1]),
        radius: Number(edge[2]) || 0.01,
        color: expandColor(edge[3], "#111827")
      }))
    };
  }

  const CONTROL_SPECS = [
    ["a", "crystal-a", 5.431, "number"],
    ["b", "crystal-b", 5.431, "number"],
    ["c", "crystal-c", 5.431, "number"],
    ["al", "crystal-alpha", 90, "number"],
    ["be", "crystal-beta", 90, "number"],
    ["ga", "crystal-gamma", 90, "number"],
    ["sg", "crystal-spacegroup", "Fd-3m", "text"],
    ["sgs", "crystal-spacegroup-setting", "", "text"],
    ["rs", "radius-scale", 1, "number"],
    ["lm", "atom-lighting-mode", "realistic", "text"],
    ["li", "light-intensity", 2, "number"],
    ["lc", "light-color", "#ffffff", "color"],
    ["la", "light-azimuth", 140, "number"],
    ["le", "light-elevation", 30, "number"],
    ["mr", "material-roughness", 0.9, "number"],
    ["ms", "material-specular", 0.15, "number"],
    ["amin", "range-a-min", 0, "number"],
    ["bmin", "range-b-min", 0, "number"],
    ["cmin", "range-c-min", 0, "number"],
    ["amax", "range-a-max", 1, "number"],
    ["bmax", "range-b-max", 1, "number"],
    ["cmax", "range-c-max", 1, "number"],
    ["sco", "show-cell-outline", true, "checkbox"],
    ["sao", "show-all-outlines", false, "checkbox"],
    ["slv", "show-lattice-vectors", true, "checkbox"],
    ["svl", "show-vector-labels", false, "checkbox"],
    ["lcp", "lattice-compass-position", "bottom-left", "text"],
    ["sal", "show-atom-legend", false, "checkbox"],
    ["lst", "lattice-arrow-stem-thickness", 0.08, "number"],
    ["lhw", "lattice-arrow-head-width", 0.25, "number"],
    ["lhl", "lattice-arrow-head-length", 0.4, "number"],
    ["lfs", "lattice-label-font-size", 32, "number"],
    ["clt", "cell-line-thickness", 0.06, "number"],
    ["clc", "cell-line-color", "#111827", "color"],
    ["pm", "projection-mode", "orthographic", "text"],
    ["bg", "background-color", "#ffffff", "color"],
    ["dfe", "depth-fade-enabled", false, "checkbox"],
    ["dfs", "depth-fade-start", 5, "number"],
    ["dfe2", "depth-fade-end", 8, "number"]
  ];

  const CONTROL_SHORT_TO_ID = CONTROL_SPECS.reduce((map, [short, id]) => {
    map[short] = id;
    return map;
  }, {});

  function compactControlValue(value, type) {
    if (type === "checkbox") return !!value;
    if (type === "number") {
      const number = Number(value);
      if (!Number.isFinite(number)) return 0;
      return Number.isInteger(number) ? number : compactNumber(number, 5);
    }
    if (type === "color") return compactColor(value);
    return String(value == null ? "" : value);
  }

  function controlValuesEqual(a, b, type) {
    if (type === "checkbox") return !!a === !!b;
    if (type === "number") return Number(a) === Number(b);
    if (type === "color") return compactColor(a) === compactColor(b);
    return String(a) === String(b);
  }

  function compactControls(controls) {
    const out = {};
    CONTROL_SPECS.forEach(([short, id, fallback, type]) => {
      if (!controls || !Object.prototype.hasOwnProperty.call(controls, id)) return;
      const value = compactControlValue(controls[id], type);
      if (!controlValuesEqual(value, compactControlValue(fallback, type), type)) {
        out[short] = value;
      }
    });
    return out;
  }

  function expandControls(compactControls) {
    const out = {};
    if (!compactControls || typeof compactControls !== "object") return out;
    Object.entries(compactControls).forEach(([key, value]) => {
      const spec = CONTROL_SPECS.find((entry) => entry[0] === key);
      if (spec) {
        const [, id, , type] = spec;
        if (type === "checkbox") out[id] = !!value;
        else if (type === "number") out[id] = String(value);
        else if (type === "color") out[id] = expandColor(value);
        else out[id] = String(value);
        return;
      }
      if (CONTROL_SHORT_TO_ID[key]) out[CONTROL_SHORT_TO_ID[key]] = value;
      else out[key] = value;
    });
    return out;
  }

  function compactAtom(atom) {
    const row = [
      atom.label || "",
      atom.element || atom.typeSymbol || "",
      compactNumber(atom.fractX, 5),
      compactNumber(atom.fractY, 5),
      compactNumber(atom.fractZ, 5)
    ];
    const occupancy = atom.occupancy == null ? 1 : Number(atom.occupancy);
    const hasWyckoffData = atom.wyckoff || (Array.isArray(atom.wyckoffPositions) && atom.wyckoffPositions.length);
    if (occupancy !== 1 || hasWyckoffData) row.push(occupancy === 1 ? "" : compactNumber(occupancy, 4));
    if (hasWyckoffData) {
      row.push(atom.wyckoff || "");
      row.push((atom.wyckoffPositions || []).map((point) => [
        compactNumber(point.fractX, 5),
        compactNumber(point.fractY, 5),
        compactNumber(point.fractZ, 5)
      ]));
    }
    return row;
  }

  function expandAtom(atom, index) {
    if (!Array.isArray(atom)) return atom;
    return {
      label: atom[0] || `Atom${index + 1}`,
      element: atom[1] || atom[0] || "X",
      fractX: Number(atom[2]) || 0,
      fractY: Number(atom[3]) || 0,
      fractZ: Number(atom[4]) || 0,
      occupancy: atom[5] == null || atom[5] === "" || !Number.isFinite(Number(atom[5])) ? 1 : Number(atom[5]),
      wyckoff: atom[6] || "",
      wyckoffPositions: Array.isArray(atom[7]) ?
        atom[7].map((point) => ({
          fractX: Number(point[0]) || 0,
          fractY: Number(point[1]) || 0,
          fractZ: Number(point[2]) || 0
        })) :
        undefined
    };
  }

  function compactBondRule(rule) {
    const style = rule.style === "single" ? 1 : (rule.style === "polyhedra" ? 2 : 0);
    const insideBoundary = rule.boundaryMode === "inside";
    const faceColor = rule.faceColor || rule.color || "#6b7280";
    const edgeColor = rule.edgeColor || rule.color || "#374151";
    const faceOpacity = Math.max(0, Math.min(1, finiteNumber(rule.faceOpacity, 0.32)));
    const edgeThickness = Math.max(0, finiteNumber(rule.edgeThickness, 0.06));
    const row = [
      rule.selectorA || "",
      rule.selectorB || "",
      compactNumber(rule.cutoff, 5),
      compactNumber(rule.thickness, 5),
      style
    ];
    if (style && rule.color) row.push(compactColor(rule.color, "#6b7280"));
    else if (insideBoundary || style === 2) row.push("");
    if (insideBoundary) row.push(1);
    else if (style === 2) row.push(0);
    if (style === 2) {
      row.push(
        compactColor(faceColor, "#6b7280"),
        compactNumber(faceOpacity, 4),
        compactColor(edgeColor, "#374151"),
        compactNumber(edgeThickness, 5)
      );
    }
    return row;
  }

  function expandBondRule(row) {
    if (!Array.isArray(row)) return row;
    return {
      selectorA: row[0] || "",
      selectorB: row[1] || "",
      cutoff: Number(row[2]) || 0,
      thickness: Number(row[3]) || 0,
      style: row[4] === 2 ? "polyhedra" : (row[4] ? "single" : "split"),
      color: row[5] ? expandColor(row[5], "#6b7280") : "#6b7280",
      boundaryMode: row[6] ? "inside" : "search",
      faceColor: row[7] ? expandColor(row[7], "#6b7280") : (row[5] ? expandColor(row[5], "#6b7280") : "#6b7280"),
      faceOpacity: row[8] == null ? 0.32 : Math.max(0, Math.min(1, Number(row[8]) || 0)),
      edgeColor: row[9] ? expandColor(row[9], "#374151") : (row[5] ? expandColor(row[5], "#6b7280") : "#374151"),
      edgeThickness: Math.max(0, finiteNumber(row[10], 0.06))
    };
  }

  function compactElementStyle(style) {
    const row = [compactColor(style.color, "#999999")];
    if (style.radius != null) row.push(compactNumber(style.radius, 5));
    else if (style.visible === false) row.push("");
    if (style.visible === false) row.push(0);
    return row;
  }

  function expandElementStyle(row) {
    return {
      color: expandColor(row[0], "#999999"),
      radius: row[1] == null || row[1] === "" ? undefined : Number(row[1]) || 0,
      visible: row[2] == null ? true : !!row[2]
    };
  }

  function compactElementStyles(styles) {
    return Object.keys(styles || {}).sort().map((element) => [element, compactElementStyle(styles[element])]);
  }

  function expandElementStyles(rows) {
    if (!Array.isArray(rows)) return rows || {};
    return rows.reduce((out, row) => {
      if (!Array.isArray(row) || !row.length) return out;
      out[row[0]] = expandElementStyle(row[1]);
      return out;
    }, {});
  }

  function compactAtomOverride(label, override) {
    const row = [label];
    if (override.color) row.push(compactColor(override.color));
    else if (override.radius != null || override.visible != null) row.push("");
    if (override.radius != null) row.push(compactNumber(override.radius, 5));
    else if (override.visible != null) row.push("");
    if (override.visible != null) row.push(override.visible ? 1 : 0);
    return row.length > 1 ? row : null;
  }

  function expandAtomOverrides(rows) {
    if (!Array.isArray(rows)) return rows || {};
    return rows.reduce((out, row) => {
      if (!Array.isArray(row) || !row.length) return out;
      const label = row[0];
      const override = {};
      if (row[1]) override.color = expandColor(row[1]);
      if (row[2] != null && row[2] !== "") override.radius = Number(row[2]) || 0;
      if (row[3] != null) override.visible = !!row[3];
      if (Object.keys(override).length) out[label] = override;
      return out;
    }, {});
  }

  function compactRecipe(recipe) {
    const body = {};
    const name = (recipe.lastImportName || recipe.name || "").replace(/\.cif$/i, "");
    if (name && name !== "crystal") body.n = name;
    const controls = compactControls(recipe.controls);
    if (Object.keys(controls).length) body.c = controls;
    if (recipe.radiusMode && recipe.radiusMode !== "atomic") body.rm = recipe.radiusMode;
    if (recipe.colorScheme && recipe.colorScheme !== "jmol") body.cs = recipe.colorScheme;
    const elementStyles = compactElementStyles(recipe.elementStyles);
    if (elementStyles.length) body.es = elementStyles;
    const atomOverrides = Object.keys(recipe.atomOverrides || {})
      .sort()
      .map((label) => compactAtomOverride(label, recipe.atomOverrides[label]))
      .filter(Boolean);
    if (atomOverrides.length) body.ao = atomOverrides;
    const bondRules = (recipe.bondRules || []).map(compactBondRule);
    if (bondRules.length) body.br = bondRules;
    if (Array.isArray(recipe.symmetryOperations) && recipe.symmetryOperations.length) {
      body.sy = recipe.symmetryOperations;
    }
    const atoms = (recipe.atoms || []).map(compactAtom);
    if (atoms.length) body.at = atoms;
    if (recipe.view && Array.isArray(recipe.view.rotation) && recipe.view.rotation.length === 9) {
      body.vr = recipe.view.rotation.map((value) => compactNumber(value, 5));
    }
    return body;
  }

  function expandRecipe(compact) {
    if (!compact) return compact;
    if (compact.v === 4 || compact.v === 3 || compact.at || compact.c || compact.n || compact.sy || compact.br) {
      const legacyV3 = compact.v === 3;
      return {
        lastImportName: compact.n || "crystal",
        controls: legacyV3 ? (compact.c || {}) : expandControls(compact.c),
        radiusMode: compact.rm || "atomic",
        colorScheme: compact.cs || "jmol",
        elementStyles: legacyV3 ? (compact.es || {}) : expandElementStyles(compact.es),
        atomOverrides: legacyV3 ? (compact.ao || {}) : expandAtomOverrides(compact.ao),
        bondRules: (compact.br || []).map((rule) => legacyV3 ? rule : expandBondRule(rule)),
        symmetryOperations: compact.sy || [],
        atoms: (compact.at || []).map(expandAtom),
        view: {
          rotation: Array.isArray(compact.vr) && compact.vr.length === 9 ?
            compact.vr.map(Number) :
            defaultViewRotationMatrix()
        }
      };
    }
    return compact;
  }

  function sceneToShareToken(scene) {
    return `v2.${base64UrlFromText(JSON.stringify(compactScene(scene)))}`;
  }

  function recipeToShareToken(recipe) {
    return base64UrlFromText(JSON.stringify(compactRecipe(recipe)));
  }

  function recipeFromShareToken(token) {
    const clean = String(token || "").replace(/^#/, "").replace(/^state=/, "").replace(/^data=/, "");
    const decodedToken = (() => {
      try {
        return decodeURIComponent(clean);
      } catch (error) {
        return clean;
      }
    })();
    if (decodedToken.startsWith("v4.") || decodedToken.startsWith("v3.")) {
      return expandRecipe(JSON.parse(textFromBase64Url(decodedToken.slice(3))));
    }
    const parsed = JSON.parse(textFromBase64Url(decodedToken));
    if (parsed && (parsed.at || parsed.c || parsed.n || parsed.sy || parsed.br)) {
      return expandRecipe(parsed);
    }
    return null;
  }

  function sceneFromShareToken(token) {
    const clean = String(token || "").replace(/^#/, "").replace(/^data=/, "");
    try {
      const parsed = JSON.parse(textFromBase64Url(clean));
      if (parsed && (parsed.at || parsed.c || parsed.n || parsed.sy || parsed.br)) {
        return recipeToScene(expandRecipe(parsed));
      }
      return expandScene(parsed);
    } catch (error) {
      // Legacy prefixed links are handled below.
    }
    if (clean.startsWith("v4.") || clean.startsWith("v3.")) {
      return recipeToScene(expandRecipe(JSON.parse(textFromBase64Url(clean.slice(3)))));
    }
    if (clean.startsWith("v2.")) {
      return expandScene(JSON.parse(textFromBase64Url(clean.slice(3))));
    }
    return expandScene(JSON.parse(textFromBase64Url(clean)));
  }

  function numberControl(controls, id, fallback) {
    const value = controls && Number(controls[id]);
    return Number.isFinite(value) ? value : fallback;
  }

  function textControl(controls, id, fallback) {
    return controls && controls[id] != null ? String(controls[id]) : fallback;
  }

  function boolControl(controls, id, fallback) {
    return controls && Object.prototype.hasOwnProperty.call(controls, id) ? !!controls[id] : fallback;
  }

  function compassSettings(controls) {
    return {
      visible: boolControl(controls, "show-lattice-vectors", true),
      position: textControl(controls, "lattice-compass-position", "bottom-left"),
      labels: boolControl(controls, "show-vector-labels", false),
      stemThickness: numberControl(controls, "lattice-arrow-stem-thickness", 0.08),
      headWidth: numberControl(controls, "lattice-arrow-head-width", 0.25),
      headLength: numberControl(controls, "lattice-arrow-head-length", 0.4),
      fontSize: numberControl(controls, "lattice-label-font-size", 32)
    };
  }

  function sanitizeElement(value) {
    const match = String(value || "X").trim().match(/[A-Za-z]{1,2}/);
    if (!match) return "X";
    const raw = match[0];
    return raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
  }

  function wrapFraction(value) {
    const wrapped = value - Math.floor(value);
    return Math.abs(wrapped - 1) < 1e-9 || Math.abs(wrapped) < 1e-9 ? 0 : wrapped;
  }

  function parseFractionTerm(term) {
    const fraction = String(term).match(/^(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)$/);
    if (fraction) {
      const denom = Number(fraction[2]);
      return denom ? Number(fraction[1]) / denom : 0;
    }
    const parsed = Number(term);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function evaluateSymmetryExpression(expression, coords) {
    const source = String(expression || "0").replace(/\s+/g, "");
    const normalized = /^[+-]/.test(source) ? source : `+${source}`;
    let value = 0;
    const parts = normalized.match(/[+-][^+-]+/g) || [];
    parts.forEach((part) => {
      const sign = part.charAt(0) === "-" ? -1 : 1;
      const term = part.slice(1);
      if (term === "x" || term === "y" || term === "z") value += sign * coords[term];
      else value += sign * parseFractionTerm(term);
    });
    return wrapFraction(value);
  }

  function applySymmetryOperation(operation, atom) {
    const parts = String(operation || "").split(",").map((part) => part.trim());
    if (parts.length !== 3) return null;
    const coords = { x: atom.fractX, y: atom.fractY, z: atom.fractZ };
    return {
      fractX: evaluateSymmetryExpression(parts[0], coords),
      fractY: evaluateSymmetryExpression(parts[1], coords),
      fractZ: evaluateSymmetryExpression(parts[2], coords)
    };
  }

  function isP1SpaceGroup(value) {
    return /^p\s*1$/i.test(String(value || "").trim()) || String(value || "").trim() === "1";
  }

  function resolvedSymmetryOperations(spaceGroup, settingHallSymbol, explicitOperations) {
    if (isP1SpaceGroup(spaceGroup)) return [];
    if (Array.isArray(explicitOperations) && explicitOperations.length) return explicitOperations;
    if (global.SpaceGroupEngine && typeof global.SpaceGroupEngine.operationsForSpaceGroup === "function") {
      return global.SpaceGroupEngine.operationsForSpaceGroup(spaceGroup, settingHallSymbol);
    }
    return [];
  }

  function symmetryKey(atom) {
    const scale = 100000;
    return [
      sanitizeElement(atom.element),
      Math.round(wrapFraction(atom.fractX) * scale),
      Math.round(wrapFraction(atom.fractY) * scale),
      Math.round(wrapFraction(atom.fractZ) * scale)
    ].join("|");
  }

  function generatedAtomSites(recipe) {
    const controls = recipe.controls || {};
    const atoms = (recipe.atoms || []).map((atom, index) => ({
      ...atom,
      label: atom.label || `Atom${index + 1}`,
      element: sanitizeElement(atom.element || atom.typeSymbol || atom.label),
      fractX: wrapFraction(Number(atom.fractX) || 0),
      fractY: wrapFraction(Number(atom.fractY) || 0),
      fractZ: wrapFraction(Number(atom.fractZ) || 0),
      occupancy: atom.occupancy == null || atom.occupancy === "" || !Number.isFinite(Number(atom.occupancy)) ? 1 : Number(atom.occupancy),
      wyckoff: atom.wyckoff || "",
      wyckoffPositions: Array.isArray(atom.wyckoffPositions) ?
        atom.wyckoffPositions.map((position) => ({
          fractX: wrapFraction(Number(position.fractX) || 0),
          fractY: wrapFraction(Number(position.fractY) || 0),
          fractZ: wrapFraction(Number(position.fractZ) || 0)
        })) :
        undefined
    }));
    const spaceGroup = textControl(controls, "crystal-spacegroup", "");
    const settingHallSymbol = textControl(controls, "crystal-spacegroup-setting", "");
    const operations = resolvedSymmetryOperations(spaceGroup, settingHallSymbol, recipe.symmetryOperations);
    let siteIndex = 0;
    return atoms.flatMap(atom => {
      const cached = !isP1SpaceGroup(spaceGroup) && atom.wyckoffPositions &&
        atom.wyckoffPositions.some(position => symmetryKey({ ...atom, ...position }) === symmetryKey(atom));
      const positions = cached ? atom.wyckoffPositions : operations.length
        ? operations.map(operation => applySymmetryOperation(operation, atom)).filter(Boolean) : [atom];
      const seen = new Set();
      const expanded = [];
      positions.forEach(coords => {
        const site = { ...atom, fractX: coords.fractX, fractY: coords.fractY, fractZ: coords.fractZ, sourceLabel: atom.label };
        const key = symmetryKey(site);
        if (seen.has(key)) return;
        seen.add(key);
        siteIndex += 1;
        site.label = positions.length === 1 ? atom.label : `${atom.label}_${siteIndex}`;
        expanded.push(site);
      });
      return expanded;
    });
  }

  function latticeVectorsFromControls(controls) {
    const a = numberControl(controls, "crystal-a", 5.431);
    const b = numberControl(controls, "crystal-b", 5.431);
    const c = numberControl(controls, "crystal-c", 5.431);
    const alpha = numberControl(controls, "crystal-alpha", 90) * Math.PI / 180;
    const beta = numberControl(controls, "crystal-beta", 90) * Math.PI / 180;
    const gamma = numberControl(controls, "crystal-gamma", 90) * Math.PI / 180;
    const cosA = Math.cos(alpha);
    const cosB = Math.cos(beta);
    const cosG = Math.cos(gamma);
    const sinG = Math.sin(gamma) || 1e-9;
    const av = [a, 0, 0];
    const bv = [b * cosG, b * sinG, 0];
    const cv = [c * cosB, c * (cosA - cosB * cosG) / sinG, 0];
    cv[2] = Math.sqrt(Math.max(0, c * c - cv[0] * cv[0] - cv[1] * cv[1]));
    return { a: av, b: bv, c: cv };
  }

  function fractionalToCartesian(atom, vectors, shift) {
    return addVec(
      addVec(mulVec(vectors.a, atom.fractX + shift.i), mulVec(vectors.b, atom.fractY + shift.j)),
      mulVec(vectors.c, atom.fractZ + shift.k)
    );
  }

  function cellRangesFromControls(controls) {
    return {
      aMin: Math.min(numberControl(controls, "range-a-min", 0), numberControl(controls, "range-a-max", 1)),
      aMax: Math.max(numberControl(controls, "range-a-min", 0), numberControl(controls, "range-a-max", 1)),
      bMin: Math.min(numberControl(controls, "range-b-min", 0), numberControl(controls, "range-b-max", 1)),
      bMax: Math.max(numberControl(controls, "range-b-min", 0), numberControl(controls, "range-b-max", 1)),
      cMin: Math.min(numberControl(controls, "range-c-min", 0), numberControl(controls, "range-c-max", 1)),
      cMax: Math.max(numberControl(controls, "range-c-min", 0), numberControl(controls, "range-c-max", 1))
    };
  }

  function insideCellBoundaries(frac, ranges) {
    const eps = 1e-9;
    return frac.x >= ranges.aMin - eps && frac.x <= ranges.aMax + eps &&
      frac.y >= ranges.bMin - eps && frac.y <= ranges.bMax + eps &&
      frac.z >= ranges.cMin - eps && frac.z <= ranges.cMax + eps;
  }

  function paddedCellRanges(ranges, vectors, padding) {
    const distancePadding = Math.max(0, Number(padding) || 0);
    if (!distancePadding) return ranges;
    const axisPadding = (axis) => distancePadding / Math.max(1e-6, lengthVec(axis));
    const aPad = axisPadding(vectors.a);
    const bPad = axisPadding(vectors.b);
    const cPad = axisPadding(vectors.c);
    return {
      aMin: ranges.aMin - aPad,
      aMax: ranges.aMax + aPad,
      bMin: ranges.bMin - bPad,
      bMax: ranges.bMax + bPad,
      cMin: ranges.cMin - cPad,
      cMax: ranges.cMax + cPad
    };
  }

  function maxBoundarySearchCutoff(recipe) {
    return (recipe.bondRules || []).reduce((max, rule) => (
      rule.boundaryMode === "inside" ? max : Math.max(max, Number(rule.cutoff) || 0)
    ), 0);
  }

  function styleForAtom(recipe, atom) {
    const elementStyle = recipe.elementStyles && recipe.elementStyles[sanitizeElement(atom.element)] || {};
    const override = recipe.atomOverrides && recipe.atomOverrides[atom.label] || {};
    return {
      color: override.color || elementStyle.color || "#999999",
      radius: Number(override.radius || elementStyle.radius || 1),
      visible: override.visible != null ? !!override.visible : elementStyle.visible !== false
    };
  }

  function expandedRecipeAtoms(recipe, vectors, ranges, options = {}) {
    const includeHidden = Boolean(options.includeHidden);
    const searchRanges = paddedCellRanges(ranges, vectors, options.boundaryPadding);
    const expanded = [];
    generatedAtomSites(recipe).forEach((atom) => {
      const iMin = Math.floor(searchRanges.aMin - atom.fractX);
      const iMax = Math.ceil(searchRanges.aMax - atom.fractX);
      const jMin = Math.floor(searchRanges.bMin - atom.fractY);
      const jMax = Math.ceil(searchRanges.bMax - atom.fractY);
      const kMin = Math.floor(searchRanges.cMin - atom.fractZ);
      const kMax = Math.ceil(searchRanges.cMax - atom.fractZ);
      for (let i = iMin; i <= iMax; i += 1) {
        for (let j = jMin; j <= jMax; j += 1) {
          for (let k = kMin; k <= kMax; k += 1) {
            const frac = { x: atom.fractX + i, y: atom.fractY + j, z: atom.fractZ + k };
            const inBoundary = insideCellBoundaries(frac, ranges);
            if (!inBoundary && !insideCellBoundaries(frac, searchRanges)) continue;
            const style = styleForAtom(recipe, atom);
            if (!includeHidden && !style.visible) continue;
            expanded.push({ atom, style, shift: { i, j, k }, frac, inBoundary, pos: fractionalToCartesian(atom, vectors, { i, j, k }) });
          }
        }
      }
    });
    return expanded;
  }

  function selectorMatches(item, selector) {
    const [kind, value] = String(selector || "").split(":");
    if (kind === "element") return sanitizeElement(item.atom.element) === value;
    if (kind === "site") return item.atom.label === value;
    return item.atom.label === selector;
  }

  function ruleFaceColor(rule) {
    return rule && (rule.faceColor || rule.color) || "#6b7280";
  }

  function ruleFaceOpacity(rule) {
    return Math.max(0, Math.min(1, finiteNumber(rule?.faceOpacity, 0.32)));
  }

  function ruleEdgeColor(rule) {
    return rule && (rule.edgeColor || rule.color) || "#374151";
  }

  function ruleEdgeRadius(rule) {
    if (rule && rule.edgeThickness != null) {
      return Math.max(0, finiteNumber(rule.edgeThickness, 0.06)) * 0.5;
    }
    return Math.max(0.002, Math.max(0.01, Number(rule && rule.thickness) || 0.15) * 0.18);
  }

  function coordinationPolyhedra(rule, allAtoms) {
    const centers = allAtoms.filter((atom) => atom.inBoundary);
    const candidates = (rule.boundaryMode === "inside" ? centers : allAtoms)
      .filter((atom) => selectorMatches(atom, rule.selectorB));
    const polyhedra = [];
    centers.forEach((center) => {
      if (!selectorMatches(center, rule.selectorA)) return;
      const origin = pointArray(center.pos);
      const seen = new Set();
      const vertices = candidates.filter((candidate) => {
        const point = pointArray(candidate.pos);
        const separation = lengthVec(subVec(point, origin));
        if (separation <= 1e-6 || separation > Number(rule.cutoff || 0)) return false;
        const key = point.map((value) => value.toFixed(6)).join("|");
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      const topology = polyhedronTopology(vertices.map((vertex) => vertex.pos));
      if (topology) polyhedra.push({ type: "polyhedron", center, vertices, topology, rule });
    });
    return polyhedra;
  }

  function recipeBonds(recipe, atoms, allAtoms = atoms) {
    const bonds = [];
    const itemKey = (item) => [item.atom.label, item.shift.i, item.shift.j, item.shift.k].join("|");
    const atomKeys = new Set(atoms.map(itemKey));
    (recipe.bondRules || []).forEach((rule) => {
      if (rule.style === "polyhedra") {
        bonds.push(...coordinationPolyhedra(rule, allAtoms));
        return;
      }
      const candidateAtoms = rule.boundaryMode === "inside" ? atoms : allAtoms;
      const seenPairs = new Set();
      const visibleCandidates = candidateAtoms.filter((item) => item.style && item.style.visible);
      for (let i = 0; i < atoms.length; i += 1) {
        for (let j = 0; j < visibleCandidates.length; j += 1) {
          const a = atoms[i];
          const b = visibleCandidates[j];
          if (a === b) continue;
          const aKey = itemKey(a);
          const bKey = itemKey(b);
          if (atomKeys.has(bKey) && bKey <= aKey) continue;
          const pairKey = [aKey, bKey].sort().join("::");
          if (seenPairs.has(pairKey)) continue;
          const matches =
            (selectorMatches(a, rule.selectorA) && selectorMatches(b, rule.selectorB)) ||
            (selectorMatches(a, rule.selectorB) && selectorMatches(b, rule.selectorA));
          if (!matches || lengthVec(subVec(pointArray(a.pos), pointArray(b.pos))) > Number(rule.cutoff || 0)) continue;
          seenPairs.add(pairKey);
          bonds.push({ a, b, rule });
        }
      }
    });
    return bonds;
  }

  function atomsWithBondedBoundaryExtras(atoms, bonds) {
    const itemKey = (item) => [item.atom.label, item.shift.i, item.shift.j, item.shift.k].join("|");
    const byKey = new Map(atoms.map((atom) => [itemKey(atom), atom]));
    const addAtom = (atom) => {
      if (!atom || atom.inBoundary || !atom.style || !atom.style.visible) return;
      byKey.set(itemKey(atom), atom);
    };
    bonds.forEach((bond) => {
      if (bond.type === "polyhedron") {
        addAtom(bond.center);
        bond.vertices.forEach(addAtom);
      } else {
        addAtom(bond.a);
        addAtom(bond.b);
      }
    });
    return [...byKey.values()];
  }

  function planarHull(points, axis, normal, epsilon) {
    const vertical = crossVec(normal, axis);
    const sorted = points.map((point, index) => ({
      x: dotVec(point, axis), y: dotVec(point, vertical), index
    })).sort((a, b) => a.x - b.x || a.y - b.y);
    const chain = (ordered) => {
      const result = [];
      ordered.forEach((point) => {
        while (result.length >= 2) {
          const a = result[result.length - 2];
          const b = result[result.length - 1];
          const turn = (b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x);
          if (turn > epsilon * Math.hypot(b.x - a.x, b.y - a.y)) break;
          result.pop();
        }
        result.push(point);
      });
      return result.slice(0, -1);
    };
    const polygon = [...chain(sorted), ...chain(sorted.reverse())].map((point) => point.index);
    return {
      planar: true,
      triangles: polygon.slice(2).map((index, i) => [polygon[0], polygon[i + 1], index]),
      edges: polygon.map((index, i) => [index, polygon[(i + 1) % polygon.length]])
    };
  }

  function polyhedronTopology(vertices) {
    if (vertices.length < 3) return null;
    const origin = pointArray(vertices[0]);
    const relative = vertices.map((point) => subVec(pointArray(point), origin));
    const farthest = (measure, points) => {
      let index = 0;
      let distance = 0;
      points.forEach((point, i) => {
        const value = measure(point);
        if (value > distance) {
          index = i;
          distance = value;
        }
      });
      return { index, distance };
    };
    const second = farthest(lengthVec, relative);
    if (!second.distance) return null;
    const epsilon = 1e-7;
    const points = relative.map((point) => mulVec(point, 1 / second.distance));
    const axis = points[second.index];
    const third = farthest((point) => lengthVec(crossVec(axis, point)), points);
    if (third.distance <= epsilon) return null;
    const normal = normalizeVec(crossVec(axis, points[third.index]));
    const fourth = farthest((point) => Math.abs(dotVec(normal, point)), points);
    if (fourth.distance <= epsilon) return planarHull(points, axis, normal, epsilon);

    // Every final face points away from this interior point of the seed tetrahedron.
    const seed = [0, second.index, third.index, fourth.index];
    const interior = mulVec(seed.reduce((sum, index) => addVec(sum, points[index]), [0, 0, 0]), 0.25);
    const makeFace = (a, b, c) => {
      const ab = subVec(points[b], points[a]);
      const ac = subVec(points[c], points[a]);
      const perpendicular = normalizeVec(crossVec(ab, ac));
      return dotVec(perpendicular, subVec(interior, points[a])) > 0 ?
        { indices: [a, c, b], normal: mulVec(perpendicular, -1) } :
        { indices: [a, b, c], normal: perpendicular };
    };
    const faceEdges = ({ indices: [a, b, c] }) => [[a, b], [b, c], [c, a]];
    const edgeKey = ([a, b]) => a < b ? `${a}|${b}` : `${b}|${a}`;
    const [a, b, c, d] = seed;
    let faces = [makeFace(a, b, c), makeFace(a, b, d), makeFace(a, c, d), makeFace(b, c, d)];
    points.forEach((point, index) => {
      if (seed.includes(index)) return;
      const horizon = new Map();
      faces = faces.filter((face) => {
        if (dotVec(face.normal, subVec(point, points[face.indices[0]])) <= epsilon) return true;
        faceEdges(face).forEach((edge) => {
          const key = edgeKey(edge);
          if (horizon.has(key)) horizon.delete(key);
          else horizon.set(key, edge);
        });
        return false;
      });
      horizon.forEach(([start, end]) => faces.push(makeFace(start, end, index)));
    });

    // Coplanar triangles share a face. Only keep edges where the face normal changes.
    const edgeFaces = new Map();
    const edges = [];
    faces.forEach((face) => {
      faceEdges(face).forEach((edge) => {
        const key = edgeKey(edge);
        const previous = edgeFaces.get(key);
        if (!previous) edgeFaces.set(key, { edge, normal: face.normal });
        else {
          if (dotVec(previous.normal, face.normal) < 1 - epsilon) edges.push(edge);
          edgeFaces.delete(key);
        }
      });
    });
    edgeFaces.forEach(({ edge }) => edges.push(edge));
    return { planar: false, triangles: faces.map((face) => face.indices), edges };
  }

  function cellCorners(vectors, cell) {
    const corners = [];
    [cell.aMin, cell.aMax].forEach((i) => {
      [cell.bMin, cell.bMax].forEach((j) => {
        [cell.cMin, cell.cMax].forEach((k) => {
          corners.push(addVec(addVec(mulVec(vectors.a, i), mulVec(vectors.b, j)), mulVec(vectors.c, k)));
        });
      });
    });
    return corners;
  }

  function unitCellsWithinBoundaries(ranges) {
    const cells = [];
    for (let i = Math.floor(ranges.aMin); i < Math.ceil(ranges.aMax); i += 1) {
      for (let j = Math.floor(ranges.bMin); j < Math.ceil(ranges.bMax); j += 1) {
        for (let k = Math.floor(ranges.cMin); k < Math.ceil(ranges.cMax); k += 1) {
          cells.push({ aMin: i, aMax: i + 1, bMin: j, bMax: j + 1, cMin: k, cMax: k + 1 });
        }
      }
    }
    return cells;
  }

  function cellEdgeSegments(vectors, cell) {
    const corners = cellCorners(vectors, cell);
    const idx = (i, j, k) => i * 4 + j * 2 + k;
    const edges = [];
    for (let i = 0; i <= 1; i += 1) {
      for (let k = 0; k <= 1; k += 1) edges.push([corners[idx(i, 0, k)], corners[idx(i, 1, k)]]);
      for (let j = 0; j <= 1; j += 1) edges.push([corners[idx(i, j, 0)], corners[idx(i, j, 1)]]);
    }
    for (let j = 0; j <= 1; j += 1) {
      for (let k = 0; k <= 1; k += 1) edges.push([corners[idx(0, j, k)], corners[idx(1, j, k)]]);
    }
    return edges;
  }

  function objectPoint(point) {
    return { x: point[0] || 0, y: point[1] || 0, z: point[2] || 0 };
  }

  function exportAtomRadius(item, radiusScale) {
    return Math.max(0.015, item.style.radius * radiusScale * 0.2);
  }

  function trimmedBondEndpoints(a, b, radiusScale) {
    const start = pointArray(a.pos);
    const end = pointArray(b.pos);
    const delta = subVec(end, start);
    const len = lengthVec(delta);
    if (len < 1e-8) return null;
    const dir = mulVec(delta, 1 / len);
    let trimA = Math.min(exportAtomRadius(a, radiusScale) * 0.85, len * 0.45);
    let trimB = Math.min(exportAtomRadius(b, radiusScale) * 0.85, len * 0.45);
    if (trimA + trimB > len * 0.9) {
      const scale = len * 0.9 / (trimA + trimB);
      trimA *= scale;
      trimB *= scale;
    }
    return {
      a: objectPoint(addVec(start, mulVec(dir, trimA))),
      b: objectPoint(addVec(end, mulVec(dir, -trimB)))
    };
  }

  function recipeToScene(recipe) {
    const controls = recipe.controls || {};
    const vectors = latticeVectorsFromControls(controls);
    const ranges = cellRangesFromControls(controls);
    const atoms = expandedRecipeAtoms(recipe, vectors, ranges);
    const allAtoms = expandedRecipeAtoms(recipe, vectors, ranges, {
      boundaryPadding: maxBoundarySearchCutoff(recipe),
      includeHidden: true
    });
    const bonds = recipeBonds(recipe, atoms, allAtoms);
    const displayAtoms = atomsWithBondedBoundaryExtras(atoms, bonds);
    const radiusScale = Math.max(0, numberControl(controls, "radius-scale", 1));
    const outlineCells = boolControl(controls, "show-cell-outline", true) ?
      (boolControl(controls, "show-all-outlines", false) ? unitCellsWithinBoundaries(ranges) : [{ aMin: 0, aMax: 1, bMin: 0, bMax: 1, cMin: 0, cMax: 1 }]) :
      [];
    const lightingMode = textControl(controls, "atom-lighting-mode", "realistic");
    const scene = {
      name: (recipe.lastImportName || "crystal").replace(/\.cif$/i, ""),
      background: textControl(controls, "background-color", "#ffffff"),
      showAtomLegend: boolControl(controls, "show-atom-legend", false),
      compass: {
        ...compassSettings(controls),
        vectors: Object.fromEntries(Object.entries(vectors).map(([axis, vector]) => [axis, objectPoint(vector)]))
      },
      material: {
        roughness: numberControl(controls, "material-roughness", 0.9),
        specular: numberControl(controls, "material-specular", 0.15),
        metallic: 0,
        mode: lightingMode,
        unlit: lightingMode !== "realistic"
      },
      lighting: {
        intensity: numberControl(controls, "light-intensity", 2),
        color: textControl(controls, "light-color", "#ffffff"),
        azimuth: numberControl(controls, "light-azimuth", 140),
        elevation: numberControl(controls, "light-elevation", 30),
        ambient: 0.25
      },
      view: recipe.view && recipe.view.rotation ?
        { rotation: recipe.view.rotation } :
        { rotation: defaultViewRotationMatrix() },
      depthFade: {
        enabled: boolControl(controls, "depth-fade-enabled", false),
        start: numberControl(controls, "depth-fade-start", 5),
        end: numberControl(controls, "depth-fade-end", 8)
      },
      atoms: displayAtoms.map((item) => ({
        label: item.atom.label,
        element: item.atom.element,
        pos: objectPoint(item.pos),
        color: item.style.color,
        radius: exportAtomRadius(item, radiusScale)
      })),
      bonds: [],
      polyhedra: [],
      edges: []
    };
    bonds.forEach((bond) => {
      if (bond.type === "polyhedron") {
        scene.polyhedra.push({
          center: objectPoint(bond.center.pos),
          vertices: bond.vertices.map((vertex) => objectPoint(vertex.pos)),
          color: ruleFaceColor(bond.rule),
          opacity: ruleFaceOpacity(bond.rule),
          edgeColor: ruleEdgeColor(bond.rule),
          edgeRadius: ruleEdgeRadius(bond.rule)
        });
        return;
      }
      const trimmed = trimmedBondEndpoints(bond.a, bond.b, radiusScale);
      if (!trimmed) return;
      const radius = Math.max(0.005, Math.max(0.01, Number(bond.rule.thickness) || 0.15) * 0.5);
      if (lightingMode === "cartoon") {
        const split = bond.rule.style === "split";
        scene.bonds.push({
          ...trimmed,
          radius,
          colorA: split ? bond.a.style.color : bond.rule.color,
          colorB: split ? bond.b.style.color : bond.rule.color,
          cartoon: {
            start: objectPoint(bond.a.pos),
            end: objectPoint(bond.b.pos),
            radiusA: exportAtomRadius(bond.a, radiusScale),
            radiusB: exportAtomRadius(bond.b, radiusScale)
          }
        });
        return;
      }
      if (bond.rule.style === "split") {
        const mid = objectPoint(mulVec(addVec(pointArray(trimmed.a), pointArray(trimmed.b)), 0.5));
        scene.bonds.push({ a: trimmed.a, b: mid, colorA: bond.a.style.color, colorB: bond.a.style.color, radius });
        scene.bonds.push({ a: mid, b: trimmed.b, colorA: bond.b.style.color, colorB: bond.b.style.color, radius });
      } else {
        scene.bonds.push({ a: trimmed.a, b: trimmed.b, color: bond.rule.color || "#6b7280", radius });
      }
    });
    outlineCells.forEach((cell) => {
      cellEdgeSegments(vectors, cell).forEach(([a, b]) => {
        scene.edges.push({
          a: objectPoint(a),
          b: objectPoint(b),
          color: textControl(controls, "cell-line-color", "#111827"),
          radius: Math.max(0.002, numberControl(controls, "cell-line-thickness", 0.06) * 0.5)
        });
      });
    });
    return scene;
  }

  function hexToRgb(hex) {
    const clean = String(hex || "#999999").replace("#", "");
    const full = clean.length === 3 ? clean.split("").map((char) => char + char).join("") : clean.padEnd(6, "0");
    const value = parseInt(full, 16);
    return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255, 1];
  }

  function addVec(a, b) {
    return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  }

  function subVec(a, b) {
    return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  }

  function mulVec(a, scale) {
    return [a[0] * scale, a[1] * scale, a[2] * scale];
  }

  function crossVec(a, b) {
    return [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0]
    ];
  }

  function dotVec(a, b) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  }

  function lengthVec(a) {
    return Math.hypot(a[0], a[1], a[2]);
  }

  function normalizeVec(a) {
    const len = lengthVec(a) || 1;
    return mulVec(a, 1 / len);
  }

  function pointArray(point) {
    if (Array.isArray(point)) return [point[0] || 0, point[1] || 0, point[2] || 0];
    return [point.x || 0, point.y || 0, point.z || 0];
  }

  function fitScene(scene) {
    const points = [];
    (scene.atoms || []).forEach((atom) => points.push(pointArray(atom.pos)));
    (scene.bonds || []).forEach((bond) => {
      points.push(pointArray(bond.a));
      points.push(pointArray(bond.b));
    });
    (scene.polyhedra || []).forEach((polyhedron) => {
      points.push(pointArray(polyhedron.center));
      (polyhedron.vertices || []).forEach((vertex) => points.push(pointArray(vertex)));
    });
    (scene.edges || []).forEach((edge) => {
      points.push(pointArray(edge.a));
      points.push(pointArray(edge.b));
    });
    if (!points.length) return { center: [0, 0, 0], scale: 1 };
    const min = [0, 1, 2].map((axis) => Math.min(...points.map((point) => point[axis])));
    const max = [0, 1, 2].map((axis) => Math.max(...points.map((point) => point[axis])));
    const center = mulVec(addVec(min, max), 0.5);
    const radius = Math.max(1, ...points.map((point) => lengthVec(subVec(point, center))));
    return { center, scale: 2 / radius };
  }

  function transformPoint(point, fit) {
    return mulVec(subVec(pointArray(point), fit.center), fit.scale);
  }

  function colorsMatch(a, b) {
    return Math.abs(a[0] - b[0]) < 1e-6 &&
      Math.abs(a[1] - b[1]) < 1e-6 &&
      Math.abs(a[2] - b[2]) < 1e-6 &&
      Math.abs(a[3] - b[3]) < 1e-6;
  }

  function colorGroupKey(color) {
    return color.map((value) => value.toFixed(4)).join(",");
  }

  function clamp01(value) {
    return Math.max(0, Math.min(1, Number(value) || 0));
  }

  function rgbToHsl(rgb) {
    const r = clamp01(rgb[0]);
    const g = clamp01(rgb[1]);
    const b = clamp01(rgb[2]);
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    let h = 0;
    let s = 0;
    const l = (max + min) / 2;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h /= 6;
    }
    return [h, s, l];
  }

  function hslToRgb(hsl) {
    const h = ((Number(hsl[0]) || 0) % 1 + 1) % 1;
    const s = clamp01(hsl[1]);
    const l = clamp01(hsl[2]);
    if (s === 0) return [l, l, l];
    const hueToRgb = (p, q, tRaw) => {
      let t = tRaw;
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    return [
      hueToRgb(p, q, h + 1 / 3),
      hueToRgb(p, q, h),
      hueToRgb(p, q, h - 1 / 3)
    ];
  }

  function exportColor(color, options) {
    if (!options || options.colorProfile !== "powerpoint") return color;
    const hsl = rgbToHsl(color);
    const rgb = hslToRgb([hsl[0], Math.min(1, hsl[1] * 1.35 + 0.05), Math.max(0, hsl[2] * 0.42)]);
    return [rgb[0], rgb[1], rgb[2], color[3] == null ? 1 : color[3]];
  }

  function bakedVertexColor(color, normal, options) {
    if (!options || options.colorProfile !== "powerpoint") return null;
    const light = normalizeVec([-0.35, 0.55, 0.76]);
    const n = normalizeVec(normal);
    const diffuse = Math.max(0, n[0] * light[0] + n[1] * light[1] + n[2] * light[2]);
    const lowerFill = Math.max(0, -n[1]) * 0.05;
    const shade = Math.min(0.58, 0.26 + diffuse * 0.29 + lowerFill);
    return [
      clamp01(color[0] * shade),
      clamp01(color[1] * shade),
      clamp01(color[2] * shade),
      color[3] == null ? 1 : color[3]
    ];
  }

  function solidGroup(groups, color, options, role = "") {
    const key = `${colorGroupKey(color)}${options && options.separateGeometryRoles ? `|${role}` : ""}`;
    if (!groups.has(key)) {
      groups.set(key, {
        color,
        role,
        positions: [],
        normals: [],
        colors: options && options.colorProfile === "powerpoint" ? [] : null,
        indices: []
      });
    }
    return groups.get(key);
  }

  function pushSolidVertex(mesh, position, normal) {
    mesh.positions.push(...position);
    mesh.normals.push(...normal);
    if (mesh.colors) {
      mesh.colors.push(...bakedVertexColor(mesh.color, normal, { colorProfile: "powerpoint" }));
    }
    return mesh.positions.length / 3 - 1;
  }

  function addSolidSphere(mesh, center, radius, segments, rings) {
    const base = mesh.positions.length / 3;
    for (let y = 0; y <= rings; y += 1) {
      const theta = y / rings * Math.PI;
      const sinTheta = Math.sin(theta);
      const cosTheta = Math.cos(theta);
      for (let x = 0; x <= segments; x += 1) {
        const phi = x / segments * Math.PI * 2;
        const normal = [Math.cos(phi) * sinTheta, cosTheta, Math.sin(phi) * sinTheta];
        pushSolidVertex(mesh, addVec(center, mulVec(normal, radius)), normal);
      }
    }
    for (let y = 0; y < rings; y += 1) {
      for (let x = 0; x < segments; x += 1) {
        const a = base + y * (segments + 1) + x;
        const b = a + segments + 1;
        mesh.indices.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  }

  function addSolidCylinder(mesh, start, end, radius, segments) {
    const axis = subVec(end, start);
    if (lengthVec(axis) < 1e-8) return;
    const forward = normalizeVec(axis);
    const helper = Math.abs(forward[1]) > 0.92 ? [1, 0, 0] : [0, 1, 0];
    const right = normalizeVec(crossVec(forward, helper));
    const up = normalizeVec(crossVec(right, forward));
    const base = mesh.positions.length / 3;
    [start, end].forEach((center) => {
      for (let i = 0; i <= segments; i += 1) {
        const angle = i / segments * Math.PI * 2;
        const normal = normalizeVec(addVec(mulVec(right, Math.cos(angle)), mulVec(up, Math.sin(angle))));
        pushSolidVertex(mesh, addVec(center, mulVec(normal, radius)), normal);
      }
    });
    for (let i = 0; i < segments; i += 1) {
      const a = base + i;
      const b = base + segments + 1 + i;
      mesh.indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }

  function addColoredCylinder(groups, start, end, radius, colorStart, colorEnd, segments, options, role = "bond") {
    if (colorsMatch(colorStart, colorEnd)) {
      addSolidCylinder(solidGroup(groups, colorStart, options, role), start, end, radius, segments);
      return;
    }
    const mid = mulVec(addVec(start, end), 0.5);
    addSolidCylinder(solidGroup(groups, colorStart, options, role), start, mid, radius, segments);
    addSolidCylinder(solidGroup(groups, colorEnd, options, role), mid, end, radius, segments);
  }

  function addSolidPolyhedron(groups, polyhedron, fit, options) {
    const source = polyhedron.vertices || [];
    const topology = polyhedronTopology(source);
    if (!topology) return;
    const vertices = source.map((vertex) => transformPoint(vertex, fit));
    const opacity = Math.max(0, Math.min(1, finiteNumber(polyhedron.opacity, 0.32)));
    if (opacity > 0) {
      const color = exportColor(hexToRgb(polyhedron.color || "#6b7280"), options);
      color[3] = opacity;
      const mesh = solidGroup(groups, color, options, "polyhedron");
      topology.triangles.forEach(([a, b, c]) => {
        const normal = normalizeVec(crossVec(subVec(vertices[b], vertices[a]), subVec(vertices[c], vertices[a])));
        mesh.indices.push(...[a, b, c].map((index) => pushSolidVertex(mesh, vertices[index], normal)));
      });
    }

    const edgeRadius = finiteNumber(polyhedron.edgeRadius, 0.027) * fit.scale;
    if (edgeRadius > 0) {
      const color = exportColor(hexToRgb(polyhedron.edgeColor || polyhedron.color || "#374151"), options);
      const mesh = solidGroup(groups, color, options, "polyhedron-edge");
      topology.edges.forEach(([a, b]) => addSolidCylinder(mesh, vertices[a], vertices[b], edgeRadius, 10));
    }
  }

  function exportMaterial(scene) {
    const raw = scene && scene.material;
    return {
      roughness: Math.max(0, Math.min(1, Number(raw && raw.roughness) || 0.9)),
      metallic: Math.max(0, Math.min(1, Number(raw && raw.metallic) || 0)),
      unlit: Boolean(raw && raw.unlit)
    };
  }

  function sceneToSolidGroups(scene, options) {
    const fit = fitScene(scene);
    const modelScale = options && options.modelScale != null ?
      Math.max(0.001, Number(options.modelScale) || 1) :
      1;
    const exportFit = { center: fit.center, scale: fit.scale * modelScale };
    const groups = new Map();
    const addAtoms = () => (scene.atoms || []).forEach((atom) => {
      addSolidSphere(
        solidGroup(groups, exportColor(hexToRgb(atom.color), options), options, "atom"),
        transformPoint(atom.pos, exportFit),
        Math.max(0.01, atom.radius || 0.08) * exportFit.scale,
        24,
        16
      );
    });
    const addBonds = () => (scene.bonds || []).forEach((bond) => {
      addColoredCylinder(
        groups,
        transformPoint(bond.a, exportFit),
        transformPoint(bond.b, exportFit),
        Math.max(0.004, bond.radius || 0.03) * exportFit.scale,
        exportColor(hexToRgb(bond.colorA || bond.color || "#6b7280"), options),
        exportColor(hexToRgb(bond.colorB || bond.colorA || bond.color || "#6b7280"), options),
        18,
        options,
        "bond"
      );
    });
    const addPolyhedra = () => (scene.polyhedra || []).forEach((polyhedron) => {
      addSolidPolyhedron(groups, polyhedron, exportFit, options);
    });
    const addEdges = () => (scene.edges || []).forEach((edge) => {
      const color = exportColor(hexToRgb(edge.color || "#111827"), options);
      addSolidCylinder(
        solidGroup(groups, color, options, "edge"),
        transformPoint(edge.a, exportFit),
        transformPoint(edge.b, exportFit),
        Math.max(0.002, edge.radius || 0.01) * exportFit.scale,
        8
      );
    });
    if (options && options.atomOcclusionPassLast) {
      addBonds();
      addPolyhedra();
      addEdges();
      addAtoms();
    } else {
      addAtoms();
      addBonds();
      addPolyhedra();
      addEdges();
    }
    return {
      groups: [...groups.values()].filter((group) => group.indices.length),
      material: exportMaterial(scene)
    };
  }

  function maxMeshIndex(indices) {
    let max = 0;
    for (let i = 0; i < indices.length; i += 1) {
      if (indices[i] > max) max = indices[i];
    }
    return max;
  }

  function minMax(values) {
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < values.length; i += 3) {
      for (let axis = 0; axis < 3; axis += 1) {
        min[axis] = Math.min(min[axis], values[i + axis]);
        max[axis] = Math.max(max[axis], values[i + axis]);
      }
    }
    return { min, max };
  }

  function createGlb(scene, options) {
    const { groups, material } = sceneToSolidGroups(scene, options);
    if (!groups.length) {
      throw new Error("Nothing to export.");
    }
    const powerpointProfile = options && options.colorProfile === "powerpoint";

    const chunks = [];
    const bufferViews = [];
    const accessors = [];
    const materials = [];
    const primitives = [];

    const pushChunk = (typedArray, target) => {
      const byteOffset = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
      const bytes = new Uint8Array(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength);
      chunks.push(aligned(bytes, 0));
      const bufferView = {
        buffer: 0,
        byteOffset,
        byteLength: bytes.byteLength,
        target
      };
      bufferViews.push(bufferView);
      return bufferViews.length - 1;
    };

    groups.forEach((group) => {
      const positions = new Float32Array(group.positions);
      const normals = new Float32Array(group.normals);
      const maxIndex = maxMeshIndex(group.indices);
      const indexArray = maxIndex > 65535 ? new Uint32Array(group.indices) : new Uint16Array(group.indices);
      const positionView = pushChunk(positions, 34962);
      const normalView = pushChunk(normals, 34962);
      const colorView = group.colors ? pushChunk(new Float32Array(group.colors), 34962) : null;
      const indexView = pushChunk(indexArray, 34963);
      const bounds = minMax(positions);
      const positionAccessor = accessors.length;
      accessors.push({
        bufferView: positionView,
        componentType: 5126,
        count: positions.length / 3,
        type: "VEC3",
        min: bounds.min,
        max: bounds.max
      });
      const normalAccessor = accessors.length;
      accessors.push({
        bufferView: normalView,
        componentType: 5126,
        count: normals.length / 3,
        type: "VEC3"
      });
      const colorAccessor = group.colors ? accessors.length : null;
      if (group.colors) {
        accessors.push({
          bufferView: colorView,
          componentType: 5126,
          count: group.colors.length / 4,
          type: "VEC4"
        });
      }
      const indexAccessor = accessors.length;
      accessors.push({
        bufferView: indexView,
        componentType: maxIndex > 65535 ? 5125 : 5123,
        count: indexArray.length,
        type: "SCALAR"
      });

      const materialIndex = materials.length;
      const entry = {
        pbrMetallicRoughness: {
          baseColorFactor: group.colors ? [1, 1, 1, group.color[3] == null ? 1 : group.color[3]] : group.color,
          metallicFactor: powerpointProfile ? 0 : material.metallic,
          roughnessFactor: powerpointProfile ? 1 : material.roughness
        },
        emissiveFactor: [0, 0, 0],
        doubleSided: true
      };
      if ((group.color[3] == null ? 1 : group.color[3]) < 0.999) {
        entry.alphaMode = "BLEND";
      }
      if (material.unlit || powerpointProfile) {
        entry.extensions = { KHR_materials_unlit: {} };
      }
      materials.push(entry);

      const attributes = { POSITION: positionAccessor, NORMAL: normalAccessor };
      if (colorAccessor != null) attributes.COLOR_0 = colorAccessor;
      primitives.push({
        attributes,
        indices: indexAccessor,
        material: materialIndex
      });
    });

    const json = {
      asset: { version: "2.0", generator: "paulmneves.com crystal viewer" },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0, name: scene.name || "Crystal" }],
      meshes: [{ primitives }],
      materials,
      buffers: [{ byteLength: chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0) }],
      bufferViews,
      accessors
    };
    if (material.unlit || powerpointProfile) {
      json.extensionsUsed = ["KHR_materials_unlit"];
    }
    const jsonChunk = aligned(encoder.encode(JSON.stringify(json)), 0x20);
    const binChunk = new Uint8Array(json.buffers[0].byteLength);
    let cursor = 0;
    chunks.forEach((chunk) => {
      binChunk.set(chunk, cursor);
      cursor += chunk.byteLength;
    });
    const total = 12 + 8 + jsonChunk.byteLength + 8 + binChunk.byteLength;
    const out = new ArrayBuffer(total);
    const view = new DataView(out);
    let offset = 0;
    view.setUint32(offset, 0x46546c67, true); offset += 4;
    view.setUint32(offset, 2, true); offset += 4;
    view.setUint32(offset, total, true); offset += 4;
    view.setUint32(offset, jsonChunk.byteLength, true); offset += 4;
    view.setUint32(offset, 0x4e4f534a, true); offset += 4;
    new Uint8Array(out, offset, jsonChunk.byteLength).set(jsonChunk); offset += jsonChunk.byteLength;
    view.setUint32(offset, binChunk.byteLength, true); offset += 4;
    view.setUint32(offset, 0x004e4942, true); offset += 4;
    new Uint8Array(out, offset, binChunk.byteLength).set(binChunk);
    return new Blob([out], { type: "model/gltf-binary" });
  }

  function usdName(value, fallback) {
    const clean = String(value || fallback || "item").replace(/[^A-Za-z0-9_]+/g, "_");
    return /^[A-Za-z_]/.test(clean) ? clean : `_${clean}`;
  }

  function usdNumber(value) {
    const number = Number(value) || 0;
    return Number(number.toFixed(6)).toString();
  }

  function usdVec(values) {
    return `(${usdNumber(values[0])}, ${usdNumber(values[1])}, ${usdNumber(values[2])})`;
  }

  function createUsda(scene, options) {
    const { groups, material } = sceneToSolidGroups(scene, options);
    if (!groups.length) throw new Error("Nothing to export.");
    const lines = [
      "#usda 1.0",
      "(",
      "    defaultPrim = \"Crystal\"",
      "    metersPerUnit = 1",
      "    upAxis = \"Y\"",
      ")",
      "",
      "def Xform \"Crystal\"",
      "{"
    ];
    groups.forEach((group, index) => {
      const matName = `Mat_${index}`;
      const meshName = `Mesh_${index}`;
      lines.push(
        `    def Material "${matName}"`,
        "    {",
        "        token outputs:surface.connect = <PreviewSurface.outputs:surface>",
        "        def Shader \"PreviewSurface\"",
        "        {",
        "            uniform token info:id = \"UsdPreviewSurface\"",
        `            color3f inputs:diffuseColor = ${usdVec(group.color)}`,
        `            float inputs:roughness = ${usdNumber(material.roughness)}`,
        `            float inputs:metallic = ${usdNumber(material.metallic)}`,
        "            token outputs:surface",
        "        }",
        "    }",
        "",
        `    def Mesh "${meshName}" (`,
        "        prepend apiSchemas = [\"MaterialBindingAPI\"]",
        "    )",
        "    {",
        `        rel material:binding = </Crystal/${matName}>`,
        "        uniform token subdivisionScheme = \"none\"",
        `        int[] faceVertexCounts = [${new Array(group.indices.length / 3).fill(3).join(",")}]`,
        `        int[] faceVertexIndices = [${group.indices.join(",")}]`,
        `        point3f[] points = [${Array.from({ length: group.positions.length / 3 }, (_, i) => usdVec(group.positions.slice(i * 3, i * 3 + 3))).join(",")}]`,
        `        normal3f[] normals = [${Array.from({ length: group.normals.length / 3 }, (_, i) => usdVec(group.normals.slice(i * 3, i * 3 + 3))).join(",")}]`,
        "        uniform token normals:interpolation = \"vertex\"",
        "    }",
        ""
      );
    });
    lines.push("}");
    return `${lines.join("\n")}\n`;
  }

  const CRC_TABLE = (() => {
    const table = [];
    for (let i = 0; i < 256; i += 1) {
      let c = i;
      for (let j = 0; j < 8; j += 1) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      table.push(c >>> 0);
    }
    return table;
  })();

  function crc32(bytes) {
    let crc = 0xffffffff;
    bytes.forEach((byte) => {
      crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    });
    return (crc ^ 0xffffffff) >>> 0;
  }

  function writeUint16(bytes, value) {
    bytes.push(value & 0xff, (value >>> 8) & 0xff);
  }

  function writeUint32(bytes, value) {
    bytes.push(value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff);
  }

  function pushBytes(out, bytes) {
    bytes.forEach((byte) => out.push(byte));
  }

  function createStoredZip(files) {
    const out = [];
    const central = [];
    files.forEach((file) => {
      const nameBytes = encoder.encode(file.name);
      const data = file.bytes;
      const crc = crc32(data);
      const offset = out.length;
      // USDZ requires every stored file payload to start on a 64-byte boundary.
      let padding = (64 - ((offset + 30 + nameBytes.length) % 64)) % 64;
      if (padding > 0 && padding < 4) padding += 64;
      writeUint32(out, 0x04034b50);
      writeUint16(out, 20);
      writeUint16(out, 0);
      writeUint16(out, 0);
      writeUint16(out, 0);
      writeUint16(out, 0);
      writeUint32(out, crc);
      writeUint32(out, data.length);
      writeUint32(out, data.length);
      writeUint16(out, nameBytes.length);
      writeUint16(out, padding);
      pushBytes(out, nameBytes);
      if (padding) {
        writeUint16(out, 0x1986); // padding extra-field ID
        writeUint16(out, padding - 4);
        for (let i = 4; i < padding; i++) out.push(0);
      }
      pushBytes(out, data);

      writeUint32(central, 0x02014b50);
      writeUint16(central, 20);
      writeUint16(central, 20);
      writeUint16(central, 0);
      writeUint16(central, 0);
      writeUint16(central, 0);
      writeUint16(central, 0);
      writeUint32(central, crc);
      writeUint32(central, data.length);
      writeUint32(central, data.length);
      writeUint16(central, nameBytes.length);
      writeUint16(central, 0);
      writeUint16(central, 0);
      writeUint16(central, 0);
      writeUint16(central, 0);
      writeUint32(central, 0);
      writeUint32(central, offset);
      pushBytes(central, nameBytes);
    });
    const centralOffset = out.length;
    out.push(...central);
    writeUint32(out, 0x06054b50);
    writeUint16(out, 0);
    writeUint16(out, 0);
    writeUint16(out, files.length);
    writeUint16(out, files.length);
    writeUint32(out, central.length);
    writeUint32(out, centralOffset);
    writeUint16(out, 0);
    return new Uint8Array(out);
  }

  function createUsdz(scene, options) {
    const usdzOptions = {
      ...(options || {}),
      separateGeometryRoles: true,
      atomOcclusionPassLast: true
    };
    const name = `${usdName(scene && scene.name, "crystal")}.usda`;
    const bytes = encoder.encode(createUsda(scene, usdzOptions));
    return new Blob([createStoredZip([{ name, bytes }])], { type: "model/vnd.usdz+zip" });
  }

  function createObj(scene) {
    const { groups } = sceneToSolidGroups(scene);
    if (!groups.length) throw new Error("Nothing to export.");
    const lines = [
      "# Crystal model exported from paulmneves.com",
      `o ${usdName(scene && scene.name, "crystal")}`
    ];
    let vertexOffset = 1;
    groups.forEach((group, groupIndex) => {
      lines.push(`g material_${groupIndex + 1}`);
      for (let i = 0; i < group.positions.length; i += 3) {
        lines.push(`v ${usdNumber(group.positions[i])} ${usdNumber(group.positions[i + 1])} ${usdNumber(group.positions[i + 2])}`);
      }
      for (let i = 0; i < group.normals.length; i += 3) {
        lines.push(`vn ${usdNumber(group.normals[i])} ${usdNumber(group.normals[i + 1])} ${usdNumber(group.normals[i + 2])}`);
      }
      for (let i = 0; i < group.indices.length; i += 3) {
        const a = group.indices[i] + vertexOffset;
        const b = group.indices[i + 1] + vertexOffset;
        const c = group.indices[i + 2] + vertexOffset;
        lines.push(`f ${a}//${a} ${b}//${b} ${c}//${c}`);
      }
      vertexOffset += group.positions.length / 3;
    });
    return new Blob([`${lines.join("\n")}\n`], { type: "model/obj" });
  }

  function faceNormal(a, b, c) {
    return normalizeVec(crossVec(subVec(b, a), subVec(c, a)));
  }

  function createStl(scene) {
    const { groups } = sceneToSolidGroups(scene);
    if (!groups.length) throw new Error("Nothing to export.");
    let triangleCount = 0;
    groups.forEach((group) => {
      triangleCount += group.indices.length / 3;
    });
    const buffer = new ArrayBuffer(84 + triangleCount * 50);
    const bytes = new Uint8Array(buffer);
    encoder.encodeInto("Crystal model exported from paulmneves.com", bytes.subarray(0, 80));
    const view = new DataView(buffer);
    view.setUint32(80, triangleCount, true);
    let offset = 84;
    groups.forEach((group) => {
      for (let i = 0; i < group.indices.length; i += 3) {
        const vertices = [group.indices[i], group.indices[i + 1], group.indices[i + 2]].map((index) => [
          group.positions[index * 3],
          group.positions[index * 3 + 1],
          group.positions[index * 3 + 2]
        ]);
        const normal = faceNormal(vertices[0], vertices[1], vertices[2]);
        [...normal, ...vertices[0], ...vertices[1], ...vertices[2]].forEach((value) => {
          view.setFloat32(offset, Number(value) || 0, true);
          offset += 4;
        });
        view.setUint16(offset, 0, true);
        offset += 2;
      }
    });
    return new Blob([buffer], { type: "model/stl" });
  }

  function downloadBlob(blob, filename) {
    let url = "";
    try {
      url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename || "crystal";
      document.body.appendChild(link);
      link.click();
      link.remove();
    } finally {
      if (url) window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }

  function downloadGlb(scene, filename) {
    downloadBlob(createGlb(scene), filename || "crystal.glb");
  }

  function downloadPowerPointGlb(scene, filename) {
    downloadBlob(createGlb(scene, { colorProfile: "powerpoint" }), filename || "crystal-powerpoint.glb");
  }

  function downloadUsdz(scene, filename) {
    downloadBlob(createUsdz(scene), filename || "crystal.usdz");
  }

  function downloadObj(scene, filename) {
    downloadBlob(createObj(scene), filename || "crystal.obj");
  }

  function downloadStl(scene, filename) {
    downloadBlob(createStl(scene), filename || "crystal.stl");
  }

  function openUsdzQuickLook(scene, filename, options) {
    const url = URL.createObjectURL(createUsdz(scene, options));
    const link = document.createElement("a");
    link.rel = "ar";
    link.href = url;
    link.download = filename || "crystal.usdz";
    const img = document.createElement("img");
    img.alt = "";
    img.src = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==";
    link.appendChild(img);
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  global.CrystalModel = {
    cameraRelativeLightDirection,
    compassSettings,
    coordinationPolyhedra,
    polyhedronTopology,
    createGlb,
    createObj,
    createStl,
    createUsdz,
    defaultViewRotationMatrix,
    generatedAtomSites,
    downloadGlb,
    downloadPowerPointGlb,
    downloadObj,
    downloadStl,
    downloadUsdz,
    openUsdzQuickLook,
    recipeFromShareToken,
    recipeToScene,
    recipeToShareToken,
    sceneFromShareToken
  };
})(typeof window !== "undefined" ? window : globalThis);
