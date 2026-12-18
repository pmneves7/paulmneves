import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
import createSpglibWasm from "./vendor/spglibjs/spglib.mjs";

for (const script of [
  "space-groups-data.js", "spacegroup-settings-data.js", "spacegroup-engine.js",
  "cif-parser.js", "crystal-model.js", "vendor/spglibjs/spglibjs.global.js"
]) {
  vm.runInThisContext(fs.readFileSync(new URL(script, import.meta.url), "utf8"), { filename: script });
}
const math = { window: {}, Math };
vm.runInNewContext(fs.readFileSync(new URL("laue-math.js", import.meta.url), "utf8"), math);
globalThis.LaueMath = math.window.LaueMath;

const wasmBinary = fs.readFileSync(new URL("vendor/spglibjs/spglib.wasm", import.meta.url));
const spglib = await globalThis.spglibJS.createSpglib({ moduleFactory: () => createSpglibWasm({ wasmBinary }) });
const { analyzeLattice, firstZone, parseCustomPath, parseNamedPath, standardPath } = await import("./brillouin-zone-math.mjs");
const { BrillouinZoneView } = await import("./brillouin-zone-view.mjs");
const { cross, dot, norm, subtract } = globalThis.LaueMath;

function lattice([a, b, c, alpha = 90, beta = 90, gamma = 90], options = {}) {
  return analyzeLattice({ cell: { a, b, c, alpha, beta, gamma }, centering: "auto", ...options }, spglib);
}

function close(actual, expected, tolerance = 1e-8) {
  assert.ok(Math.abs(actual - expected) < tolerance, `Expected ${actual} to be within ${tolerance} of ${expected}`);
}

function checkVolume(zone, basis) {
  const volume = zone.faces.reduce((total, { indices }) => {
    const [a, b, ...rest] = indices.map(index => zone.vertices[index]);
    let previous = b;
    for (const p of rest) {
      total += dot(a, cross(previous, p)) / 6;
      previous = p;
    }
    return total;
  }, 0);
  close(volume / Math.abs(dot(basis[0], cross(basis[1], basis[2]))), 1);
}

test("the cube, FCC truncated octahedron, and BCC rhombic dodecahedron use primitive translation volumes", () => {
  for (const [centering, vertices, faces] of [["P", 8, 6], ["F", 24, 14], ["I", 14, 12]]) {
    const { reciprocal } = lattice([4, 4, 4], { centering });
    const zone = firstZone(reciprocal);
    assert.equal(zone.vertices.length, vertices);
    assert.equal(zone.faces.length, faces);
    close(zone.surfaceFractions[0], 0.5);
    checkVolume(zone, reciprocal);
  }
});

test("zone construction is invariant to large integer shears of the reciprocal basis", () => {
  const cube = [[1, 0, 0], [37, 1, 0], [19, -46, 1]];
  const zone = firstZone(cube);
  assert.equal(zone.vertices.length, 8);
  assert.equal(zone.faces.length, 6);
  checkVolume(zone, cube);
  close(zone.surfaceFractions[1], 0.5 / 37);
});

test("HPKOT and Setyawan–Curtarolo retain disconnected sections and distinct G and Γ points", () => {
  const silicon = lattice([5.431, 5.431, 5.431], { group: "Fd-3m" });
  assert.equal(silicon.groupNumber, 227);
  assert.equal(standardPath(silicon, "hpkot").sections.map(s => s.map(n => n.label).join("")).join("|"), "ΓXU|KΓLWX");
  assert.equal(standardPath(silicon, "sc").sections.map(s => s.map(n => n.label).join("")).join("|"), "ΓXWKΓLUWLK|UX");

  const tetragonal = lattice([4, 4, 6], { centering: "I" });
  const path = standardPath(tetragonal, "hpkot");
  assert.equal(path.key, "tI2");
  const nodes = path.sections.flat();
  assert.ok(nodes.some(node => node.label === "Γ" && norm(node.point) === 0));
  assert.ok(nodes.some(node => node.label === "G" && norm(node.point) > 0));
});

