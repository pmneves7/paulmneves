/** Geodesic face meshes. The solver uses the mesh's corner incidences. */
(function (global) {
  "use strict";

  const L = global.Lattices;
  const bounds = { minX: -1, minY: -1, maxX: 1, maxY: 1, width: 2, height: 2 };
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const lorentz = (a, b) => a[0] * b[0] + a[1] * b[1] - a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const add = (a, b) => a.map((value, i) => value + b[i]);
  const scale = (p, factor) => p.map((value) => value * factor);
  const unit = (p) => scale(p, 1 / Math.hypot(...p));
  const lift = (p) => scale(p, 1 / Math.sqrt(-lorentz(p, p)));
  const disk = ([x, y, t]) => [x / (1 + t), y / (1 + t)];

  function ordered(points, normal) {
    const axis = Math.abs(normal[2]) < 0.8 ? [0, 0, 1] : [1, 0, 0];
    const u = unit(cross(axis, normal));
    const v = cross(normal, u);
    const angle = (p) => Math.atan2(dot(p, v), dot(p, u));
    return points.sort((a, b) => angle(a) - angle(b));
  }

  function dodecahedron() {
    const phi = (1 + Math.sqrt(5)) / 2;
    const sites = [];
    for (const a of [-1, 1]) {
      for (const b of [-phi, phi]) sites.push(unit([0, a, b]), unit([b, 0, a]), unit([a, b, 0]));
    }
    const corners = sites.map(() => []);
    const touches = (i, j) => Math.abs(dot(sites[i], sites[j]) - 1 / Math.sqrt(5)) < 1e-8;
    for (let i = 0; i < sites.length; i += 1) {
      for (let j = i + 1; j < sites.length; j += 1) {
        if (!touches(i, j)) continue;
        for (let k = j + 1; k < sites.length; k += 1) {
          if (!touches(i, k) || !touches(j, k)) continue;
          const corner = unit(add(add(sites[i], sites[j]), sites[k]));
          for (const id of [i, j, k]) corners[id].push(corner);
        }
      }
    }
    return corners.map((points, i) => ordered(points, sites[i]));
  }

  function hyperbolicPolygons(p, q, count) {
    // Reflect a regular polygon across each wall in the hyperboloid model.
    // The right triangle from its centre to a corner and an edge midpoint
    // has angles pi/p, pi/q and pi/2.
    const t = 1 / (Math.tan(Math.PI / p) * Math.tan(Math.PI / q));
    const r = Math.sqrt(t * t - 1);
    const seed = Array.from({ length: p }, (_, i) => {
      const angle = i * 2 * Math.PI / p - Math.PI / 2;
      return [r * Math.cos(angle), r * Math.sin(angle), t];
    });
    const queue = [{ points: seed, center: [0, 0, 1] }];
    const seen = L.makeVertexIndex(1e-8);
    seen.id(0, 0);
    for (let i = 0; queue.length < count; i += 1) {
      const { points, center } = queue[i];
      for (let j = 0; j < p; j += 1) {
        const normal = cross(points[j], points[(j + 1) % p]);
        normal[2] *= -1;
        const norm = lorentz(normal, normal);
        const reflect = (point) => {
          const distance = 2 * lorentz(point, normal) / norm;
          return point.map((value, k) => value - distance * normal[k]);
        };
        const next = reflect(center);
        const before = seen.points.length;
        if (seen.id(...disk(next)) === before) queue.push({ points: points.map(reflect), center: next });
      }
    }
    return queue.map(({ points }) => points);
  }

  function vertexIndex(hyperbolic) {
    if (!hyperbolic) return (p) => p.map((value) => Math.round(value * 1e7)).join(",");
    const index = L.makeVertexIndex(1e-8);
    return (p) => index.id(...disk(p));
  }

  function medial(faces, hyperbolic) {
    const normalize = hyperbolic ? lift : unit;
    const index = vertexIndex(hyperbolic);
    const atCorner = new Map();
    const polygons = faces.map((face) => {
      const midpoints = face.map((p, i) => normalize(add(p, face[(i + 1) % face.length])));
      face.forEach((p, i) => {
        const key = index(p);
        if (!atCorner.has(key)) atCorner.set(key, { corner: p, points: new Map(), faces: 0 });
        const entry = atCorner.get(key);
        entry.faces += 1;
        for (const mid of [midpoints[i], midpoints[(i + face.length - 1) % face.length]]) {
          entry.points.set(index(mid), mid);
        }
      });
      return midpoints;
    });
    // Only close a triangle when all three incident parent polygons exist.
    for (const { corner, points, faces } of atCorner.values()) {
      if (faces !== 3 || points.size !== 3) continue;
      const triangle = [...points.values()];
      if (hyperbolic) {
        const [x, y] = disk(corner);
        triangle.sort((a, b) => {
          const [ax, ay] = disk(a);
          const [bx, by] = disk(b);
          return Math.atan2(ay - y, ax - x) - Math.atan2(by - y, bx - x);
        });
      } else {
        ordered(triangle, corner);
      }
      polygons.push(triangle);
    }
    return polygons;
  }

  function board(faces, geometry, wanted) {
    const hyperbolic = geometry === "hyperbolic";
    const normalize = hyperbolic ? lift : unit;
    let tiles = faces.map((surfacePoints) => ({
      surfacePoints,
      center: normalize(surfacePoints.reduce(add, [0, 0, 0])),
      shape: surfacePoints.length === 3 ? 1 : 0
    }));
    if (hyperbolic) {
      // Crop on distance of the centre. Round tied radii before sorting so
      // the finite cut doesn't depend on reflection roundoff.
      tiles.sort((a, b) => Math.round(a.center[2] * 1e7) - Math.round(b.center[2] * 1e7));
      tiles = tiles.slice(0, wanted);
    }
    const vertices = new Map();
    const index = vertexIndex(hyperbolic);
    const adjacency = tiles.map(() => new Set());
    tiles.forEach((tile, id) => {
      tile.id = id;
      for (const point of tile.surfacePoints) {
        const key = index(point);
        if (!vertices.has(key)) vertices.set(key, []);
        const owners = vertices.get(key);
        for (const other of owners) {
          adjacency[id].add(other);
          adjacency[other].add(id);
        }
        owners.push(id);
      }
    });
    return { tiles, bounds, geometry, neighbors: adjacency.map((set) => [...set]) };
  }

  const dodeca = dodecahedron();
  const sphereKagome = medial(dodeca, false);

  L.register({
    id: "hyperbolic-pentagons", name: "Hyperbolic pentagons {5,4}", group: "Hyperbolic",
    order: 0, avgNeighbors: 5.65,
    build(count) { return board(hyperbolicPolygons(5, 4, 2 * count), "hyperbolic", count); }
  });
  L.register({
    id: "hyperbolic-kagome", name: "Hyperbolic kagome (triangles and heptagons)", group: "Hyperbolic",
    order: 1, avgNeighbors: 6.4,
    build(count) { return board(medial(hyperbolicPolygons(7, 3, 2 * count), true), "hyperbolic", count); }
  });
  L.register({
    id: "spherical-pentagons", name: "Spherical pentagons (dodecahedron)", group: "Spherical",
    order: 0, fixedTiles: 12, avgNeighbors: 5,
    build() { return board(dodeca, "spherical"); }
  });
  L.register({
    id: "spherical-kagome", name: "Spherical kagome (triangles and pentagons)", group: "Spherical",
    order: 1, fixedTiles: 32, avgNeighbors: 7.5,
    build() { return board(sphereKagome, "spherical"); }
  });
})(typeof window !== "undefined" ? window : globalThis);
