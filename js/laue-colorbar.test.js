const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const context = {
  window: {},
  ImageData: class {
    constructor(width, height) { this.data = new Uint8ClampedArray(width * height * 4); }
  }
};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "laue-formats.js"), "utf8"), context);
const F = context.window.LaueFormats;

test("colorbar labels include both display limits without crowding the nearest round tick", () => {
  const { ticks } = F.colorbarTicks(0, 101, 480);
  assert.deepEqual(Array.from(ticks, t => t.label).filter(Boolean), ["0", "20", "40", "60", "80", "101"]);
  assert.equal(ticks.find(t => t.label === "20").fraction, 20 / 101);
  assert.ok(ticks.some(t => !t.label));
  assert.ok(F.colorbarTicks(0, 101, 150).ticks.length < ticks.length);
  assert.equal(F.colorbarTicks(3, 3, 480).ticks.length, 0);
});

test("signed, normalized, and high-dynamic-range ticks retain distinct values and share one exponent", () => {
  for (const [lo, hi, exponent] of [[-2e-7, 2e-7, -7], [0.82, 1.17, 0], [90000, 90001, 4]]) {
    const axis = F.colorbarTicks(lo, hi, 400);
    assert.equal(axis.exponent, exponent);
    let last = -Infinity;
    for (const { fraction, label } of axis.ticks) {
      if (!label) continue;
      const value = Number(label.replace("−", "-")) * (10 ** exponent);
      assert.ok(value > last);
      assert.ok(Math.abs(value - (lo + fraction * (hi - lo))) < (hi - lo) * 1e-8);
      last = value;
    }
  }
});

test("colorbar matches detector colors for effective counts with a nonlinear curve and either reversal", () => {
  let gradient;
  const canvas = { width: 1, height: 9, getContext: () => ({ putImageData(image) { gradient = image.data; } }) };
  for (const invertIntensity of [false, true]) for (const reverseColormap of [false, true]) {
    const display = { vmin: 2, vmax: 10, colormap: "viridis", invertIntensity, reverseColormap,
      curvePoints: [{ x: 0, y: 0 }, { x: 0.3, y: 0.6 }, { x: 1, y: 1 }] };
    const intensities = Float32Array.from({ length: 9 }, (_, i) => invertIntensity ? 2 + i : 10 - i);
    F.renderColorbar(canvas, display);
    const image = F.renderToImageData({ width: 1, height: 9, intensities }, display);
    assert.deepEqual(gradient, image.data);
  }
});
