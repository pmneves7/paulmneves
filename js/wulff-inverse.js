(function (global) {
  "use strict";

  const { prepareConstruction } = global.WulffGeometry;
  const { dot } = global.LaueMath;
  const tolerance = 0.0001;

  function tangentEnergy(planes, model, family) {
    let support = 0;
    for (const plane of planes) {
      if (plane.family !== family) continue;
      for (const face of model.faces) {
        for (const vertex of face.vertices) support = Math.max(support, dot(plane.normal, vertex));
      }
    }
    return support * model.energyScale;
  }

  function solveStep(columns, residual, damping) {
    // Cholesky solve of the damped normal equations. Damping also removes
    // singularities from translations of a polar shape.
    const lower = columns.map(() => Array(columns.length).fill(0));
    const right = columns.map(column => -dotVector(column, residual));
    for (let i = 0; i < columns.length; i += 1) {
      for (let j = 0; j <= i; j += 1) {
        let entry = dotVector(columns[i], columns[j]);
        if (i === j) entry += damping * Math.max(1, entry);
        for (let k = 0; k < j; k += 1) entry -= lower[i][k] * lower[j][k];
        lower[i][j] = i === j ? Math.sqrt(entry) : entry / lower[j][j];
      }
    }
    for (let i = 0; i < right.length; i += 1) {
      for (let j = 0; j < i; j += 1) right[i] -= lower[i][j] * right[j];
      right[i] /= lower[i][i];
    }
    for (let i = right.length - 1; i >= 0; i -= 1) {
      for (let j = i + 1; j < right.length; j += 1) right[i] -= lower[j][i] * right[j];
      right[i] /= lower[i][i];
    }
    return right;
  }

  function dotVector(a, b) {
    return a.reduce((sum, value, i) => sum + value * b[i], 0);
  }

  function unbalancedTarget(planes, targets) {
    const counts = new Array(targets.length).fill(0);
    for (const plane of planes) counts[plane.family] += 1;
    const sum = [0, 0, 0];
    for (const { normal, family } of planes) {
      for (let i = 0; i < 3; i += 1) sum[i] += normal[i] * targets[family] / counts[family];
    }
    return Math.hypot(...sum) > tolerance;
  }

  async function fitArea(cell, surfaces, family, fraction, { signal, yieldFrame } = {}) {
    if (!Number.isFinite(fraction) || fraction < 0 || fraction > 1) throw new Error("Enter an area share from 0 to 100%.");
    const draft = surfaces[family].energy == null;
    const seeds = surfaces.map(surface => ({ ...surface, energy: surface.energy ?? 1 }));
    const construction = prepareConstruction(cell, seeds);
    let energies = seeds.map(surface => surface.energy);
    const existing = new Set(surfaces.map((_, i) => i).filter(i => !draft || i !== family));
    const initial = construction.build(energies, existing);
    const previous = initial.families[family].fraction;
    const remainder = 1 - previous;
    if (fraction < 1 && remainder < 1e-12) throw new Error("Give another surface family a positive area share first.");
    const targets = initial.families.map((entry, i) => {
      if (i === family) return fraction;
      return fraction < 1 ? entry.fraction * (1 - fraction) / remainder : 0;
    });
    const active = targets.map((target, i) => target > 0 ? i : -1).filter(i => i >= 0);
    const included = new Set(active);
    // The shape fixes energy ratios. Keep the largest remaining family's
    // energy as the scale reference so the edited family's energy can move.
    const reference = active.filter(i => i !== family);
    const anchor = reference.reduce((largest, i) => targets[i] > targets[largest] ? i : largest, reference[0]) ?? family;
    const variables = active.filter(i => i !== anchor);
    const approx = unbalancedTarget(construction.planes, targets);
    const weights = targets.map((target, i) => approx && i === family ? 320 : 1 / Math.sqrt(Math.max(0.02, target)));
    const residualFor = model => active.map(i => (model.families[i].fraction - targets[i]) * weights[i]);
    const build = values => construction.build(values, included);

    if (draft || (previous === 0 && fraction > 0)) {
      // Begin just inside the old crystal so the new facet has a derivative.
      energies[family] = (fraction > 0 ? 0.998 : 1) * tangentEnergy(construction.planes, initial, family);
    }
    let model;
    try {
      model = build(energies);
    } catch (error) {
      if (fraction === 0 || fraction === 1) throw new Error("That area share would leave the crystal open with the current surface orientations.");
      throw error;
    }
    let residual = residualFor(model);
    let cost = dotVector(residual, residual);
    let damping = 1e-5;
    const derivativeStep = 1e-5;

    for (let iter = 0; iter < 60 && variables.length && cost > tolerance ** 2; iter += 1) {
      signal?.throwIfAborted();
      if (yieldFrame) await yieldFrame();
      signal?.throwIfAborted();
      // Differentiate with respect to log energies to keep each distance positive.
      const columns = variables.map(i => {
        const sample = energies.slice();
        sample[i] *= Math.exp(-derivativeStep);
        return residualFor(build(sample)).map((value, j) => (residual[j] - value) / derivativeStep);
      });
      const step = solveStep(columns, residual, damping);
      const maximum = step.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
      if (!(maximum > 1e-10)) break;
      let accepted = false;
      for (let length = Math.min(1, 0.3 / maximum); length >= 1e-5; length /= 2) {
        const trial = energies.slice();
        variables.forEach((i, j) => { trial[i] *= Math.exp(length * step[j]); });
        let next;
        try {
          next = build(trial);
        } catch (error) {
          // A trial near an unreachable target can exceed the mesh bounds.
          // Shorten that step and keep the last valid fit.
          if (!error.message.startsWith("The shape exceeds numerical limits.")) throw error;
          continue;
        }
        const errors = residualFor(next);
        const nextCost = dotVector(errors, errors);
        if (nextCost >= cost || active.some(i => next.families[i].count === 0)) continue;
        [energies, model, residual, cost] = [trial, next, errors, nextCost];
        damping = Math.max(1e-10, damping * 0.3);
        accepted = true;
        break;
      }
      if (!accepted) {
        damping *= 20;
        if (damping > 1) break;
      }
    }

    signal?.throwIfAborted();
    // Move zero-area families beyond the fitted mesh so they cannot change
    // the result when the full set of constraints is restored.
    for (let i = 0; i < energies.length; i += 1) {
      if (!included.has(i)) energies[i] = Math.max(energies[i], tangentEnergy(construction.planes, model, i) * (1 + 1e-8));
    }
    const final = construction.build(energies);
    const achieved = final.families[family].fraction;
    if (Math.abs(achieved - fraction) > 0.0005) {
      throw new Error("Could not reach that area share with the current surface orientations.");
    }
    return {
      energies,
      achieved,
      approximate: final.families.some((entry, i) => i !== family && Math.abs(entry.fraction - targets[i]) > 0.0005)
    };
  }

  global.WulffInverse = { fitArea };
})(window);
