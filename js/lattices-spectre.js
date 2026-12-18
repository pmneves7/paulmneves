/**
 * Spectre substitution from Smith, Myers, Kaplan and Goodman-Strauss,
 * A chiral aperiodic monotile (https://cs.uwaterloo.ca/~csk/spectre/).
 * Placement rules and curved edges adapted from Craig S. Kaplan's Spectre
 * visualizer (https://cs.uwaterloo.ca/~csk/spectre/spectreviz.tar.gz).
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
  const h = Math.sqrt(3) / 2;
  const OUTLINE = [
    [0, 0], [1, 0], [1.5, -h], [1.5 + h, 0.5 - h], [1.5 + h, 1.5 - h],
    [2.5 + h, 1.5 - h], [3 + h, 1.5], [3, 2], [3 - h, 1.5], [2.5 - h, 1.5 + h],
    [1.5 - h, 1.5 + h], [0.5 - h, 1.5 + h], [-h, 1.5], [0, 1]
  ];
  const AREA = L.polygonArea(OUTLINE);
  const IDENTITY = [1, 0, 0, 0, 1, 0];

  function apply([a, b, tx, c, d, ty], [x, y]) {
    return [a * x + b * y + tx, c * x + d * y + ty];
  }

  function compose([a, b, tx, c, d, ty], [e, f, ux, g, h, uy]) {
    return [a * e + b * g, a * f + b * h, a * ux + b * uy + tx,
      c * e + d * g, c * f + d * h, c * ux + d * uy + ty];
  }

  function centerOf(points) {
    let x = 0;
    let y = 0;
    for (const [px, py] of points) {
      x += px;
      y += py;
    }
    return [x / points.length, y / points.length];
  }

  const TILE = { center: centerOf(OUTLINE), count: 1, reach: 0 };
  const MYSTIC_PARTNER = [h, -0.5, OUTLINE[8][0], 0.5, h, OUTLINE[8][1]];

  function cluster(children) {
    let count = 0;
    let x = 0;
    let y = 0;
    for (const { tile, transform } of children) {
      const [cx, cy] = apply(transform, tile.center);
      x += cx * tile.count;
      y += cy * tile.count;
      count += tile.count;
    }
    const center = [x / count, y / count];
    const reach = Math.max(...children.map(({ tile, transform }) => {
      const [cx, cy] = apply(transform, tile.center);
      return Math.hypot(cx - center[0], cy - center[1]) + tile.reach;
    }));
    return { children, center, count, reach };
  }

  // Appendix A aligns four key points. Each row gives the turn relative to
  // the previous placement and the two keys that meet.
  const PLACEMENTS = [[1, 3, 1], [0, 2, 0], [1, 3, 1], [1, 3, 1],
    [0, 2, 0], [1, 3, 1], [-2, 3, 3]];
  const levels = [{
    keys: [3, 5, 7, 11].map((i) => OUTLINE[i]),
    spectre: TILE,
    mystic: cluster([{ tile: TILE, transform: IDENTITY }, { tile: TILE, transform: MYSTIC_PARTNER }])
  }];

  function grow(previous) {
    const { keys } = previous;
    const transforms = [IDENTITY];
    let turn = 0;
    for (const [step, from, to] of PLACEMENTS) {
      turn += step;
      const cos = Math.cos(turn * Math.PI / 3);
      const sin = Math.sin(turn * Math.PI / 3);
      const [x, y] = apply(transforms[transforms.length - 1], keys[from]);
      const [u, v] = keys[to];
      transforms.push([cos, -sin, x - cos * u + sin * v, sin, cos, y - sin * u - cos * v]);
    }

    // Each substitution changes the handedness of the entire cluster.
    const reflected = transforms.map(([a, b, x, c, d, y]) => [-a, -b, -x, c, d, y]);
    const children = reflected.map((transform, i) => ({
      tile: i === 7 ? previous.mystic : previous.spectre,
      transform
    }));
    return {
      keys: [apply(reflected[6], keys[2]), apply(reflected[5], keys[1]),
        apply(reflected[3], keys[2]), apply(reflected[0], keys[1])],
      spectre: cluster(children),
      // A Mystic supertile drops the third child from the same arrangement.
      mystic: cluster(children.filter((_, i) => i !== 2))
    };
  }

  function curvedOutline(points) {
    const format = (x, y) => x.toFixed(4) + "," + y.toFixed(4);
    let path = "M" + format(...points[0]);
    for (let i = 0; i < points.length; i += 1) {
      const [x, y] = points[i];
      const [u, v] = points[(i + 1) % points.length];
      const dx = u - x;
      const dy = v - y;
      // Alternating bulges make opposite traversals of a shared edge use
      // the same Bézier curve, with their control points in reverse order.
      const bend = i % 2 === 0 ? -0.32 : 0.32;
      const offsetX = -dy * bend;
      const offsetY = dx * bend;
      path += " C" + format(x + dx / 3 + offsetX, y + dy / 3 + offsetY) +
        " " + format(u - dx / 3 + offsetX, v - dy / 3 + offsetY) + " " + format(u, v);
    }
    return path + " Z";
  }

  function buildSpectre(tileCount) {
    const wanted = Math.max(1, Math.floor(tileCount));
    // Only a fraction of a supertile lies in its central disc. Grow beyond
    // the requested area so the board edge comes from the circular cut.
    let depth = 0;
    while (levels[depth].spectre.count < 24 * (wanted + 10)) {
      depth += 1;
      if (!levels[depth]) levels.push(grow(levels[depth - 1]));
    }
    const seed = levels[depth].spectre;
    const [cx, cy] = seed.center;
    // All board sizes use the same handedness, including at odd depths.
    const handedness = depth % 2 === 0 ? 1 : -1;
    const radius = Math.sqrt(1.5 * wanted * AREA / Math.PI) + 4;
    const candidates = [];

    function collect(tile, transform) {
      const [cx, cy] = apply(transform, tile.center);
      if (Math.hypot(cx, cy) > radius + tile.reach) return;
      if (tile === TILE) {
        candidates.push({ cx, cy, points: OUTLINE.map((point) => apply(transform, point)) });
        return;
      }
      for (const child of tile.children) collect(child.tile, compose(transform, child.transform));
    }

    collect(seed, [handedness, 0, -handedness * cx, 0, 1, -cy]);
    // The 14 corners give the same adjacency as the curved outline.
    const board = L.assemble(candidates, wanted, () => 0);
    for (const tile of board.tiles) tile.path = curvedOutline(tile.points);
    return board;
  }

  L.register({
    id: "spectre",
    name: "Spectre (chiral monotile)",
    group: "Quasicrystals",
    order: 6,
    vertexConfig: "aperiodic",
    shapeNames: ["Spectre"],
    avgNeighbors: 6.45,
    build: buildSpectre
  });
})(typeof window !== "undefined" ? window : globalThis);
