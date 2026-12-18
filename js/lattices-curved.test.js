const assert = require('node:assert/strict');
const { test } = require('node:test');

require('./lattices.js');
require('./lattices-curved.js');
require('./lattices-inward.js');
require('./minesweeper-camera.js');

const L = globalThis.Lattices;
const camera = globalThis.MinesweeperCamera;
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} differs from ${b}`);

function checkAdjacency({ tiles, neighbors }) {
  const connected = new Set([0]);
  for (const id of connected) {
    const near = neighbors[id];
    assert.equal(new Set(near).size, near.length);
    assert.ok(!near.includes(id));
    for (const other of near) {
      assert.ok(neighbors[other].includes(id));
      connected.add(other);
    }
  }
  assert.equal(connected.size, tiles.length);
}

test('hyperbolic patches keep regular pentagons and a triangle-heptagon medial network', () => {
  for (const [name, sizes] of [['hyperbolic-pentagons', [5]], ['hyperbolic-kagome', [3, 7]]]) {
    for (const count of [20, 120, 5000]) {
      const board = L.get(name).build(count);
      assert.equal(board.tiles.length, count);
      assert.deepEqual(new Set(board.tiles.map((tile) => tile.surfacePoints.length)), new Set(sizes));
      checkAdjacency(board);
      let edge;
      for (const { surfacePoints } of board.tiles) {
        for (let i = 0; i < surfacePoints.length; i += 1) {
          const [x, y, t] = surfacePoints[i];
          const [u, v, s] = surfacePoints[(i + 1) % surfacePoints.length];
          near(t * t - x * x - y * y, 1);
          const coshLength = t * s - x * u - y * v;
          edge ??= coshLength;
          near(coshLength, edge);
        }
      }
    }
  }
});

test('globe meshes close with each edge shared by two faces', () => {
  for (const [name, triangles] of [['spherical-pentagons', 0], ['spherical-kagome', 20]]) {
    const board = L.get(name).build(120);
    assert.equal(board.tiles.length, 12 + triangles);
    assert.equal(board.tiles.filter((tile) => tile.surfacePoints.length === 3).length, triangles);
    checkAdjacency(board);
    const edges = new Map();
    for (const tile of board.tiles) {
      const points = tile.surfacePoints.map((p) => {
        near(Math.hypot(...p), 1);
        return p.map((v) => Math.round(v * 1e7)).join(',');
      });
      points.forEach((p, i) => {
        const edge = [p, points[(i + 1) % points.length]].sort().join('|');
        edges.set(edge, (edges.get(edge) || 0) + 1);
      });
    }
    assert.deepEqual(new Set(edges.values()), new Set([2]));
  }
});

test('disk panning and globe rotation carry the point held by the player', () => {
  const { tiles } = L.get('hyperbolic-pentagons').build(120);
  const disk = camera.hyperbolic(tiles);
  assert.match(disk.project(tiles[0]).path, / A/);
  disk.drag([0, 0], [0.45, -0.2]);
  const panned = disk.project(tiles[0]);
  near(panned.labelX, 0.45);
  near(panned.labelY, -0.2);
  disk.drag([0.45, -0.2], [0, 0]);
  near(disk.project(tiles[0]).labelX, 0);
  near(disk.project(tiles[0]).labelY, 0);

  const globe = camera.spherical();
  const front = { center: [0, 0, 1], surfacePoints: [[0, .6, .8], [.6, 0, .8], [0, -.6, .8]] };
  globe.drag([0, 0], [0.5, 0.3]);
  const turned = globe.project(front);
  near(turned.labelX, 0.5);
  near(turned.labelY, 0.3);
  globe.reset();
  globe.drag([0, 0], [1, 0]);
  assert.match(globe.project(front).path, / A1,1/);
  globe.drag([0, 0], [1, 0]);
  assert.equal(globe.project(front).path, '');
});

test('an inward stage fills the frame between two half-scale squares with right triangles', () => {
  const board = L.get('inward-triangles').build();
  assert.equal(board.tiles.length, 32);
  checkAdjacency(board);
  near(board.tiles.reduce((sum, tile) => sum + L.polygonArea(tile.points), 0), 3);
  for (const { points, cx, cy } of board.tiles) {
    assert.ok(Math.max(Math.abs(cx), Math.abs(cy)) > 0.5);
    const lengths = points.map(([x, y], i) => {
      const [u, v] = points[(i + 1) % 3];
      return Math.hypot(x - u, y - v);
    }).sort((a, b) => a - b);
    near(lengths[0], lengths[1]);
    near(lengths[2], Math.SQRT2 * lengths[0]);
  }
});
