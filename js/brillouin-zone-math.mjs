import { bravaisByGroup, primitiveTransforms, recipes } from "./brillouin-zone-hpkot.mjs";
import { basisChanges, paths, pointFunctions } from "./brillouin-zone-sc-data.mjs";

const TAU = 2 * Math.PI;
const SYMPREC = 1e-5;
const ZERO = [0, 0, 0];
const { add, cross, directLatticeVectors, dot, norm, normalize, scale, subtract } = globalThis.LaueMath;

function combine(coefficients, basis) {
  return basis.reduce((sum, axis, i) => add(sum, scale(axis, coefficients[i])), ZERO);
}

function multiply(left, right) {
  return left.map(row => combine(row, right));
}

function volume([a, b, c]) {
  return dot(a, cross(b, c));
}

export function reciprocalBasis(basis, factor = TAU) {
  const [a, b, c] = basis;
  const det = volume(basis);
  if (!Number.isFinite(det) || Math.abs(det) <= 1e-12 * norm(a) * norm(b) * norm(c)) {
    throw new Error("The unit cell is degenerate.");
  }
  return [cross(b, c), cross(c, a), cross(a, b)].map(axis => scale(axis, factor / det));
}

function parameters([a, b, c]) {
  const [la, lb, lc] = [norm(a), norm(b), norm(c)];
  return {
    a: la, b: lb, c: lc,
    cosalpha: dot(b, c) / (lb * lc),
    cosbeta: dot(c, a) / (lc * la),
    cosgamma: dot(a, b) / (la * lb)
  };
}

const centerings = {
  P: [ZERO],
  A: [ZERO, [0, 0.5, 0.5]],
  B: [ZERO, [0.5, 0, 0.5]],
  C: [ZERO, [0.5, 0.5, 0]],
  I: [ZERO, [0.5, 0.5, 0.5]],
  F: [ZERO, [0, 0.5, 0.5], [0.5, 0, 0.5], [0.5, 0.5, 0]],
  R: [ZERO, [2/3, 1/3, 1/3], [1/3, 2/3, 2/3]]
};

// Input-cell basis used by nfit for manual reduced k coordinates.
const inputTransforms = {
  A: [[1, 0, 0], [0, 0.5, 0.5], [0, -0.5, 0.5]],
  B: [[0.5, 0, 0.5], [0, 1, 0], [-0.5, 0, 0.5]],
  C: primitiveTransforms.mC,
  F: primitiveTransforms.cF,
  I: primitiveTransforms.cI,
  R: primitiveTransforms.hR
};

function expandSites(atoms, group, symmetryOperations) {
  const sites = globalThis.CrystalModel.generatedAtomSites({
    atoms,
    controls: { "crystal-spacegroup": group?.id === 1 ? "1" : "",
      "crystal-spacegroup-setting": group?.hallSymbol || "" },
    symmetryOperations: symmetryOperations.length ? symmetryOperations : group?.operations
  });
  // Different species may share a disordered site. Use the entire site's
  // composition as its symmetry type, and merge duplicate symmetry images.
  const sitesByPosition = new Map();
  for (const atom of sites) {
    if (atom.occupancy <= 0) continue;
    const position = [atom.fractX, atom.fractY, atom.fractZ];
    const key = position.map(value => Math.round(value * 1e6) % 1000000).join(",");
    if (!sitesByPosition.has(key)) sitesByPosition.set(key, { position, species: new Set() });
    sitesByPosition.get(key).species.add(`${atom.typeSymbol || atom.element}:${atom.occupancy}`);
  }
  const types = new Map();
  const positions = [];
  const numbers = [];
  for (const site of sitesByPosition.values()) {
    const type = Array.from(site.species).sort().join("|");
    if (!types.has(type)) types.set(type, types.size + 1);
    positions.push(site.position);
    numbers.push(types.get(type));
  }
  return { positions, numbers };
}

