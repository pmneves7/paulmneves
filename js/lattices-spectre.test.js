const assert = require('node:assert/strict');
const { test } = require('node:test');

require('./lattices.js');
require('./lattices-spectre.js');

const spectre = globalThis.Lattices.get('spectre');
const AREA = 3 + 3 * Math.sqrt(3);

test('Spectre builds connected boards of the same handedness across substitution depths', () => {
  assert.equal(spectre.group, 'Quasicrystals');
  for (const wanted of [20, 120, 174, 350, 800, 1000, 1434, 5000]) {
    const { tiles, neighbors } = spectre.build(wanted);
    assert.ok(Math.abs(tiles.length - wanted) <= wanted * 0.08, `Requested ${wanted}, got ${tiles.length}`);
    const connected = new Set([0]);
    for (const id of connected) {
      for (const other of neighbors[id]) connected.add(other);
    }
    assert.equal(connected.size, tiles.length);

    for (const { points, path } of tiles) {
      assert.equal(points.length, 14);
      const signedArea = points.reduce((sum, [x, y], i) => {
        const [u, v] = points[(i + 1) % points.length];
        return sum + (x * v - y * u) / 2;
      }, 0);
      assert.ok(Math.abs(signedArea - AREA) < 1e-6);
      assert.equal((path.match(/C/g) || []).length, 14);
    }
  }
});

test('Spectre curves fit along shared edges and the cropped board has a filled interior', () => {
  const { tiles, neighbors } = spectre.build(800);
  const edges = new Map();
  let shared = 0;
  for (const tile of tiles) {
    const points = Array.from(tile.path.matchAll(/(-?\d+\.\d+),(-?\d+\.\d+)/g),
      ([, x, y]) => [Number(x), Number(y)].join(','));
    for (let i = 0; i < 14; i += 1) {
      const curve = points.slice(3 * i, 3 * i + 4);
      const key = [curve[0], curve[3]].sort().join('|');
      const other = edges.get(key);
      if (other) {
        assert.deepEqual(curve, other.curve.slice().reverse());
        assert.ok(neighbors[tile.id].includes(other.id));
        assert.ok(neighbors[other.id].includes(tile.id));
        shared += 1;
        edges.delete(key);
      } else {
        edges.set(key, { id: tile.id, curve });
      }
    }
  }
  assert.ok(shared > 6 * tiles.length);

  const innerRadius = 0.8 * Math.sqrt(tiles.length * AREA / Math.PI);
  for (const { curve } of edges.values()) {
    const [ax, ay] = curve[0].split(',').map(Number);
    const [bx, by] = curve[3].split(',').map(Number);
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy)));
    assert.ok(Math.hypot(ax + t * dx, ay + t * dy) > innerRadius);
  }
});
