const assert = require('node:assert/strict');
const { test } = require('node:test');

require('./lattices.js');
require('./lattices-hat.js');

const L = globalThis.Lattices;
const hat = L.get('hat');
const EPSILON = 1e-6;

test('Hat builds connected boards of congruent tiles at preset and custom sizes', () => {
  assert.equal(hat.group, 'Quasicrystals');
  for (const wanted of [20, 120, 350, 800, 1000, 5000]) {
    const { tiles, neighbors } = hat.build(wanted);
    assert.ok(Math.abs(tiles.length - wanted) <= wanted * 0.08, `Requested ${wanted}, got ${tiles.length}`);
    assert.deepEqual(new Set(tiles.map((tile) => tile.shape)), new Set([0, 1]));

    const connected = new Set([0]);
    for (const id of connected) {
      for (const other of neighbors[id]) connected.add(other);
    }
    assert.equal(connected.size, tiles.length);

    for (const tile of tiles) {
      assert.equal(tile.points.length, 13);
      assert.ok(Math.abs(L.polygonArea(tile.points) - 2 * Math.sqrt(3)) < EPSILON);
      assert.ok(tile.inradius > 0.25);
    }
  }
});

function containsOnBoundary([x, y], polygon) {
  return polygon.some(([ax, ay], i) => {
    const [bx, by] = polygon[(i + 1) % polygon.length];
    if (x < Math.min(ax, bx) - EPSILON || x > Math.max(ax, bx) + EPSILON ||
        y < Math.min(ay, by) - EPSILON || y > Math.max(ay, by) + EPSILON) return false;
    return Math.abs((bx - ax) * (y - ay) - (by - ay) * (x - ax)) < EPSILON;
  });
}

test('Hat clues agree with geometric contacts at both corners and split edges', () => {
  const { tiles, neighbors } = hat.build(120);
  let splitEdges = 0;
  for (const [i, { points }] of tiles.entries()) {
    assert.equal(new Set(neighbors[i]).size, neighbors[i].length);
    assert.ok(!neighbors[i].includes(i));
    for (let j = i + 1; j < tiles.length; j += 1) {
      const other = tiles[j].points;
      const touches = points.some((point) => containsOnBoundary(point, other)) ||
        other.some((point) => containsOnBoundary(point, points));
      assert.equal(neighbors[i].includes(j), touches, `Contact between tiles ${i} and ${j}`);
      assert.equal(neighbors[j].includes(i), touches, `Contact between tiles ${j} and ${i}`);
      if (touches && points.some(([x, y]) => containsOnBoundary([x, y], other) &&
          !other.some(([u, v]) => Math.hypot(x - u, y - v) < EPSILON))) {
        splitEdges += 1;
      }
    }
  }
  assert.ok(splitEdges > 0);
});
