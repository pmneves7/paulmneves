const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const context = { window: {}, Blob, TextEncoder, Float32Array };
for (const file of ["laue-formats.js", "laue-project.js"]) {
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, file), "utf8"), context);
}
const { LaueFormats, LaueProject } = context.window;

function example(rawData = null) {
  const instrument = {
    sampleOmega: -90.178, samplePhi: 90.52, sampleChi: 2.905, sampleSignPhi: -1,
    detDistance: 134.026, detWidth: 300, detHeight: 300, detOffsetX: 0, detOffsetY: -6.668,
    detOmega: 0, detChi: 0, laueMode: "backscatter", beamX: 128, beamY: 128, beamRadius: 26,
    autoRotate90: 1, autoFlipH: true, autoFlipV: false, qMin: 0, qMax: 25, maxHklSq: 200,
    peakThreshold: 32, peakMinRadius: 5, peakMatchRadius: 3, peakDetectionMode: "adaptive", peakSignificance: 5
  };
  return {
    rawData,
    config: {
      crystal: {
        a: 4.3, b: 4.3, c: 10, alpha: 90, beta: 90, gamma: 90, spaceGroup: "I 4 m m",
        atoms: [{ element: "Ce", fractX: 0, fractY: 0, fractZ: 0, occupancy: 1 }],
        symmetryOperations: ["x,y,z", "-x,-y,z"]
      },
      crystalMeta: { chemicalFormula: "Ce Co Ge3" },
      instrument,
      expectedIntensity: { enabled: true, sourceType: "xray", wavelengthMin: 0.5, wavelengthMax: null },
      overlay: { predRadius: 4, obsRadius: 8, showZones: false, showPredictedLabels: false },
      display: {
        vmin: -1.23, vmax: 99.4, colormap: "plasma", invertIntensity: true,
        curvePoints: [{ x: 0, y: 0 }, { x: 0.35, y: 0.94 }, { x: 1, y: 1 }]
      },
      transform: { rotate90: 2, flipH: true, flipV: false },
      corrections: { gaussianBlur: true, blurRadius: 1.05, radialNormalize: true, radialBins: 64 },
      view: { zoom: 2.12, centerX: 15.75, centerY: 77.2 }, rotationCenter: { x: 34, y: 56 },
      observedPeaks: [
        { x: 1.23, y: 9.56, active: false, matchedH: 1, matchedK: -1, matchedL: 2, matchDist: 0.45 },
        { x: 4.56, y: 12, manual: true, active: true }
      ],
      zones: [{ p1: { x: 34, y: 59 }, p2: { x: 101, y: 145 }, uvw: [0, 1, -2], angleDeg: 0.55, active: false }],
      identifyTolerance: "0.45", alignBeamHKL: "0 0 1",
      refinement: { flags: { samplePhi: false, detDistance: true }, robust: true, outlierScalePx: 1 },
      idealOrientation: { beam: "0 0 1", horizontal: "1 1 0" }
    },
    session: {
      fileName: rawData ? "example_Ω.hs2" : "", blankLongSidePx: 512, mode: "move-zone",
      openSections: ["laue-peak-collapsible", "laue-observations"],
      refinementUndo: { ...instrument, samplePhi: 91 }
    }
  };
}

async function roundTrip(project) {
  const restored = await LaueProject.decode(LaueProject.encode(project));
  // Compare across VM realms, including the binary payload separately.
  if (project.rawData) {
    const expected = project.rawData.intensities, actual = restored.rawData.intensities;
    assert.deepEqual(new Uint8Array(actual.buffer), new Uint8Array(expected.buffer, expected.byteOffset, expected.byteLength));
  }
  assert.deepEqual(structuredClone(restored), structuredClone(project));
}

test("project restores original HS2 data, CIF structure, session, visual settings and fixed peak and zone assignments", async () => {
  const buffer = fs.readFileSync(path.join(__dirname, "../files/laue/example_laue.hs2"));
  await roundTrip(example(LaueFormats.readHs2(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.length))));
});

test("Float32 payload preserves negative, fractional and nonfinite detector data and respects subarray offsets", async () => {
  const intensities = new Float32Array([42, -0, -3.5, 1.234, NaN, Infinity, 65536, 42]).subarray(1, 7);
  await roundTrip(example({ source: "nxs", width: 3, height: 2, intensities, meta: { nexusPath: "/entry/data" } }));
});

test("blank projects require no source image", async () => {
  await roundTrip(example());
});

test("rejects unrelated files, truncated data, unsupported versions and unsafe metadata before applying settings", async () => {
  await assert.rejects(LaueProject.decode(new Blob(["{}"])), /Choose a .laue/);
  const file = LaueProject.encode(example({ width: 1, height: 1, source: "image", intensities: new Float32Array([1]), meta: {} }));
  await assert.rejects(LaueProject.decode(file.slice(0, -1)), /image/);
  const header = await file.slice(8, -4).text();
  for (const [edit, error] of [
    [p => p.version++, /version/],
    [p => p.image.width++, /image/],
    [p => p.config.instrument.maxHklSq = 1e12, /settings/],
    [p => p.config.zones[0].p2 = null, /peaks or zones/],
    [p => p.config.observedPeaks[0].active = "no", /peaks or zones/]
  ]) {
    const data = JSON.parse(header);
    edit(data);
    const json = JSON.stringify(data);
    const length = new DataView(new ArrayBuffer(4));
    length.setUint32(0, Buffer.byteLength(json), true);
    await assert.rejects(LaueProject.decode(new Blob([file.slice(0, 4), length, json, file.slice(-4)])), error);
  }
});