function resolveGroup(symbol, hall) {
  const engine = globalThis.SpaceGroupEngine;
  const normalize = engine.normalizeKey;
  if (hall) {
    const setting = globalThis.SpaceGroupSettingsData.find(s => normalize(s.hs) === normalize(hall));
    if (setting) return engine.lookupSpaceGroup(setting.id, setting.hs);
  }
  if (!symbol) return null;
  const normalized = String(symbol).replace(/\s+([HR])$/i, ":$1");
  const [hm, choice] = normalized.split(":");
  if (!choice) {
    const direct = engine.lookupSpaceGroup(hm);
    if (direct) return direct;
  }
  // The site database stores full Hermann–Mauguin symbols in some settings.
  // Also resolve short forms such as P 21/c and the H/R setting suffix.
  for (let i = 1; i <= 530; i += 1) {
    const type = globalThis.spglibJS.getSpacegroupType(i);
    if ((normalize(type.internationalShort) === normalize(hm) || String(type.number) === hm)
      && (!choice || normalize(type.choice) === normalize(choice))) {
      return engine.lookupSpaceGroup(type.number, type.hallSymbol);
    }
  }
  return null;
}

export function analyzeLattice(input, spglib) {
  const { va, vb, vc } = directLatticeVectors(input.cell);
  const lattice = [va, vb, vc];
  const group = resolveGroup(input.group, input.hall);
  if (input.group && !group && !input.atoms?.length) {
    throw new Error("Enter a recognized space-group symbol or a number from 1 to 230.");
  }
  const settingCentering = group?.hallSymbol?.match(/^-?([PABCIFR])\b/)?.[1];
  const centering = input.centering === "auto" ? settingCentering || "P" : input.centering;
  if (group && input.centering !== "auto" && centering !== settingCentering) {
    throw new Error("The selected centering conflicts with the space-group setting. Choose Auto or clear the space group.");
  }
  const useSites = input.atoms?.some(atom => atom.occupancy == null || atom.occupancy > 0);
  let structure;
  if (useSites) {
    structure = expandSites(input.atoms, group, input.symmetryOperations || []);
  } else if (group || input.symmetryOperations?.length) {
    // Two inequivalent general positions preserve the requested space-group
    // symmetry even for metrics with a higher point symmetry.
    const sites = [[0.17321, 0.27814, 0.34729], [0.31429, 0.11738, 0.46853]].map(
      ([fractX, fractY, fractZ], i) => ({ fractX, fractY, fractZ, element: i ? "Ge" : "Si" })
    );
    structure = expandSites(sites, group, input.symmetryOperations || []);
  } else {
    const positions = centerings[centering];
    structure = { positions, numbers: positions.map(() => 1) };
  }
  const result = spglib.getSymmetryDataset({ lattice, ...structure }, { symprec: SYMPREC });
  if (!result.succeeded || !result.dataset.standardizedCell) {
    throw new Error("Could not determine crystal symmetry for this cell. Check the angles, centering, and space-group setting.");
  }

  const scene = result.dataset;
  const { number, internationalShort } = scene.spacegroup;
  if (!useSites && group && group.id !== number) {
    throw new Error(`These lattice parameters and this space-group setting are incompatible. The supplied cell gives ${internationalShort} (No. ${number}).`);
  }
  const bravais = bravaisByGroup[number];
  // Undo spglib's Cartesian rotation while keeping its standard axis order.
  const conventional = multiply(scene.standardizedCell.lattice, scene.stdRotationMatrix);
  const standardPrimitive = multiply(primitiveTransforms[bravais], conventional);
  const inputPrimitive = multiply(inputTransforms[centering] || primitiveTransforms.cP, lattice);
  const standardDual = reciprocalBasis(standardPrimitive, 1);
  const sameVolume = Math.abs(Math.abs(volume(inputPrimitive) / volume(standardPrimitive)) - 1) < 1e-4;
  const sameLattice = sameVolume && inputPrimitive.every(axis => standardDual.every(dual => {
    const coordinate = dot(axis, dual);
    return Math.abs(coordinate - Math.round(coordinate)) < 1e-4;
  }));
  const primitive = sameLattice ? inputPrimitive : standardPrimitive;
  return { conventional, primitive, reciprocal: reciprocalBasis(primitive),
    bravais, groupNumber: number, groupName: internationalShort, useSites,
    groupChanged: Boolean(group && group.id !== number) };
}

