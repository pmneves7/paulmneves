/**
 * Hat metatile substitution from Smith, Myers, Kaplan and Goodman-Strauss,
 * An aperiodic monotile (https://cs.uwaterloo.ca/~csk/hat/).
 * Geometry and placement rules adapted from https://github.com/isohedral/hatviz.
 *
 * BSD 3-Clause License
 *
 * Copyright (c) 2023, Craig S. Kaplan
 *
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions are met:
 *
 * 1. Redistributions of source code must retain the above copyright notice, this
 *    list of conditions and the following disclaimer.
 * 2. Redistributions in binary form must reproduce the above copyright notice,
 *    this list of conditions and the following disclaimer in the documentation
 *    and/or other materials provided with the distribution.
 * 3. Neither the name of the copyright holder nor the names of its
 *    contributors may be used to endorse or promote products derived from
 *    this software without specific prior written permission.
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
 * AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
 * IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
 * DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
 * FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
 * DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
 * SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
 * CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
 * OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
 * OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 */
(function (global) {
  "use strict";

  const L = global.Lattices;
  const HALF_SQRT3 = Math.sqrt(3) / 2;
  const SIXTH_TURN = Math.PI / 3;
  const IDENTITY = [1, 0, 0, 0, 1, 0];

  // Affine maps are stored as two rows, [a, b, tx, c, d, ty].
  function apply([a, b, tx, c, d, ty], [x, y]) {
    return [a * x + b * y + tx, c * x + d * y + ty];
  }

  function compose([a, b, tx, c, d, ty], [e, f, ux, g, h, uy]) {
    return [a * e + b * g, a * f + b * h, a * ux + b * uy + tx,
      c * e + d * g, c * f + d * h, c * ux + d * uy + ty];
  }

  const add = ([x, y], [u, v]) => [x + u, y + v];
  const subtract = ([x, y], [u, v]) => [x - u, y - v];
  const cross = ([x, y], [u, v]) => x * v - y * u;

  function rotate([x, y], angle) {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    return [cos * x - sin * y, sin * x + cos * y];
  }

  function centerOf(points) {
    return points.reduce(add, [0, 0]).map((sum) => sum / points.length);
  }

  // Rotation, uniform scale and translation taking source edge a→b to p→q.
  function matchEdge(a, b, p, q) {
    const [x, y] = subtract(b, a);
    const [u, v] = subtract(q, p);
    const lengthSquared = x * x + y * y;
    const cosScale = (x * u + y * v) / lengthSquared;
    const sinScale = (x * v - y * u) / lengthSquared;
    const [ax, ay] = a;
    return [cosScale, -sinScale, p[0] - cosScale * ax + sinScale * ay,
      sinScale, cosScale, p[1] - sinScale * ax - cosScale * ay];
  }

  const HAT = {
    outline: [[0, 0], [-1, -1], [0, -2], [2, -2], [2, -1], [4, -2], [5, -1],
      [4, 0], [3, 0], [2, 2], [0, 3], [0, 2], [-1, 2]]
      .map(([x, y]) => [x + y / 2, y * HALF_SQRT3]),
    children: []
  };
  const HAT_CENTER = centerOf(HAT.outline);

  function seedMetatiles() {
    const h = HALF_SQRT3;
    const H = [[0, 0], [4, 0], [4.5, h], [2.5, 5 * h], [1.5, 5 * h], [-0.5, h]];
    const pair = [
      { tile: HAT, transform: [0.5, 0, 1.5, 0, 0.5, h] },
      { tile: HAT, transform: [0.25, h / 2, 0, -h / 2, 0.25, 2 * h] }
    ];
    return {
      H: {
        outline: H,
        children: [
          { tile: HAT, transform: matchEdge(HAT.outline[5], HAT.outline[7], H[5], H[0]) },
          { tile: HAT, transform: matchEdge(HAT.outline[9], HAT.outline[11], H[1], H[2]) },
          { tile: HAT, transform: matchEdge(HAT.outline[5], HAT.outline[7], H[3], H[4]) },
          { tile: HAT, transform: [-0.25, h / 2, 2.5, h / 2, 0.25, h] }
        ]
      },
      T: {
        outline: [[0, 0], [3, 0], [1.5, 3 * h]],
        children: [{ tile: HAT, transform: [0.5, 0, 0.5, 0, 0.5, h] }]
      },
      P: { outline: [[0, 0], [4, 0], [3, 2 * h], [-1, 2 * h]], children: pair },
      F: { outline: [[0, 0], [3, 0], [3.5, h], [3, 2 * h], [-1, 2 * h]], children: pair }
    };
  }

  // Lay out the metatiles of Figure 2.6, starting with H at index 0.
  // Match a new tile edge to an existing edge in reverse. Two placements
  // specify their other endpoint on a different tile.
  const PLACEMENTS = [
    [0, 0, "P", 2], [1, 0, "H", 2], [2, 0, "P", 2], [3, 0, "H", 2],
    [4, 4, "P", 2], [0, 4, "F", 3], [2, 4, "F", 3], [4, 1, "F", 0, 3, 2],
    [8, 3, "H", 0], [9, 2, "P", 0], [10, 2, "H", 0], [11, 4, "P", 2],
    [12, 0, "H", 2], [13, 0, "F", 3], [14, 2, "F", 1], [15, 3, "H", 4],
    [8, 2, "F", 1], [17, 3, "H", 0], [18, 2, "P", 0], [19, 2, "H", 2],
    [20, 4, "F", 3], [20, 0, "P", 2], [22, 0, "H", 2], [23, 4, "F", 3],
    [23, 0, "F", 3], [16, 0, "P", 2], [9, 4, "T", 2, 0, 2], [4, 0, "F", 3]
  ];

  function growMetatiles(tiles) {
    const patch = [{ tile: tiles.H, transform: IDENTITY }];
    const corner = (index, vertex) => {
      const { tile, transform } = patch[index];
      return apply(transform, tile.outline[vertex % tile.outline.length]);
    };
    for (const [index, vertex, type, edge, other = index, end = vertex + 1] of PLACEMENTS) {
      const tile = tiles[type];
      const outline = tile.outline;
      const transform = matchEdge(outline[edge], outline[(edge + 1) % outline.length],
        corner(other, end), corner(index, vertex));
      patch.push({ tile, transform });
    }

    // The new outlines are construction guides. The hats themselves keep
    // their size and use the recursively placed children for their geometry.
    const h1 = corner(8, 2);
    const f0 = corner(21, 2);
    const h5 = corner(6, 2);
    const p0 = corner(7, 2);
    const f3 = corner(25, 2);
    const diagonal = rotate(subtract(f0, h1), -2 * SIXTH_TURN);
    const base = subtract(p0, h5);
    const t = cross(subtract(h5, h1), base) / cross(diagonal, base);
    const h0 = add(h1, diagonal.map((value) => value * t));
    const side = rotate(subtract(h5, h0), -SIXTH_TURN);
    const h2 = add(h1, side);
    const h3 = corner(14, 2);
    const h4 = subtract(h3, rotate(side, -SIXTH_TURN));
    const t0 = add(h1, subtract(h4, h5));
    const t1 = add(t0, rotate(subtract(h2, t0), -SIXTH_TURN));
    const across = subtract(h1, h0);

    function metatile(outline, indices) {
      const [cx, cy] = centerOf(outline);
      const shift = [1, 0, -cx, 0, 1, -cy];
      return {
        outline: outline.map((point) => apply(shift, point)),
        children: indices.map((index) => {
          const { tile, transform } = patch[index];
          return { tile, transform: compose(shift, transform) };
        })
      };
    }

    return {
      H: metatile([h0, h1, h2, h3, h4, h5], [0, 9, 16, 27, 26, 6, 1, 8, 10, 15]),
      T: metatile([t0, t1, h2], [11]),
      P: metatile([p0, add(p0, across), h1, h0], [7, 2, 3, 4, 28]),
      F: metatile([f0, corner(24, 2), corner(25, 0), f3, subtract(f3, across)], [21, 20, 22, 23, 24, 25])
    };
  }

  const levels = [seedMetatiles()];
  const HAT_AREA = L.polygonArea(HAT.outline) / 4;

  function outlineRadius(outline) {
    return Math.min(...outline.map((point, i) => {
      const edge = subtract(outline[(i + 1) % outline.length], point);
      return Math.abs(cross(point, edge)) / Math.hypot(...edge);
    }));
  }

  function buildHat(tileCount) {
    const wanted = Math.max(1, Math.floor(tileCount));
    // Leave room for the ragged supertile boundary and the board's edge trim.
    const radius = Math.sqrt(1.5 * wanted * HAT_AREA / Math.PI) + 3;
    let level = 0;
    do {
      level += 1;
      if (!levels[level]) levels.push(growMetatiles(levels[level - 1]));
    } while (outlineRadius(levels[level].H.outline) < radius + 3);

    const candidates = [];
    function collect(tile, transform) {
      if (tile === HAT) {
        const [cx, cy] = apply(transform, HAT_CENTER);
        if (Math.hypot(cx, cy) > radius) return;
        const [a, b, , c, d] = transform;
        const shape = a * d - b * c < 0 ? 1 : 0;
        candidates.push({ shape, cx, cy, points: HAT.outline.map((point) => apply(transform, point)) });
        return;
      }
      for (const child of tile.children) collect(child.tile, compose(transform, child.transform));
    }
    collect(levels[level].H, IDENTITY);
    return L.assemble(candidates, wanted, (tile) => tile.shape, { edgeContacts: true });
  }

  L.register({
    id: "hat",
    name: "Hat (aperiodic monotile)",
    group: "Quasicrystals",
    order: 5,
    vertexConfig: "aperiodic",
    shapeNames: ["Hat", "Reflected hat"],
    avgNeighbors: 6.51,
    build: buildHat
  });
})(typeof window !== "undefined" ? window : globalThis);