test("both conventions map k-points back to the displayed primitive reciprocal vectors", () => {
  for (const [cell, centering, hpkotKey, scKey] of [
    [[4, 5, 7, 90, 105, 90], "C", "mC2", "MCLC3"],
    [[3, 3, 9, 90, 90, 120], "R", "hR1", "RHL1"],
    [[4, 5, 7, 86, 103, 109], "P", "aP3", "TRI1b"]
  ]) {
    const data = lattice(cell, { centering });
    const zone = firstZone(data.reciprocal);
    checkVolume(zone, data.reciprocal);
    for (const [convention, key] of [["hpkot", hpkotKey], ["sc", scKey]]) {
      const path = standardPath(data, convention);
      assert.equal(path.key, key);
      for (const { k, point } of path.sections.flat()) {
        data.primitive.forEach((axis, index) => close(dot(axis, point), 2 * Math.PI * k[index]));
        zone.faces.forEach(({ indices, normal }) =>
          assert.ok(dot(subtract(point, zone.vertices[indices[0]]), normal) < 1e-8)
        );
      }
    }
  }
});

test("CIF sites can recover a primitive translation lattice from a P1 supercell", () => {
  const cif = globalThis.parseCif(`data_supercell
_cell_length_a 8
_cell_length_b 4
_cell_length_c 4
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
_space_group_IT_number 1
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
Si1 Si 0 0 0
Si2 Si 0.5 0 0`);
  const data = lattice([cif.a, cif.b, cif.c], { group: cif.spaceGroupNumber, atoms: cif.atoms });
  assert.equal(data.groupNumber, 221);
  assert.equal(data.groupChanged, true);
  close(Math.abs(dot(data.primitive[0], cross(data.primitive[1], data.primitive[2]))), 64);
});

test("custom coordinates use the displayed primitive basis and keep branch breaks", () => {
  const { reciprocal } = lattice([4, 4, 4], { centering: "F" });
  const path = parseCustomPath("Gamma 0 0 0\nG 0.5 0 0\n\nX 0 0.5 0\nY 0 0 0.5", reciprocal);
  assert.equal(path.sections.length, 2);
  assert.equal(path.sections[0][0].label, "Γ");
  assert.equal(path.sections[0][1].label, "G");
  close(norm(path.sections[0][1].point), norm(reciprocal[0]) / 2);
  assert.throws(() => parseCustomPath("Q NaN 0 0", reciprocal), /line 1/);
  assert.throws(() => parseCustomPath("Q 0 0 0\nQ 1 0 0", reciprocal), /different coordinates/);
});

test("named paths use the selected convention, including points outside the suggested path", () => {
  const silicon = lattice([5.431, 5.431, 5.431], { group: "Fd-3m" });
  const hinuma = standardPath(silicon, "hpkot");
  const setyawan = standardPath(silicon, "sc");
  const sample = parseNamedPath("Γ–X–U | K–Γ–L–W–X", hinuma);
  assert.deepEqual(sample.sections, hinuma.sections);

  const changed = parseNamedPath("Gamma - W₂ | u—x", hinuma);
  assert.deepEqual(changed.sections.map(s => s.map(n => n.label)), [["Γ", "W_2"], ["U", "X"]]);
  assert.ok(!hinuma.sections.flat().some(node => node.label === "W_2"));
  assert.throws(() => parseNamedPath("Γ–W₂", setyawan), /Unknown point/);
  assert.throws(() => parseNamedPath("Γ–X |", hinuma), /section break/);

  const tetragonal = standardPath(lattice([4, 4, 6], { centering: "I" }), "hpkot");
  const [[gamma, g]] = parseNamedPath("Γ-G", tetragonal).sections;
  assert.equal(norm(gamma.point), 0);
  assert.ok(norm(g.point) > 0);
});

test("a near-side point follows both horizontal and vertical rotation drags", () => {
  const view = Object.create(BrillouinZoneView.prototype);
  view.camera = view.defaultCamera();
  view.scheduleDraw = () => {};
  const near = view.camera.forward;
  view.rotate(20, 25);
  assert.ok(dot(near, view.camera.right) > 0);
  assert.ok(dot(near, view.camera.up) < 0);
  close(norm(view.camera.forward), 1);
});