function reduceBasis(basis, symprec = SYMPREC) {
  const result = globalThis.spglibJS.niggliReduce(basis, { symprec });
  if (!result.succeeded) throw new Error("The lattice could not be reduced. Check the cell dimensions and angles.");
  return result.lattice;
}

function hpkotPath({ conventional, bravais, groupNumber }) {
  const p = parameters(conventional);
  const { a, b, c, cosbeta } = p;
  const sinbeta = Math.sqrt(1 - cosbeta ** 2);
  let primitive = multiply(primitiveTransforms[bravais], conventional);
  let variant = 1;
  switch (bravais) {
    case "cP":
    case "cF":
      variant = groupNumber <= 206 ? 1 : 2;
      break;
    case "tI":
      variant = c <= a ? 1 : 2;
      break;
    case "oF":
      if (1 / a ** 2 > 1 / b ** 2 + 1 / c ** 2) variant = 1;
      else if (1 / c ** 2 > 1 / a ** 2 + 1 / b ** 2) variant = 2;
      else variant = 3;
      break;
    case "oI":
      variant = c >= a && c >= b ? 1 : b >= a ? 3 : 2;
      break;
    case "oA":
      variant = b <= c ? 1 : 2;
      break;
    case "oC":
      variant = a <= b ? 1 : 2;
      break;
    case "hP":
      variant = [143, 144, 145, 146, 147, 148, 149, 151, 153, 157, 159, 160, 161, 162, 163]
        .includes(groupNumber) ? 1 : 2;
      break;
    case "hR":
      variant = Math.sqrt(3) * a <= Math.sqrt(2) * c ? 1 : 2;
      break;
    case "mC":
      if (b < a * sinbeta) variant = 1;
      else variant = -a * cosbeta / c + (a * sinbeta / b) ** 2 <= 1 ? 2 : 3;
      break;
    case "aP": {
      const reduced = reduceBasis(reciprocalBasis(conventional, 1));
      const products = reduced.map((_, i) => Math.abs(dot(reduced[(i+1)%3], reduced[(i+2)%3])));
      const smallest = products.indexOf(Math.min(...products));
      let ordered = [reduced[(smallest+1)%3], reduced[(smallest+2)%3], reduced[smallest]];
      const signs = ordered.map((_, i) => dot(ordered[(i+1)%3], ordered[(i+2)%3]) > 1e-12 ? 1 : -1);
      const targetSign = signs[0] * signs[1] * signs[2];
      ordered = ordered.map((axis, i) => scale(axis, targetSign * signs[i]));
      variant = targetSign > 0 ? 3 : 2;
      primitive = reciprocalBasis(ordered, 1);
      break;
    }
  }
  const key = bravais + variant;
  return { ...recipes[key]({ ...p, sinbeta }), reciprocal: reciprocalBasis(primitive), key };
}

const scTransforms = {
  CUB: primitiveTransforms.cP, TET: primitiveTransforms.tP, HEX: primitiveTransforms.hP,
  FCC: primitiveTransforms.cF, ORCF: primitiveTransforms.oF,
  BCC: primitiveTransforms.cI, BCT: primitiveTransforms.tI, ORCI: primitiveTransforms.oI,
  ORC: primitiveTransforms.oP, ORCC: primitiveTransforms.oC,
  MCL: primitiveTransforms.mP, MCLC: [[0.5, 0.5, 0], [-0.5, 0.5, 0], [0, 0, 1]]
};

function metric(basis) {
  return basis.map(axis => basis.map(other => dot(axis, other))).flat();
}

