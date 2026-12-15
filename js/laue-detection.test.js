const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = file => fs.readFileSync(path.join(__dirname, file), "utf8");
const context = { window: {} };
for (const file of ["laue-formats.js", "laue-math.js"]) vm.runInNewContext(source(file), context);
const M = context.window.LaueMath;
const width = 128, height = 96;
function image(fn) {
  return Float32Array.from({ length: width * height }, (_, i) => fn(i % width, Math.floor(i / width)));
}
function detect(pixels, significance = 5) {
  return M.autoDetectPeaks(pixels, width, height, 100, 5, { mode: "adaptive", significance });
}
function spot(x, y, cx, cy) {
  return Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / 4);
}

test("local detection recovers weak and strong spots on a noisy sloped background independent of count scale", () => {
  let seed = 597;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const values = image((x, y) => 1 + 0.06 * x + 0.05 * y + 2 * random() +
    6 * spot(x, y, 19.25, 28.55) + 48 * spot(x, y, 85.3, 62.75));
  const original = values.slice();
  for (const pixels of [values, values.map(v => v * 1000 - 200), values.map(v => v / 100)]) {
    const found = detect(pixels);
    assert.equal(found.length, 2);
    for (const [x, y] of [[19.25, 28.55], [85.3, 62.75]]) {
      assert.ok(found.some(p => Math.hypot(p.x - x, p.y - y) < 0.35 && p.significance >= 5));
    }
    assert.equal(detect(pixels, found[0].significance + 1).length, 0);
  }
  assert.deepEqual(values, original);
});

test("nearby maxima remain separate even when the brighter one overlaps the background annulus", () => {
  const values = image((x, y) => 3 + 0.04 * x + 0.03 * y +
    20 * spot(x, y, 20.2, 24.4) + 15 * spot(x, y, 28.2, 24.4));
  const peaks = detect(values);
  assert.equal(peaks.length, 2);
  assert.ok(Math.abs(peaks[0].x - 20.2) < 0.15);
  assert.ok(Math.abs(peaks[1].x - 28.2) < 0.15);
});

test("constant background, hot pixels and invalid detector samples do not become spots", () => {
  const values = image(() => 7);
  assert.equal(detect(values).length, 0);
  values[width * 20 + 20] = 8192;
  values[width * 50 + 95] = Infinity;
  values[width * 50 + 90] = NaN;
  assert.equal(detect(values).length, 0);
  assert.equal(M.autoDetectPeaks(values, width, height, 100, 2).length, 0);
});

test("fixed threshold still supports connected components and rejects subthreshold peaks", () => {
  const values = image((x, y) => 3 + 80 * spot(x, y, 62, 54));
  assert.equal(M.autoDetectPeaks(values, width, height, 100, 2).length, 0);
  const peaks = M.autoDetectPeaks(values, width, height, 10, 2, { mode: "absolute" });
  assert.equal(peaks.length, 1);
  assert.ok(Math.hypot(peaks[0].x - 62, peaks[0].y - 54) < 1e-6);
});

test("inactive peaks cannot displace an active assignment, even indirectly via a second spot", () => {
  const pred = [{ x: 0, y: 0, h: 1, k: 0, l: 0 }, { x: 8, y: 0, h: 0, k: 1, l: 0 }];
  const obs = [{ x: 0, y: 0, active: false, matchedH: 9 }, { x: 3, y: 0 }];
  const result = M.matchObservedToPredicted(obs, pred, 6);
  assert.equal(result[0].matchedH, undefined);
  assert.equal(result[1].matchedH, 1);
  assert.equal(obs[0].matchedH, 9);
  const spare = M.matchObservedToPredicted([...obs, { x: 9, y: 0, active: false }], pred, 6);
  assert.equal(spare[2].matchedK, 1);
  assert.equal(spare[2].active, false);
});

test("re-running detection preserves manual edits and nearby exclusions without duplicating spots", () => {
  const ui = source("laue-analysis.js");
  vm.runInNewContext(ui.slice(ui.indexOf("  function mergeDetections("), ui.indexOf("  function runAutoDetect(")), context);
  const old = [{ x: 4, y: 5, manual: true }, { x: 20, y: 2, active: false }, { x: 34, y: 2 }];
  const detected = [{ x: 5, y: 5 }, { x: 20.2, y: 2 }, { x: 60, y: 2 }];
  const out = context.mergeDetections(old, detected, 5);
  assert.deepEqual(Array.from(out, p => p.x), [4, 20.2, 60]);
  assert.equal(out[1].active, false);
  assert.equal(out[2].active, true);
});
