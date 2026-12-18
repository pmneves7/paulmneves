/** Intrinsic drag and orthogonal projection of geodesic boards. */
(function (global) {
  "use strict";

  const add = (a, b) => a.map((value, i) => value + b[i]);
  const dot = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0);
  const scale = (a, k) => a.map((value) => value * k);
  const unit = (a) => scale(a, 1 / Math.hypot(...a));
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const mix = (a, b, t) => add(scale(a, 1 - t), scale(b, t));
  const disk = ([x, y, t]) => [x / (1 + t), y / (1 + t)];
  const xy = ([x, y]) => x.toFixed(7) + "," + y.toFixed(7);

  function within(point, radius) {
    const length = Math.hypot(...point);
    return length > radius ? scale(point, radius / length) : point;
  }

  const cmul = ([a, b], [c, d]) => [a * c - b * d, a * d + b * c];
  const conj = ([a, b]) => [a, -b];
  const shift = (point) => [[1, 0], point];

  // (a*z + b) / (conj(b)*z + conj(a)). A common real factor cancels.
  function mobiusProduct([a, b], [c, d]) {
    return [add(cmul(a, c), cmul(b, conj(d))), add(cmul(a, d), cmul(b, conj(c)))];
  }

  function mobius([a, b], z) {
    const divisor = add(cmul(conj(b), z), conj(a));
    return scale(cmul(add(cmul(a, z), b), conj(divisor)), 1 / dot(divisor, divisor));
  }

  function diskEdge([x, y], [u, v]) {
    const cross = x * v - y * u;
    if (Math.abs(cross) < 1e-10) return " L" + xy([u, v]);
    const p = (1 + x * x + y * y) / 2;
    const q = (1 + u * u + v * v) / 2;
    const cx = (p * v - y * q) / cross;
    const cy = (x * q - p * u) / cross;
    const r = Math.sqrt(cx * cx + cy * cy - 1).toFixed(7);
    const sweep = (x - cx) * (v - cy) - (y - cy) * (u - cx) > 0 ? 1 : 0;
    return " A" + r + "," + r + " 0 0 " + sweep + " " + xy([u, v]);
  }

  function distanceToSegment(point, a, b) {
    const delta = [b[0] - a[0], b[1] - a[1]];
    const length = dot(delta, delta);
    const from = [point[0] - a[0], point[1] - a[1]];
    const t = length ? Math.max(0, Math.min(1, dot(from, delta) / length)) : 0;
    return Math.hypot(from[0] - t * delta[0], from[1] - t * delta[1]);
  }

  function mark(path, points, label, visible = true) {
    let inradius = Infinity;
    for (let i = 0; i < points.length; i += 1) {
      inradius = Math.min(inradius, distanceToSegment(label, points[i], points[(i + 1) % points.length]));
    }
    return { path, labelX: label[0], labelY: label[1], inradius, markVisible: visible };
  }

  function hyperbolic(tiles) {
    let transform = shift([0, 0]);
    const limit = Math.min(0.9999, Math.max(0.7, ...tiles.map(({ center }) => Math.hypot(...disk(center)))));
    return {
      reset() { transform = shift([0, 0]); },
      drag(from, to) {
        const a = within(from, 0.93);
        const b = within(to, 0.93);
        const moved = mobiusProduct(mobiusProduct(shift(b), shift(scale(a, -1))), transform);
        const norm = Math.hypot(...moved[0]);
        transform = [scale(moved[0], 1 / norm), within(scale(moved[1], 1 / norm), limit)];
      },
      project(tile) {
        const points = tile.surfacePoints.map((p) => mobius(transform, disk(p)));
        let path = "M" + xy(points[0]);
        for (let i = 0; i < points.length; i += 1) path += diskEdge(points[i], points[(i + 1) % points.length]);
        return mark(path + " Z", points, mobius(transform, disk(tile.center)));
      }
    };
  }

  function spherePoint(point) {
    const [x, y] = within(point, 1);
    return [x, y, Math.sqrt(Math.max(0, 1 - x * x - y * y))];
  }

  function quatProduct([a, w], [b, t]) {
    return [add(add(scale(a, t), scale(b, w)), cross(a, b)), w * t - dot(a, b)];
  }

  function rotate([axis, w], point) {
    const v = scale(cross(axis, point), 2);
    return add(point, add(scale(v, w), cross(axis, v)));
  }

  function clipHemisphere(points) {
    const clipped = [];
    for (let i = 0; i < points.length; i += 1) {
      const p = points[i];
      const q = points[(i + 1) % points.length];
      if (p[2] >= 0) clipped.push(p);
      if ((p[2] < 0) !== (q[2] < 0)) {
        const edge = mix(p, q, p[2] / (p[2] - q[2]));
        edge[2] = 0;
        clipped.push(unit(edge));
      }
    }
    return clipped;
  }

  function spherical() {
    let orientation = [[0, 0, 0], 1];
    return {
      reset() { orientation = [[0, 0, 0], 1]; },
      drag(from, to) {
        const p = spherePoint(from);
        const q = spherePoint(to);
        const axis = cross(p, q);
        const w = 1 + dot(p, q);
        const length = Math.hypot(...axis, w);
        if (length < 1e-8) return;
        orientation = quatProduct([scale(axis, 1 / length), w / length], orientation);
      },
      project(tile) {
        const points = clipHemisphere(tile.surfacePoints.map((p) => rotate(orientation, p)));
        if (points.length < 3) return { path: "", markVisible: false };
        let path = "M" + xy(points[0]);
        const sampled = [points[0]];
        for (let i = 0; i < points.length; i += 1) {
          const p = points[i];
          const q = points[(i + 1) % points.length];
          if (p[2] === 0 && q[2] === 0) {
            const sweep = p[0] * q[1] - p[1] * q[0] > 0 ? 1 : 0;
            path += " A1,1 0 0 " + sweep + " " + xy(q);
            sampled.push(q);
            continue;
          }
          for (let step = 1; step <= 10; step += 1) {
            const point = unit(mix(p, q, step / 10));
            path += " L" + xy(point);
            sampled.push(point);
          }
        }
        const label = rotate(orientation, tile.center);
        return mark(path + " Z", sampled, label, label[2] > 0.055);
      }
    };
  }

  global.MinesweeperCamera = { hyperbolic, spherical };
})(typeof window !== "undefined" ? window : globalThis);