function scCandidate(type, basis) {
  const [A, B, C] = basis.map(norm);
  const [ab, bc, ca] = [dot(basis[0], basis[1]), dot(basis[1], basis[2]), dot(basis[2], basis[0])];
  const mean = (A + B + C) / 3;
  let [a, b, c] = [A, B, C];
  let cosine = 0;
  switch (type) {
    case "CUB": a = b = c = mean; break;
    case "FCC": a = b = c = Math.SQRT2 * mean; break;
    case "BCC": a = b = c = 2 * mean / Math.sqrt(3); break;
    case "TET":
    case "HEX": b = a; break;
    case "BCT":
    case "ORCI":
      [a, b, c] = [A*A + bc, B*B + ca, C*C + ab].map(v => Math.sqrt(2 * v));
      if (type === "BCT") b = a;
      break;
    case "ORCF": [a, b, c] = [bc, ca, ab].map(v => 2 * Math.sqrt(v)); break;
    case "ORCC": [a, b] = [Math.sqrt(2 * (A*A + ab)), Math.sqrt(2 * (B*B - ab))]; break;
    case "MCL": cosine = bc / (B * C); break;
    case "MCLC":
      [a, b] = [Math.sqrt(2 * (B*B - ab)), Math.sqrt(2 * (A*A + ab))];
      cosine = 2 * bc / (b * c);
      if (b > c) b = c = (b + c) / 2;
      break;
    case "RHL": {
      cosine = bc / (B * C);
      if (!(cosine > -0.5 && cosine < 1)) return null;
      // Only the Gram matrix is needed for the metric fit.
      const model = [a*a, a*a*cosine, a*a*cosine, a*a*cosine, a*a, a*a*cosine, a*a*cosine, a*a*cosine, a*a];
      return { a, alpha: Math.acos(cosine) * 180 / Math.PI, model };
    }
    case "TRI": return { a, b, c, model: metric(basis) };
  }
  if (![a,b,c].every(value => value > 0)) return null;
  if (["ORC","ORCF","ORCI"].includes(type) && !(a < b && b < c)) return null;
  if (type === "ORCC" && a >= b) return null;
  if (["MCL","MCLC"].includes(type) && !(b <= c && cosine > 0 && cosine < 1)) return null;
  const conventional = [[a, 0, 0], [0, b, 0], [0, c * cosine, c * Math.sqrt(1 - cosine ** 2)]];
  if (type === "HEX") conventional[1] = [-b / 2, b * Math.sqrt(3) / 2, 0];
  const model = metric(multiply(scTransforms[type], conventional));
  return { a, b, c, alpha: Math.acos(cosine) * 180 / Math.PI, model };
}

function scVariant(type, { a, b, c, alpha }, reciprocal) {
  switch (type) {
    case "BCT": return c < a ? "BCT1" : "BCT2";
    case "ORCF": {
      const difference = 1 / a ** 2 - 1 / b ** 2 - 1 / c ** 2;
      return Math.abs(difference) < SYMPREC ? "ORCF3" : difference > 0 ? "ORCF1" : "ORCF2";
    }
    case "RHL": return alpha < 90 ? "RHL1" : "RHL2";
    case "MCLC": {
      const gamma = Math.acos(parameters(reciprocal).cosgamma) * 180 / Math.PI;
      if (Math.abs(gamma - 90) < SYMPREC) return "MCLC2";
      if (gamma > 90) return "MCLC1";
      const angle = alpha * Math.PI / 180;
      const difference = b * Math.cos(angle) / c + (b * Math.sin(angle) / a) ** 2 - 1;
      return Math.abs(difference) < SYMPREC ? "MCLC4" : difference < 0 ? "MCLC3" : "MCLC5";
    }
    case "TRI": {
      const { cosalpha, cosbeta, cosgamma } = parameters(reciprocal);
      if (Math.abs(cosgamma) < 1e-8) {
        if (cosalpha < 0 && cosbeta < 0) return "TRI2a";
        if (cosalpha > 0 && cosbeta > 0) return "TRI2b";
      }
      if (cosalpha <= cosgamma + 1e-12 && cosbeta <= cosgamma + 1e-12 && cosgamma < 0) return "TRI1a";
      if (cosalpha >= cosgamma - 1e-12 && cosbeta >= cosgamma - 1e-12 && cosgamma > 0) return "TRI1b";
      return null;
    }
    default: return type;
  }
}

