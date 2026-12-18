/** Plain triangular scaffolding for an inward limit, inspired by Escher.
 * https://eschermath.org/wiki/Dilation_Exploration.html
 */
(function (global) {
  "use strict";

  const L = global.Lattices;
  const midpoint = ([x, y], [u, v]) => [(x + u) / 2, (y + v) / 2];

  function split([a, b, c]) {
    const ab = midpoint(a, b);
    const bc = midpoint(b, c);
    const ca = midpoint(c, a);
    return [[a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]];
  }

  function build() {
    // Joining consecutive midpoints rotates the square 45 degrees and halves
    // its area. Two iterations leave a square exactly half the original size.
    let square = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    const candidates = [];
    for (let ring = 0; ring < 2; ring += 1) {
      const inner = square.map((point, i) => midpoint(point, square[(i + 1) % 4]));
      square.forEach((corner, i) => {
        for (const points of split([inner[(i + 3) % 4], corner, inner[i]])) {
          candidates.push({ shape: ring, points,
            cx: (points[0][0] + points[1][0] + points[2][0]) / 3,
            cy: (points[0][1] + points[1][1] + points[2][1]) / 3 });
        }
      });
      square = inner;
    }
    return L.assemble(candidates, candidates.length, (tile) => tile.shape, { edgeContacts: true });
  }

  L.register({ id: "inward-triangles", name: "Smaller and Smaller (triangles)",
    group: "Other non-periodic", inward: true, fixedTiles: 32, avgNeighbors: 6, build });
})(typeof window !== "undefined" ? window : globalThis);
