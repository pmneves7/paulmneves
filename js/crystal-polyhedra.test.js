const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./crystal-model.js");

const { polyhedronTopology, createGlb, recipeToShareToken, sceneFromShareToken } = globalThis.CrystalModel;

function cube() {
  return [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z) => [x, y, z])));
}

test("cube hull triangles cover each face once and edges exclude face diagonals", () => {
  const vertices = cube();
  const hull = polyhedronTopology(vertices);
  assert.equal(hull.planar, false);
  assert.equal(hull.triangles.length, 12);
  assert.equal(hull.edges.length, 12);
  const faceCounts = new Map();
  hull.triangles.forEach((face) => {
    const axis = [0, 1, 2].find((n) => face.every((index) => vertices[index][n] === vertices[face[0]][n]));
    assert.notEqual(axis, undefined);
    const side = vertices[face[0]][axis];
    const key = `${axis}|${side}`;
    faceCounts.set(key, (faceCounts.get(key) || 0) + 1);

    const [a, b, c] = face.map((index) => vertices[index]);
    const u = (axis + 1) % 3;
    const v = (axis + 2) % 3;
    assert.ok(((b[u] - a[u]) * (c[v] - a[v]) - (b[v] - a[v]) * (c[u] - a[u])) * side > 0);
  });
  assert.deepEqual([...faceCounts.values()], [2, 2, 2, 2, 2, 2]);
  hull.edges.forEach(([a, b]) => {
    assert.equal(vertices[a].filter((coordinate, axis) => coordinate !== vertices[b][axis]).length, 1);
  });
});

test("planar coordination retains the perimeter and rejects collinear sites", () => {
  const vertices = [[0, 0, 0], [1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0], [0, 1, 0], [1, 1, 0]];
  const hull = polyhedronTopology(vertices);
  assert.equal(hull.planar, true);
  assert.equal(hull.triangles.length, 2);
  assert.equal(hull.edges.length, 4);
  assert.ok(hull.edges.flat().every((index) => [1, 2, 3, 4, 6].includes(index)));
  assert.equal(polyhedronTopology([[0, 0, 0], [1, 1, 1], [2, 2, 2]]), null);
});

test("periodic polyhedra respect the search boundary and retain hidden sites and zero display settings in share links", () => {
  const controls = {
    "crystal-a": 10, "crystal-b": 10, "crystal-c": 10, "crystal-spacegroup": "P 1",
    "show-cell-outline": false, "atom-lighting-mode": "flat"
  };
  const atoms = [[0.05, 0.5, 0.5], [0.95, 0.5, 0.5], [0.15, 0.5, 0.5], [0.05, 0.6, 0.5], [0.05, 0.5, 0.6]]
    .map(([fractX, fractY, fractZ], i) => ({ label: i ? `O${i}` : "Ti1", element: i ? "O" : "Ti", fractX, fractY, fractZ, occupancy: 1 }));
  const rule = {
    selectorA: "element:Ti", selectorB: "element:O", cutoff: 1.2, style: "polyhedra",
    boundaryMode: "search", faceOpacity: 0, edgeThickness: 0
  };
  const recipe = { controls, atoms, elementStyles: { Ti: { visible: false }, O: { visible: false } }, bondRules: [rule] };
  const scene = sceneFromShareToken(recipeToShareToken(recipe));
  assert.equal(scene.material.mode, "flat");
  assert.equal(scene.atoms.length, 0);
  assert.equal(scene.polyhedra.length, 1);
  assert.equal(scene.polyhedra[0].vertices.length, 4);
  assert.ok(scene.polyhedra[0].vertices.some((point) => point.x < 0));
  assert.equal(scene.polyhedra[0].opacity, 0);
  assert.equal(scene.polyhedra[0].edgeRadius, 0);
  rule.boundaryMode = "inside";
  const inside = sceneFromShareToken(recipeToShareToken(recipe));
  assert.equal(inside.polyhedra[0].vertices.length, 3);
});

test("face-only and edge-only polyhedra export separate mesh geometry", async () => {
  const vertices = cube();
  const readGlb = async (appearance) => {
    const blob = createGlb({ polyhedra: [{ center: [0, 0, 0], vertices, ...appearance }] });
    const buffer = Buffer.from(await blob.arrayBuffer());
    return JSON.parse(buffer.toString("utf8", 20, 20 + buffer.readUInt32LE(12)));
  };
  const faces = await readGlb({ opacity: 0.25, edgeRadius: 0 });
  const [primitive] = faces.meshes[0].primitives;
  assert.equal(faces.meshes[0].primitives.length, 1);
  assert.equal(faces.accessors[primitive.indices].count, 36);
  assert.equal(faces.materials[primitive.material].alphaMode, "BLEND");
  const edges = await readGlb({ opacity: 0, edgeRadius: 0.03 });
  assert.equal(edges.meshes[0].primitives.length, 1);
  assert.equal(edges.materials[0].alphaMode, undefined);
});