function scPath(primitive) {
  const reduced = reduceBasis(primitive);
  const normalization = Math.abs(volume(primitive)) ** (-2 / 3);
  for (const [type, changes] of Object.entries(basisChanges)) {
    let best;
    for (const change of changes) {
      const candidate = multiply(change, reduced);
      const spec = scCandidate(type, candidate);
      if (!spec || metric(candidate).some((value, i) => Math.abs(value - spec.model[i]) * normalization > SYMPREC)) continue;
      const reciprocal = reciprocalBasis(candidate);
      const key = scVariant(type, spec, reciprocal);
      if (!key) continue;
      const defect = candidate.reduce((product, axis) => product * norm(axis), 1);
      if (!best || defect < best.defect - 1e-12 * defect) best = { key, reciprocal, spec, defect };
    }
    if (!best) continue;
    const recipe = paths[best.key];
    const coordinates = recipe.points ? null : pointFunctions[type]({ ...best.spec, variant: best.key });
    const points = recipe.points || Object.fromEntries(recipe.labels.match(/[A-Z]\d*/g).map(
      (label, index) => [label, coordinates[index]]
    ));
    return { sections: recipe.sections, points, reciprocal: best.reciprocal, key: best.key };
  }
  throw new Error("Could not identify a Setyawan–Curtarolo path for this lattice. Try Hinuma or enter a custom path.");
}

function displayLabel(label) {
  return /^GAMMA$/i.test(label) ? "Γ" : label;
}

export function standardPath(lattice, convention) {
  const recipe = convention === "sc" ? scPath(lattice.primitive) : hpkotPath(lattice);
  const points = Object.fromEntries(Object.entries(recipe.points).map(([label, coordinates]) => {
    const point = combine(coordinates, recipe.reciprocal);
    const k = lattice.primitive.map(axis => dot(point, axis) / TAU);
    return [label, { label: convention === "sc" && label === "G" ? "Γ" : displayLabel(label), k, point }];
  }));
  const sections = recipe.sections.map(line => line.split(" ").map(label => points[label]));
  if (sections.flat().some(node => !node || !node.k.every(Number.isFinite))) {
    throw new Error("This lattice is on a special-point boundary. Try the other path convention or enter a custom path.");
  }
  return { sections, key: recipe.key, points: Object.values(points) };
}

export function parseNamedPath(text, reference) {
  // Unicode normalization handles subscript suffixes such as W₂.
  const normalizeName = name => name.trim().normalize("NFKC").toUpperCase().replace(/_/g, "")
    .replace(/^GAMMA$/, "Γ").replace(/^Σ/, "SIGMA").replace(/^Λ/, "LAMBDA").replace(/^Δ/, "DELTA");
  const points = new Map(reference.points.map(node => [normalizeName(node.label), node]));
  if (!points.has("G")) points.set("G", points.get("Γ"));

  const sections = text.split("|").map(section => {
    const names = section.trim().split(/\s*[-‐‑‒–—−]\s*/);
    if (names.some(name => !name)) throw new Error("Enter a point name on each side of a dash or section break.");
    return names.map(name => {
      const node = points.get(normalizeName(name));
      if (!node) throw new Error(`Unknown point “${name}” for this lattice and reference convention.`);
      if (!node.k.every(Number.isFinite)) throw new Error(`Point “${name}” is undefined at this lattice boundary.`);
      return node;
    });
  });
  return { sections, key: "Custom" };
}

export function parseCustomPath(text, reciprocal) {
  const sections = [];
  let section = [];
  const finishSection = () => {
    if (section.length) sections.push(section);
    section = [];
  };
  const labels = new Map();
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line === "|") { finishSection(); return; }
    const [name, ...values] = line.split(/[\s,]+/);
    const k = values.map(Number);
    if (k.length !== 3 || !k.every(Number.isFinite) || !name) {
      throw new Error(`Path line ${i + 1} needs a label and three finite k coordinates.`);
    }
    const label = displayLabel(name);
    const existing = labels.get(label);
    if (existing && norm(subtract(existing, k)) > 1e-10) {
      throw new Error(`The label ${label} has different coordinates on line ${i + 1}.`);
    }
    labels.set(label, k);
    const point = combine(k, reciprocal);
    if (!Number.isFinite(norm(point))) throw new Error(`Path coordinates on line ${i + 1} are too large.`);
    section.push({ label, k, point });
  });
  finishSection();
  if (!sections.length) throw new Error("Enter at least one labeled k-point.");
  return { sections, key: "Custom" };
}

