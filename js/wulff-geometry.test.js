const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const context = {};
context.window = context;
vm.createContext(context);
for (const name of ["space-groups-data", "spacegroup-settings-data", "spacegroup-engine", "laue-math", "laue-intensity", "wulff-geometry", "wulff-inverse"]) {
  vm.runInContext(readFileSync(path.join(__dirname, name + ".js"), "utf8"), context);
}
const { construct, parseMiller } = context.WulffGeometry;
const { fitArea } = context.WulffInverse;
const cubic = { a: 4, b: 4, c: 4, alpha: 90, beta: 90, gamma: 90, spaceGroup: "225" };

function surfaces(...rows) {
  return rows.map(([plane, energy], index) => ({ hkl: parseMiller(plane), energy, row: index + 1 }));
}

function close(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} differs from ${expected}`);
}

test("signed, barred, compact and multi-digit Miller indices parse unambiguously", () => {
  assert.equal(parseMiller("(1̅10)").join(","), "-1,1,0");
  assert.equal(parseMiller("{1, −2, 10}").join(","), "1,-2,10");
  assert.equal(parseMiller("211").join(","), "2,1,1");
  for (const invalid of ["000", "1111", "2.1 0 1", "1,0", "1 0 1)", "1,,1,0"]) {
    assert.equal(parseMiller(invalid), null, invalid);
  }
});

test("cubic {100} forms a cube and a redundant {111} contributes no area", () => {
  const model = construct(cubic, surfaces(["100", 1], ["111", Math.sqrt(3)]));
  assert.equal(model.faces.length, 6);
  assert.ok(model.faces.every(face => face.vertices.length === 4));
  assert.equal(model.families[1].count, 0);
  close(model.families[0].area, 24);
  close(model.families[0].fraction, 1);
});

test("cubic {111} cuts eight corners as its energy drops, independent of common energy or cell scale", () => {
  for (const factor of [0.125, 1, 17]) {
    const model = construct({ ...cubic, a: 4 * factor, b: 4 * factor, c: 4 * factor },
      surfaces(["100", factor], ["111", Math.sqrt(3) * 0.75 * factor]));
    assert.equal(model.faces.length, 14);
    assert.equal(model.families[1].count, 8);
    close(model.families[1].area, 8 * Math.sqrt(3) * (3 / 4) ** 2 / 2);
    close(model.families[0].fraction + model.families[1].fraction, 1);
  }
});

test("opposite planes remain inequivalent in a polar space group", () => {
  const model = construct({ ...cubic, c: 6, spaceGroup: "P 4 m m" },
    surfaces(["100", 1], ["001", 2], ["00-1", 3]));
  assert.deepEqual(Array.from(model.families, family => family.count), [4, 1, 1]);
  const top = model.faces.find(face => face.family === 1);
  const bottom = model.faces.find(face => face.family === 2);
  close(top.center[2], 2);
  close(bottom.center[2], -3);
  close(model.families[0].area, 40);
  assert.throws(() => construct({ ...cubic, spaceGroup: "P 4 m m" }, surfaces(["100", 1], ["001", 2])),
    /leave the shape open/);
});

test("hexagonal families use reciprocal normals and ignore space-group translations", () => {
  const cell = { ...cubic, c: 6, gamma: 120, spaceGroup: "194" };
  const model = construct(cell, surfaces(["100", 1], ["001", 2]));
  assert.deepEqual(Array.from(model.families, family => family.count), [6, 2]);
  const face = model.faces.find(face => face.indices.join(",") === "1,0,0");
  close(face.normal[0], Math.sqrt(3) / 2);
  close(face.normal[1], 1 / 2);
  close(model.families[1].area, 4 * Math.sqrt(3));
  assert.throws(() => construct({ ...cell, gamma: 90 }, surfaces(["100", 1], ["001", 2])), /space-group setting/);
});

test("CIF operations take precedence over a nominal space group", () => {
  const cell = { ...cubic, gamma: 100, symmetryOperations: ["x,y,z", "-x+1/2,-y,-z"] };
  const model = construct(cell, surfaces(["100", 1], ["010", 1], ["001", 1]));
  assert.deepEqual(Array.from(model.families, family => family.count), [2, 2, 2]);
  assert.throws(() => construct(cell, surfaces(["100", 1], ["-2 0 0", 2])), /rows 1 and 2 describe the same family/);
});

test("large energy ratios expand the construction bounds without adding artificial facets", () => {
  const model = construct({ ...cubic, spaceGroup: "P -1" }, surfaces(["100", 70], ["010", 1], ["001", 2]));
  assert.equal(model.faces.length, 6);
  close(model.families[0].area, 16);
  close(model.families[1].area, 1120);
  close(model.families[2].area, 560);
});

function fittedShape(cell, planes, fit) {
  return construct(cell, planes.map((surface, i) => ({ ...surface, energy: fit.energies[i] })));
}

test("area fitting increases and decreases the selected family while preserving the other ratios", async () => {
  const planes = surfaces(["100", 1.04], ["110", 1], ["111", 1.035], ["210", 1.06], ["211", 1.045], ["310", 1.065]);
  const initial = construct(cubic, planes);
  for (const target of [0.42, 0.02]) {
    const result = await fitArea(cubic, planes, 0, target);
    const fitted = fittedShape(cubic, planes, result);
    assert.equal(result.approximate, false);
    assert.equal(result.energies[1], planes[1].energy);
    assert.notEqual(result.energies[0], planes[0].energy);
    assert.ok(Math.abs(fitted.families[0].fraction - target) < 0.0001);
    for (let i = 1; i < planes.length; i += 1) {
      const before = initial.families[i].fraction / (1 - initial.families[0].fraction);
      assert.ok(Math.abs(fitted.families[i].fraction - (1 - target) * before) < 0.0001);
    }
  }
});

test("a target area can activate a dormant or new family", async () => {
  for (const energy of [10, null]) {
    const planes = surfaces(["100", 4], ["111", energy]);
    const result = await fitArea(cubic, planes, 1, 0.3);
    assert.equal(result.energies[0], 4);
    assert.ok(result.energies[1] < 4 * Math.sqrt(3));
    assert.ok(Math.abs(fittedShape(cubic, planes, result).families[1].fraction - 0.3) < 0.0001);
  }
});

test("zero and full area targets remove redundant families without adding new facets", async () => {
  const planes = surfaces(["100", 1], ["111", 1.2], ["110", 10]);
  for (const target of [0, 1]) {
    const result = await fitArea(cubic, planes, 1, target);
    const fitted = fittedShape(cubic, planes, result);
    close(fitted.families[1].fraction, target);
    assert.equal(fitted.families[2].count, 0);
  }
});

test("a polar prism fits its target when opposite facets must have equal areas", async () => {
  const cell = { ...cubic, spaceGroup: "P 4 m m" };
  const planes = surfaces(["100", 1], ["001", 2], ["00-1", 3]);
  const result = await fitArea(cell, planes, 1, 0.4);
  const fitted = fittedShape(cell, planes, result);
  assert.ok(Math.abs(fitted.families[1].fraction - 0.4) < 0.0002);
  close(fitted.families[1].fraction, fitted.families[2].fraction);
  assert.equal(result.approximate, true);
  await assert.rejects(fitArea(cell, planes, 1, 0.7), /could not reach that area share/i);
  await assert.rejects(fitArea(cell, planes, 1, 0), /would leave the crystal open/);
});

test("an area fit can be canceled before updating the result", async () => {
  const controller = new AbortController();
  const options = { signal: controller.signal, yieldFrame: () => controller.abort() };
  await assert.rejects(fitArea(cubic, surfaces(["100", 1], ["111", 1.2]), 1, 0.3, options), { name: "AbortError" });
});
