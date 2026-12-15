// .laue v1: "LAUE", a little-endian uint32 JSON byte length, UTF-8 JSON,
// then the untransformed detector counts as little-endian Float32 pixels.
// Keep the pixels out of JSON to preserve exact values and avoid base64 copies.
(function (global) {
  "use strict";

  const MAGIC = 0x4c415545;
  const VERSION = 1;
  const MAX_HEADER = 32 * 1024 * 1024;
  const littleEndian = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
  const isPoint = p => Number.isFinite(p?.x) && Number.isFinite(p?.y);
  const isRecord = obj => obj !== null && typeof obj === "object" && !Array.isArray(obj);
  const isText = value => typeof value === "string";
  const numbers = (obj, keys) => keys.every(key => Number.isFinite(obj?.[key]));
  const validActive = obj => obj.active == null || typeof obj.active === "boolean";
  const fitKeys = ["sampleOmega", "sampleChi", "samplePhi", "detDistance", "detOffsetX", "detOffsetY", "detOmega", "detChi"];

  function validPeak(p) {
    if (!isPoint(p) || !validActive(p)) return false;
    const indices = [p.matchedH, p.matchedK, p.matchedL];
    return indices.every(v => v == null) || indices.every(Number.isInteger);
  }

  function validZone(z) {
    if (!isPoint(z?.p1) || !isPoint(z.p2) || !validActive(z)) return false;
    return z.uvw == null || (Array.isArray(z.uvw) && z.uvw.length === 3 && z.uvw.every(Number.isInteger) &&
      z.uvw.some(v => v !== 0));
  }

  function validate(project, pixelBytes) {
    if (project?.version !== VERSION) throw new Error("Unsupported Laue project version.");
    const { image, config, session } = project;
    if (image === null ? pixelBytes !== 0 :
        !Number.isInteger(image?.width) || !Number.isInteger(image.height) ||
        image.width < 1 || image.height < 1 || image.width * image.height * 4 !== pixelBytes ||
        !isText(image.source) || !isRecord(image.meta)) {
      throw new Error("Invalid or incomplete project image.");
    }
    if (!isRecord(config) || !isRecord(session) || !isText(session.fileName) ||
        !isText(session.mode) || !Array.isArray(session.openSections) || !session.openSections.every(isText) ||
        !Number.isInteger(session.blankLongSidePx) || session.blankLongSidePx < 1 || session.blankLongSidePx > 8192) {
      throw new Error("Invalid project session.");
    }
    const { crystal, instrument, corrections, display, view, transform, observedPeaks, zones } = config;
    if (!numbers(crystal, ["a", "b", "c", "alpha", "beta", "gamma"]) || !isText(crystal.spaceGroup) ||
        !Array.isArray(crystal.atoms) || !crystal.atoms.every(atom => numbers(atom, ["fractX", "fractY", "fractZ"])) ||
        !Array.isArray(crystal.symmetryOperations) || !crystal.symmetryOperations.every(isText)) {
      throw new Error("Invalid crystal data in project.");
    }
    // Check sizes before they can drive allocation of an HKL grid or a filter kernel.
    if (!numbers(instrument, [...fitKeys, "detWidth", "detHeight", "maxHklSq", "qMin", "qMax", "beamRadius",
          "peakThreshold", "peakSignificance", "peakMinRadius", "peakMatchRadius"]) ||
        instrument.maxHklSq > 4096 || instrument.beamRadius < 0 ||
        !["adaptive", "absolute"].includes(instrument.peakDetectionMode) ||
        !["transmission", "backscatter"].includes(instrument.laueMode) ||
        ![0, 1, 2, 3].includes(instrument.autoRotate90) ||
        !isRecord(config.expectedIntensity) || !isRecord(config.refinement?.flags) || !isRecord(config.idealOrientation) ||
        (session.refinementUndo && !numbers(session.refinementUndo, fitKeys))) {
      throw new Error("Invalid or unsupported instrument or refinement settings.");
    }
    if (!numbers(view, ["zoom", "centerX", "centerY"]) || view.zoom <= 0 ||
        !numbers(corrections, ["blurRadius", "radialBins"]) || corrections.blurRadius > 256 || corrections.radialBins > 65536 ||
        ![0, 1, 2, 3].includes(transform?.rotate90) ||
        !Array.isArray(display?.curvePoints) || !display.curvePoints.every(isPoint) ||
        !Number.isFinite(display.vmin) || !(display.vmax === null || Number.isFinite(display.vmax)) ||
        !numbers(config.overlay, ["predRadius", "obsRadius"]) || config.overlay.predRadius < 0 || config.overlay.obsRadius < 0) {
      throw new Error("Invalid or unsupported display settings.");
    }
    if (!Array.isArray(observedPeaks) || !observedPeaks.every(validPeak) || !Array.isArray(zones) ||
        !zones.every(validZone) || (session.pendingZone && !validZone(session.pendingZone))) {
      throw new Error("Invalid peaks or zones in project.");
    }
    if (session.orientations && (!Array.isArray(session.orientations.candidates) ||
        !session.orientations.candidates.every(c => numbers(c, ["omega", "chi", "phi", "rmsDeg"])))) {
      throw new Error("Invalid orientation candidates in project.");
    }
  }

  function swapPixelBytes(bytes) {
    for (let i = 0; i < bytes.length; i += 4) bytes.subarray(i, i + 4).reverse();
    return bytes;
  }

  function encode({ config, session, rawData }) {
    const { intensities, ...image } = rawData || {};
    const project = { version: VERSION, config, session, image: rawData ? image : null };
    validate(project, intensities?.byteLength || 0);
    const header = new TextEncoder().encode(JSON.stringify(project));
    if (header.byteLength > MAX_HEADER) throw new Error("Project metadata exceeds 32 MiB.");
    const prefix = new DataView(new ArrayBuffer(8));
    prefix.setUint32(0, MAGIC);
    prefix.setUint32(4, header.byteLength, true);
    const parts = [prefix, header];
    if (intensities) parts.push(littleEndian ? intensities : swapPixelBytes(new Uint8Array(intensities.slice().buffer)));
    return new Blob(parts, { type: "application/octet-stream" });
  }

  async function decode(file) {
    const prefix = new DataView(await file.slice(0, 8).arrayBuffer());
    if (prefix.byteLength < 8 || prefix.getUint32(0) !== MAGIC) {
      throw new Error("Choose a .laue project saved by Laue analysis.");
    }
    const length = prefix.getUint32(4, true);
    if (length > MAX_HEADER || length + 8 > file.size) throw new Error("Invalid project header length.");
    let project;
    try {
      project = JSON.parse(await file.slice(8, 8 + length).text());
    } catch (_) {
      throw new Error("Could not read project metadata.");
    }
    validate(project, file.size - 8 - length);
    const { config, session, image } = project;
    if (image) {
      const buffer = await file.slice(8 + length).arrayBuffer();
      if (!littleEndian) swapPixelBytes(new Uint8Array(buffer));
      image.intensities = new Float32Array(buffer);
    }
    return { config, session, rawData: image };
  }

  global.LaueProject = { encode, decode };
})(window);