export function firstZone(reciprocal) {
  // A 3D Selling-reduced obtuse superbase determines all Voronoi face
  // candidates. Its subset sums also cover skew cells with far-away indices.
  const reduced = reduceBasis(reciprocal);
  const factor = Math.max(...reduced.map(norm));
  const vectors = reduced.map(axis => scale(axis, 1 / factor));
  vectors.push(scale(vectors.reduce(add, ZERO), -1));
  for (let step = 0; ; step += 1) {
    const first = vectors.findIndex((v, i) => vectors.some(
      (w, j) => j > i && dot(v, w) > 1e-12 * norm(v) * norm(w)));
    if (first === -1) break;
    if (step === 500) throw new Error("Could not construct the first Brillouin zone for this cell.");
    const pivot = vectors[first];
    const second = vectors.findIndex((w, j) => j > first && dot(pivot, w) > 1e-12 * norm(pivot) * norm(w));
    vectors.forEach((v, i) => {
      if (i !== second) vectors[i] = i === first ? scale(pivot, -1) : add(v, pivot);
    });
  }
  const candidates = [...vectors, ...vectors.slice(1).map(v => add(vectors[0], v))];
  const planes = candidates.flatMap(v => [v, scale(v, -1)]).map(v => ({ n: normalize(v), d: norm(v) / 2 }));
  const vertices = [];
  const tolerance = Math.min(...planes.map(plane => plane.d)) * 1e-7;
  for (let i = 0; i < planes.length - 2; i += 1) {
    for (let j = i + 1; j < planes.length - 1; j += 1) {
      for (let k = j + 1; k < planes.length; k += 1) {
        const [a, b, c] = [planes[i], planes[j], planes[k]];
        const bc = cross(b.n, c.n);
        const det = dot(a.n, bc);
        if (Math.abs(det) < 1e-12) continue;
        const p = scale(add(add(scale(bc, a.d), scale(cross(c.n, a.n), b.d)),
          scale(cross(a.n, b.n), c.d)), 1 / det);
        if (planes.some(plane => dot(p, plane.n) > plane.d + tolerance)) continue;
        if (!vertices.some(v => norm(subtract(v, p)) <= tolerance)) vertices.push(p);
      }
    }
  }
  const faces = [];
  const edges = new Map();
  for (const { n, d } of planes) {
    const indices = vertices.map((v, i) => Math.abs(dot(v, n) - d) <= tolerance ? i : -1).filter(i => i >= 0);
    if (indices.length < 3) continue;
    const center = scale(indices.reduce((p, i) => add(p, vertices[i]), ZERO), 1 / indices.length);
    const x = normalize(subtract(vertices[indices[0]], center));
    const y = cross(n, x);
    const angle = i => Math.atan2(dot(subtract(vertices[i], center), y), dot(subtract(vertices[i], center), x));
    indices.sort((i, j) => angle(i) - angle(j));
    faces.push({ indices, normal: n });
    indices.forEach((i, index) => {
      const j = indices[(index + 1) % indices.length];
      edges.set(i < j ? `${i},${j}` : `${j},${i}`, [i, j]);
    });
  }
  if (vertices.length < 4 || faces.length < 4 || vertices.length - edges.size + faces.length !== 2) {
    throw new Error("Could not construct a closed Brillouin zone. Check the cell dimensions and angles.");
  }
  const surfaceFractions = reciprocal.map(v => Math.min(...planes.map(({ n, d }) =>
    dot(v, n) > 0 ? factor * d / dot(v, n) : Infinity)));
  return { vertices: vertices.map(v => scale(v, factor)), faces, edges: [...edges.values()], surfaceFractions };
}
