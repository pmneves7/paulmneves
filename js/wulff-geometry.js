(function (global) {
  "use strict";

  const { add, cross, directLatticeVectors, dot, norm, normalize, reciprocalBasis, scale, subtract } = global.LaueMath;
  const axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

  function parseMiller(value) {
    let text = value.trim().replace(/−/g, "-").replace(/^(?:\((.*)\)|\{(.*)\})$/, (_, plane, family) => plane ?? family).trim();
    const compact = /^(?:[+-]?\d\u0305?){3}$/.test(text);
    text = (compact ? text.match(/[+-]?\d\u0305?/g).join(" ") : text).replace(/(\d+)\u0305/g, "-$1");
    if (!/^[+-]?\d+(?:\s*,\s*|\s+)[+-]?\d+(?:\s*,\s*|\s+)[+-]?\d+$/.test(text)) return null;
    const hkl = text.split(/\s*,\s*|\s+/).map(Number);
    return hkl.every(Number.isSafeInteger) && hkl.some(Boolean) ? hkl : null;
  }

  function directionKey(indices) {
    let divisor = 0;
    for (const index of indices) {
      let n = Math.abs(index);
      while (n) [divisor, n] = [n, divisor % n];
    }
    return indices.map(index => index / divisor).join(",");
  }

  function reciprocalRotation([a, b, c]) {
    // Direct-space rotation R acts on reciprocal indices by R⁻ᵀ.
    const cofactors = [cross(b, c), cross(c, a), cross(a, b)];
    const determinant = dot(a, cofactors[0]);
    return cofactors.map(row => scale(row, 1 / determinant));
  }

  function cellSymmetry(cell) {
    const { va, vb, vc } = directLatticeVectors(cell);
    const basis = [va, vb, vc];
    const rotations = new Map();
    for (const { rotation } of global.LaueIntensity.symmetryOperations(cell)) {
      rotations.set(rotation.flat().join(","), rotation);
    }
    for (const rotation of rotations.values()) {
      const transformed = axes.map((_, j) => basis.reduce(
        (sum, vector, i) => add(sum, scale(vector, rotation[i][j])), [0, 0, 0]));
      for (let i = 0; i < 3; i += 1) {
        for (let j = 0; j <= i; j += 1) {
          const tolerance = 0.002 * norm(basis[i]) * norm(basis[j]);
          if (Math.abs(dot(transformed[i], transformed[j]) - dot(basis[i], basis[j])) > tolerance) {
            throw new Error("The lattice parameters do not match the space-group setting.");
          }
        }
      }
    }
    return [...rotations.values()];
  }

  function centroid(vertices) {
    return scale(vertices.reduce(add, [0, 0, 0]), 1 / vertices.length);
  }

  function orderOnPlane(vertices, normal) {
    const center = centroid(vertices);
    const tangent = normalize(cross(Math.abs(normal[0]) < 0.8 ? axes[0] : axes[1], normal));
    const bitangent = cross(normal, tangent);
    const angle = vertex => Math.atan2(dot(subtract(vertex, center), bitangent), dot(subtract(vertex, center), tangent));
    return vertices.sort((a, b) => angle(a) - angle(b));
  }

  function boundingCube(halfWidth) {
    return axes.flatMap((axis, i) => [-1, 1].map(sign => {
      const normal = scale(axis, sign);
      const vertices = [-1, 1].flatMap(u => [-1, 1].map(v => {
        const vertex = scale(normal, halfWidth);
        vertex[(i + 1) % 3] = u * halfWidth;
        vertex[(i + 2) % 3] = v * halfWidth;
        return vertex;
      }));
      return { vertices: orderOnPlane(vertices, normal) };
    }));
  }

  function pushUnique(vertices, point, tolerance) {
    if (!vertices.some(vertex => norm(subtract(vertex, point)) <= tolerance)) vertices.push(point);
  }

  function clip(faces, plane, tolerance) {
    const { normal, distance } = plane;
    const clipped = [];
    const cap = [];
    let cut = false;
    for (const face of faces) {
      const { vertices } = face;
      const offsets = vertices.map(vertex => {
        const offset = dot(vertex, normal) - distance;
        return Math.abs(offset) <= tolerance ? 0 : offset;
      });
      cut ||= offsets.some(offset => offset > 0);
      const polygon = [];
      for (let j = 0; j < vertices.length; j += 1) {
        const k = (j + 1) % vertices.length;
        const a = offsets[j], b = offsets[k];
        if (a <= 0) polygon.push(vertices[j]);
        if (a === 0) pushUnique(cap, vertices[j], tolerance);
        if ((a < 0 && b > 0) || (a > 0 && b < 0)) {
          const intersection = add(vertices[j], scale(subtract(vertices[k], vertices[j]), a / (a - b)));
          polygon.push(intersection);
          pushUnique(cap, intersection, tolerance);
        }
      }
      if (polygon.length >= 3) clipped.push({ ...face, vertices: polygon });
    }
    if (cut && cap.length >= 3) clipped.push({ ...plane, vertices: orderOnPlane(cap, normal) });
    return clipped;
  }

  function faceArea(vertices) {
    const origin = vertices[0];
    let area = [0, 0, 0];
    for (let j = 1; j + 1 < vertices.length; j += 1) {
      area = add(area, cross(subtract(vertices[j], origin), subtract(vertices[j + 1], origin)));
    }
    return norm(area) / 2;
  }

  function enclosesOrigin(planes) {
    // Any unbounded intersection has a recession direction. With rank 3,
    // an extreme ray of that cone is perpendicular to two plane normals.
    // With rank 2 their cross product already spans the unconstrained axis.
    let foundPair = false;
    for (let i = 0; i < planes.length; i += 1) {
      for (let j = 0; j < i; j += 1) {
        const direction = cross(planes[i].normal, planes[j].normal);
        if (norm(direction) < 1e-12) continue;
        foundPair = true;
        const unit = normalize(direction);
        const slopes = planes.map(({ normal }) => dot(normal, unit));
        if (slopes.every(slope => slope <= 1e-12) || slopes.every(slope => slope >= -1e-12)) return false;
      }
    }
    return foundPair;
  }

  function prepareConstruction(cell, surfaces) {
    const rotations = cellSymmetry(cell).map(reciprocalRotation);
    if (!surfaces.length) return null;
    const { aStar, bStar, cStar } = reciprocalBasis(cell);
    const seen = new Map();
    const planes = [];
    surfaces.forEach((surface, family) => {
      const { hkl, energy } = surface;
      if (hkl.length !== 3 || !hkl.every(Number.isSafeInteger) || !hkl.some(Boolean)) {
        throw new Error(`Enter three Miller indices in surface row ${surface.row}.`);
      }
      if (!(energy > 0) || !Number.isFinite(energy)) throw new Error(`Enter a positive energy in surface row ${surface.row}.`);
      for (const rotation of rotations) {
        const indices = rotation.map(row => dot(row, hkl));
        if (!indices.every(Number.isSafeInteger)) throw new Error(`Miller indices in row ${surface.row} are too large.`);
        const key = directionKey(indices);
        const existing = seen.get(key);
        if (existing === family) continue;
        if (existing !== undefined) {
          throw new Error(`Surface rows ${surfaces[existing].row} and ${surface.row} describe the same family.`);
        }
        seen.set(key, family);
        const [h, k, l] = indices;
        const normal = normalize(add(add(scale(aStar, h), scale(bStar, k)), scale(cStar, l)));
        if (!normal.every(Number.isFinite) || !normal.some(Boolean)) throw new Error("The reciprocal cell is numerically degenerate.");
        planes.push({ family, indices, normal });
      }
    });

    return { planes, build: (energies, included) => build(surfaces, planes, energies, included) };
  }

  function build(surfaces, directions, energies, included) {
    const families = surfaces.map((surface, index) => ({ ...surface, energy: energies[index], area: 0, fraction: 0, count: 0 }));
    const planes = included ? directions.filter(plane => included.has(plane.family)) : directions;
    const energyScale = planes.reduce((min, plane) => Math.min(min, energies[plane.family]), Infinity);
    const constraints = planes.map(plane => ({ ...plane, distance: energies[plane.family] / energyScale }));

    // Clip a temporary mesh. Remaining cube faces signal that the initial
    // bounds were too small or that the supplied directions leave it open.
    constraints.sort((a, b) => a.distance - b.distance);
    let mesh, tolerance;
    for (let halfWidth = 4; halfWidth <= 4 * 8 ** 8; halfWidth *= 8) {
      tolerance = halfWidth * 1e-11;
      mesh = boundingCube(halfWidth);
      for (const plane of constraints) {
        if (plane.distance < halfWidth * Math.sqrt(3)) mesh = clip(mesh, plane, tolerance);
      }
      mesh = mesh.map(face => ({ ...face, area: faceArea(face.vertices) })).filter(face => face.area > 4 * tolerance ** 2);
      if (mesh.every(face => face.family !== undefined)) break;
      if (halfWidth === 4 && !enclosesOrigin(planes)) {
        throw new Error("These planes leave the shape open. Add surface orientations that enclose the crystal.");
      }
    }
    if (!mesh.length || mesh.some(face => face.family === undefined)) {
      throw new Error("The shape exceeds numerical limits. Check the cell dimensions and energy ratios.");
    }
    const area = mesh.reduce((sum, face) => sum + face.area, 0);
    for (const face of mesh) {
      families[face.family].area += face.area;
      families[face.family].count += 1;
      face.center = centroid(face.vertices);
    }
    for (const family of families) family.fraction = family.area / area;
    return { faces: mesh, families, energyScale };
  }

  function construct(cell, surfaces) {
    return prepareConstruction(cell, surfaces)?.build(surfaces.map(surface => surface.energy)) || null;
  }

  global.WulffGeometry = { construct, parseMiller, cellSymmetry, prepareConstruction };
})(window);
