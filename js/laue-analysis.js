(function () {
  "use strict";

  const STORAGE_KEY = "laue-analysis-config-v1";
  const IMAGE_DB_NAME = "laue-analysis-cache";
  const IMAGE_DB_VERSION = 1;
  const IMAGE_STORE_NAME = "image";
  const IMAGE_CACHE_KEY = "last";
  const BLANK_DETECTOR_LONG_SIDE_PX = 1024;
  const OVERLAY_CHECKBOXES = {
    showBeamCenter: "laue-show-beam-center",
    showObservedPeaks: "laue-show-observed-peaks",
    showPredictedPeaks: "laue-show-predicted-peaks"
  };
  const EDIT_MODE_OVERLAYS = {
    "beam-center": "showBeamCenter",
    "move-rotation-center": "showBeamCenter",
    "rotate-pattern": "showBeamCenter",
    "add-peak": "showObservedPeaks",
    "move-peak": "showObservedPeaks",
    "remove-peak": "showObservedPeaks",
    "add-zone": "showZones",
    "move-zone": "showZones",
    "remove-zone": "showZones"
  };
  const INTENSITY_DEFAULTS = {
    enabled: false, sourceType: "xray", wavelengthMin: null, wavelengthMax: null,
    minimumPeakOpacity: 0.1, xraySpectrum: "w-continuum", tubeVoltageKv: 40,
    neutronSpectrum: "thermal", neutronTemperatureK: 300,
    airWindowAttenuation: true, energyDependent: true,
    incidentAirCm: null, beWindowMm: 0.5, detectorFilmUm: 25
  };

  const canvas = document.getElementById("laue-canvas");
  const overlayCanvas = document.getElementById("laue-overlay-canvas");
  const curveCanvas = document.getElementById("laue-curve-canvas");
  const colorbarCanvas = document.getElementById("laue-colorbar");
  const canvasInner = document.getElementById("laue-canvas-inner");
  const canvasStage = document.getElementById("laue-canvas-stage");
  const canvasViewport = document.getElementById("laue-canvas-viewport");
  const zoomRectEl = document.getElementById("laue-zoom-rect");
  const viewerFrame = document.getElementById("laue-viewer-frame");
  const viewerPlaceholder = document.getElementById("laue-viewer-placeholder");
  const colorbarTicks = document.getElementById("laue-colorbar-ticks");
  const colorbarTitle = document.getElementById("laue-colorbar-title");
  const colorbarColumn = document.querySelector(".laue-colorbar-column");
  const clearImageBtn = document.getElementById("laue-clear-image-btn");
  const statusEl = document.getElementById("laue-status");
  const loadError = document.getElementById("laue-load-error");
  const peaksTbody = document.getElementById("laue-peaks-tbody");
  const observationList = document.getElementById("laue-observations");
  const observationRows = document.getElementById("laue-observations-tbody");
  const observationCount = document.getElementById("laue-observation-count");
  const identifyStatus = document.getElementById("laue-identify-status");
  const identifyList = document.getElementById("laue-identify-candidates");
  const refineResult = document.getElementById("laue-refine-result");
  const idealResult = document.getElementById("laue-ideal-result");
  const projectSections = document.querySelectorAll(".laue-tools-scroll details[id]");
  const projectStatus = document.getElementById("laue-project-status");

  const ctx = canvas.getContext("2d");
  const overlayCtx = overlayCanvas ? overlayCanvas.getContext("2d") : null;
  const curveCtx = curveCanvas.getContext("2d");

  const state = {
    rawData: null,
    transformedData: null,
    displayData: null,
    imageData: null,
    transform: { rotate90: 0, flipH: false, flipV: false },
    display: {
      colormap: "gray",
      vmin: 0,
      vmax: null,
      reverseColormap: true,
      invertIntensity: false,
      curvePoints: [{ x: 0, y: 0 }, { x: 1, y: 1 }]
    },
    corrections: {
      gaussianBlur: false,
      blurRadius: 0.5,
      radialNormalize: false,
      radialBins: 32
    },
    rawIntensityRange: null,
    overlay: {
      predColor: "#006400",
      predLineWidth: 2,
      predRadius: 5,
      predAlpha: 0.8,
      obsColor: "#8b0000",
      obsLineWidth: 2,
      obsRadius: 5,
      obsAlpha: 0.8,
      showBeamCenter: true,
      showObservedPeaks: true,
      showPredictedPeaks: true,
      showZones: true,
      showPredictedLabels: true,
      showObservedLabels: true
    },
    crystal: { a: 5.43, b: 5.43, c: 5.43, alpha: 90, beta: 90, gamma: 90, spaceGroup: "Fd-3m" },
    crystalMeta: { presetId: "si-diamond", structureModel: "diamond", chemicalFormula: "" },
    crystalStructure: { atoms: [], symmetryOperations: [], spaceGroupSetting: "", assumedP1: false },
    expectedIntensity: { ...INTENSITY_DEFAULTS },
    intensitySpots: [],
    instrument: {
      detDistance: 150,
      detWidth: 256,
      detHeight: 256,
      detOffsetX: 0,
      detOffsetY: 0,
      detOmega: 0,
      detChi: 0,
      laueMode: "backscatter",
      autoFlipH: false,
      autoFlipV: false,
      autoRotate90: 0,
      sampleOmega: 0,
      sampleChi: 0,
      samplePhi: 0,
      sampleSignOmega: 1,
      sampleSignChi: 1,
      sampleSignPhi: 1,
      beamX: null,
      beamY: null,
      beamRadius: 30,
      maxHklSq: 200,
      qMin: 0,
      qMax: 25,
      peakDetectionMode: "adaptive",
      peakSignificance: 5,
      peakThreshold: 100,
      peakMinRadius: 5,
      peakMatchRadius: 10
    },
    predictedPeaks: [],
    observedPeaks: [],
    zones: [],
    pendingZone: null,
    highlightedRow: null,
    mode: "pan-orientation",
    rotationCenter: null, // null follows the beam center; otherwise fixed image coordinates
    view: { zoom: 1, fitScale: 1, centerX: null, centerY: null, tx: 0, ty: 0, totalScale: 1 },
    drag: null,
    curveDrag: null,
    identificationRun: null,
    refinementUndo: null,
    lastLoadedFileName: ""
  };

  let imagePersistTimer = null;
  let pendingImports = 0;
  let reprocessTimer = null;
  let intensityModelCache = null;
  /** Long side of the blank stand-in; follows the last cleared image so pixel offsets keep their meaning. */
  let blankLongSidePx = BLANK_DETECTOR_LONG_SIDE_PX;

  const modeButtons = Array.from(document.querySelectorAll(".laue-mode-btn[data-mode]"));
  const visibilityButtons = Array.from(document.querySelectorAll(".laue-visibility-btn[data-overlay]"));

  function showError(msg) {
    if (!msg) {
      loadError.hidden = true;
      loadError.textContent = "";
      return;
    }
    loadError.hidden = false;
    loadError.textContent = msg;
  }

  function setStatus(msg) {
    statusEl.textContent = msg || "";
  }

  function readCrystal() {
    return {
      a: num("laue-a"),
      b: num("laue-b"),
      c: num("laue-c"),
      alpha: num("laue-alpha"),
      beta: num("laue-beta"),
      gamma: num("laue-gamma"),
      spaceGroup: document.getElementById("laue-spacegroup").value.trim(),
      presetId: state.crystalMeta.presetId || "",
      structureModel: state.crystalMeta.structureModel || "",
      chemicalFormula: state.crystalMeta.chemicalFormula || "",
      ...state.crystalStructure
    };
  }

  function setCrystalMeta(meta) {
    state.crystalMeta = {
      presetId: meta.presetId || "",
      structureModel: meta.structureModel || "",
      chemicalFormula: meta.chemicalFormula || ""
    };
  }

  function clearCrystalPresetMeta(resetSymmetry) {
    setCrystalMeta({ chemicalFormula: state.crystalMeta.chemicalFormula });
    if (resetSymmetry) {
      state.crystalStructure.symmetryOperations = [];
      state.crystalStructure.spaceGroupSetting = "";
      state.crystalStructure.assumedP1 = false;
    }
    const presetSelect = document.getElementById("crystal-preset");
    if (presetSelect) presetSelect.value = "";
  }

  function readInstrument() {
    const inst = { ...state.instrument };
    inst.detDistance = num("laue-det-distance");
    inst.detWidth = num("laue-det-width");
    inst.detHeight = num("laue-det-height");
    inst.detOffsetX = num("laue-det-offset-x");
    inst.detOffsetY = num("laue-det-offset-y");
    inst.detOmega = num("laue-det-omega");
    inst.detChi = num("laue-det-chi");
    delete inst.detOmegaMisalign;
    delete inst.detChiMisalign;
    inst.laueMode = document.getElementById("laue-laue-mode").value;
    inst.autoFlipH = document.getElementById("laue-auto-flip-h").checked;
    inst.autoFlipV = document.getElementById("laue-auto-flip-v").checked;
    inst.autoRotate90 = Number(document.getElementById("laue-auto-rotate").value) || 0;
    inst.sampleOmega = num("laue-sample-omega");
    inst.sampleChi = num("laue-sample-chi");
    inst.samplePhi = num("laue-sample-phi");
    inst.sampleSignOmega = document.getElementById("laue-sign-omega").value === "-1" ? -1 : 1;
    inst.sampleSignChi = document.getElementById("laue-sign-chi").value === "-1" ? -1 : 1;
    inst.sampleSignPhi = document.getElementById("laue-sign-phi").value === "-1" ? -1 : 1;
    inst.maxHklSq = num("laue-max-hkl-sq");
    inst.qMin = num("laue-q-min");
    inst.qMax = num("laue-q-max");
    delete inst.patternRotation;
    inst.peakDetectionMode = document.getElementById("laue-detection-mode").value;
    inst.peakSignificance = num("laue-peak-significance");
    inst.peakThreshold = num("laue-peak-threshold");
    inst.peakMinRadius = num("laue-peak-min-radius");
    inst.peakMatchRadius = num("laue-match-radius");
    if (state.instrument.beamX != null) {
      // Solver configs contain the absolute beam position. Saved UI configs
      // store the image-center reference plus separate detector offsets.
      // Keeping the solver's absolute beamX/Y would apply the offsets twice
      // when normalizeBeamStorage migrates a subsequently imported config.
      inst.beamX = state.displayData ? state.displayData.width / 2 : state.instrument.beamX;
      inst.beamY = state.displayData ? state.displayData.height / 2 : state.instrument.beamY;
      inst.beamRadius = state.instrument.beamRadius;
    }
    return inst;
  }

  function num(id) {
    const v = Number(document.getElementById(id).value);
    return Number.isFinite(v) ? v : 0;
  }

  function writeInstrumentToForm(inst) {
    const fields = {
      "laue-det-distance": inst.detDistance,
      "laue-det-width": inst.detWidth,
      "laue-det-height": inst.detHeight,
      "laue-det-offset-x": inst.detOffsetX,
      "laue-det-offset-y": inst.detOffsetY,
      "laue-det-omega": inst.detOmega,
      "laue-det-chi": inst.detChi,
      "laue-sample-omega": inst.sampleOmega,
      "laue-sample-chi": inst.sampleChi,
      "laue-sample-phi": inst.samplePhi,
      "laue-max-hkl-sq": inst.maxHklSq,
      "laue-q-min": inst.qMin,
      "laue-q-max": inst.qMax,
      "laue-peak-significance": inst.peakSignificance ?? 5,
      "laue-peak-threshold": inst.peakThreshold,
      "laue-peak-min-radius": inst.peakMinRadius,
      "laue-match-radius": inst.peakMatchRadius
    };
    for (const [id, val] of Object.entries(fields)) {
      const el = document.getElementById(id);
      if (el) el.value = val;
    }
    document.getElementById("laue-detection-mode").value = inst.peakDetectionMode === "absolute" ? "absolute" : "adaptive";
    syncDetectionControls();
    document.getElementById("laue-laue-mode").value = inst.laueMode || "backscatter";
    document.getElementById("laue-sign-omega").value = String(inst.sampleSignOmega || 1);
    document.getElementById("laue-sign-chi").value = String(inst.sampleSignChi || 1);
    document.getElementById("laue-sign-phi").value = String(inst.sampleSignPhi || 1);
    document.getElementById("laue-auto-flip-h").checked = !!inst.autoFlipH;
    document.getElementById("laue-auto-flip-v").checked = !!inst.autoFlipV;
    document.getElementById("laue-auto-rotate").value = String(inst.autoRotate90 || 0);
    state.instrument.beamX = inst.beamX;
    state.instrument.beamY = inst.beamY;
    state.instrument.beamRadius = inst.beamRadius;
  }

  function extinctionContext() {
    if (!window.resolveExtinctionContext) return null;
    try {
      return resolveExtinctionContext(readCrystal().spaceGroup);
    } catch (_) {
      return null;
    }
  }

  function isAllowed(h, k, l) {
    const crystal = readCrystal();
    const ctx = extinctionContext();
    return isAllowedWithContext(h, k, l, crystal, ctx);
  }

  function isAllowedWithContext(h, k, l, crystal, ctx) {
    if (typeof isReflectionAllowedWithCrystal === "function") {
      return isReflectionAllowedWithCrystal(h, k, l, crystal, ctx);
    }
    if (ctx && window.isReflectionAllowed && !isReflectionAllowed(h, k, l, ctx)) return false;
    if (window.hasDiamondBasisExtinctions && hasDiamondBasisExtinctions(crystal)) {
      return window.diamondBasisAllowed(h, k, l);
    }
    if (h === 0 && k === 0 && l === 0) return false;
    return true;
  }

  function allowedPredicateForCrystal(crystal) {
    if (crystal.atoms?.length && window.LaueIntensity) {
      try {
        return LaueIntensity.allowedPredicate(crystal);
      } catch (_) { /* intensity status reports unresolved CIF symmetry */ }
    }
    let ctx = null;
    if (window.resolveExtinctionContext) {
      try {
        ctx = resolveExtinctionContext(crystal.spaceGroup);
      } catch (_) {
        ctx = null;
      }
    }
    return (h, k, l) => isAllowedWithContext(h, k, l, crystal, ctx);
  }

  function migratePatternRotationIntoSampleAngles(inst) {
    const rot = Number(inst && inst.patternRotation);
    if (!Number.isFinite(rot) || Math.abs(rot) < 1e-12) return { ...inst, patternRotation: 0 };
    const signs = {
      omega: inst.sampleSignOmega || 1,
      chi: inst.sampleSignChi || 1,
      phi: inst.sampleSignPhi || 1
    };
    const angles = LaueMath.rotateSampleOrientationAboutBeam(
      {
        omega: Number(inst.sampleOmega) || 0,
        chi: Number(inst.sampleChi) || 0,
        phi: Number(inst.samplePhi) || 0
      },
      signs,
      -rot
    );
    return {
      ...inst,
      sampleOmega: angles.omega,
      sampleChi: angles.chi,
      samplePhi: angles.phi,
      patternRotation: 0
    };
  }

  function migrateDetectorMisalignIntoAngles(inst) {
    if (!inst || (inst.detOmegaMisalign == null && inst.detChiMisalign == null)) return { ...inst };
    const angles = LaueMath.migrateLegacyDetectorAngles(inst);
    const migrated = {
      ...inst,
      detOmega: angles.detOmega,
      detChi: angles.detChi
    };
    delete migrated.detOmegaMisalign;
    delete migrated.detChiMisalign;
    return migrated;
  }

  function migrateInstrumentConfig(inst) {
    return migratePatternRotationIntoSampleAngles(migrateDetectorMisalignIntoAngles(inst));
  }

  function buildConfig(inst) {
    const cfg = {
      ...inst,
      sampleSigns: { omega: inst.sampleSignOmega, chi: inst.sampleSignChi, phi: inst.sampleSignPhi }
    };
    delete cfg.patternRotation;
    delete cfg.detOmegaMisalign;
    delete cfg.detChiMisalign;
    if (state.displayData) {
      const beam = beamCenterPosition();
      cfg.beamX = beam.x;
      cfg.beamY = beam.y;
    }
    return cfg;
  }

  function imageBeamReference() {
    if (!state.displayData) {
      return {
        x: state.instrument.beamX ?? 0,
        y: state.instrument.beamY ?? 0
      };
    }
    return {
      x: state.displayData.width / 2,
      y: state.displayData.height / 2
    };
  }

  function beamCenterPosition() {
    const ref = imageBeamReference();
    const offsetX = Number.isFinite(state.instrument.detOffsetX)
      ? state.instrument.detOffsetX
      : num("laue-det-offset-x");
    const offsetY = Number.isFinite(state.instrument.detOffsetY)
      ? state.instrument.detOffsetY
      : num("laue-det-offset-y");
    return { x: ref.x + offsetX, y: ref.y + offsetY };
  }

  function setBeamCenterPosition(x, y) {
    const ref = imageBeamReference();
    state.instrument.beamX = ref.x;
    state.instrument.beamY = ref.y;
    state.instrument.detOffsetX = x - ref.x;
    state.instrument.detOffsetY = y - ref.y;
    document.getElementById("laue-det-offset-x").value = state.instrument.detOffsetX;
    document.getElementById("laue-det-offset-y").value = state.instrument.detOffsetY;
  }

  function rotationCenterPosition() {
    return state.rotationCenter || beamCenterPosition();
  }

  function placeRotationCenter(pos) {
    const point = {
      x: Math.max(0, Math.min(state.displayData.width, pos.x)),
      y: Math.max(0, Math.min(state.displayData.height, pos.y))
    };
    const hitR = screenPxToCanvas(12);
    const overlay = state.overlay;
    const beam = beamCenterPosition();
    let nearest = null;
    let distance = hitR;
    const candidates = [
      ...(overlay.showBeamCenter ? [{ ...beam, beam: true }] : []),
      ...(overlay.showPredictedPeaks ? state.predictedPeaks.filter(p => p.onImage) : []),
      ...(overlay.showObservedPeaks ? state.observedPeaks : [])
    ];
    for (const p of candidates) {
      const d = Math.hypot(p.x - point.x, p.y - point.y);
      if (d < distance) {
        nearest = p;
        distance = d;
      }
    }
    state.rotationCenter = nearest?.beam ? null : { x: nearest?.x ?? point.x, y: nearest?.y ?? point.y };
    const target = nearest?.beam ? "beam center"
      : nearest?.h != null ? `peak (${nearest.h}, ${nearest.k}, ${nearest.l})`
      : nearest ? "observed peak" : `(${point.x.toFixed(1)}, ${point.y.toFixed(1)}) px`;
    setStatus(`Rotation center: ${target}. Select Rotate pattern to rotate about this point.`);
    redrawOverlays();
  }

  function resetRotationCenter() {
    endDrag();
    state.rotationCenter = null;
    redrawOverlays();
    setStatus("Rotation center reset to the beam center.");
    persistConfig();
  }

  /** Fold legacy beamX/beamY stored away from image center into detector offsets. */
  function normalizeBeamStorage() {
    if (!state.displayData) return;
    const ref = imageBeamReference();
    const bx = state.instrument.beamX;
    const by = state.instrument.beamY;
    if (bx != null && by != null && (Math.abs(bx - ref.x) > 1e-6 || Math.abs(by - ref.y) > 1e-6)) {
      state.instrument.detOffsetX = (state.instrument.detOffsetX ?? num("laue-det-offset-x")) + (bx - ref.x);
      state.instrument.detOffsetY = (state.instrument.detOffsetY ?? num("laue-det-offset-y")) + (by - ref.y);
      document.getElementById("laue-det-offset-x").value = state.instrument.detOffsetX;
      document.getElementById("laue-det-offset-y").value = state.instrument.detOffsetY;
    }
    state.instrument.beamX = ref.x;
    state.instrument.beamY = ref.y;
  }

  function defaultCurvePoints() {
    return [{ x: 0, y: 0 }, { x: 1, y: 1 }];
  }

  function ensureCurveEndpoints() {
    const pts = state.display.curvePoints;
    if (!pts.some((p) => Math.abs(p.x) < 1e-6)) pts.push({ x: 0, y: 0 });
    if (!pts.some((p) => Math.abs(p.x - 1) < 1e-6)) pts.push({ x: 1, y: 1 });
    pts.sort((a, b) => a.x - b.x);
    pts.forEach((p) => {
      if (Math.abs(p.x) < 1e-6) p.x = 0;
      if (Math.abs(p.x - 1) < 1e-6) p.x = 1;
    });
    state.display.curvePoints = pts;
  }

  function readDisplaySettings() {
    state.display.colormap = document.getElementById("laue-colormap").value;
    state.display.vmin = num("laue-vmin");
    const vmaxRaw = document.getElementById("laue-vmax").value;
    state.display.vmax = vmaxRaw === "" ? null : Number(vmaxRaw);
    state.display.reverseColormap = document.getElementById("laue-reverse-colormap").checked;
    state.display.invertIntensity = document.getElementById("laue-invert-intensity").checked;
    return state.display;
  }

  function colorInputToRgba(hex, alpha) {
    const h = (hex || "#8b0000").replace("#", "");
    if (h.length !== 6) return `rgba(139, 0, 0, ${alpha})`;
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function syncDetectorSizeFromImage() {
    if (!state.displayData) return;
    const w = state.displayData.width;
    const h = state.displayData.height;
    document.getElementById("laue-det-width").value = w;
    document.getElementById("laue-det-height").value = h;
    state.instrument.detWidth = w;
    state.instrument.detHeight = h;
  }

  function readOverlayAlpha(inputId) {
    return Math.min(1, Math.max(0, (num(inputId) ?? 80) / 100));
  }

  function readOverlaySettings() {
    state.overlay.predColor = document.getElementById("laue-pred-color").value;
    state.overlay.predLineWidth = num("laue-pred-linewidth") || 2;
    state.overlay.predRadius = num("laue-pred-radius") || 5;
    state.overlay.predAlpha = readOverlayAlpha("laue-pred-alpha");
    state.overlay.obsColor = document.getElementById("laue-obs-color").value;
    state.overlay.obsLineWidth = num("laue-obs-linewidth") || 2;
    state.overlay.obsRadius = num("laue-obs-radius") || 5;
    state.overlay.obsAlpha = readOverlayAlpha("laue-obs-alpha");
    for (const [key, id] of Object.entries(OVERLAY_CHECKBOXES)) {
      state.overlay[key] = document.getElementById(id).checked;
    }
    state.overlay.showPredictedLabels = document.getElementById("laue-show-predicted-labels").checked;
    state.overlay.showObservedLabels = document.getElementById("laue-show-observed-labels").checked;
    return state.overlay;
  }

  function writeOverlaySettingsToForm(overlay) {
    const o = overlay || state.overlay;
    document.getElementById("laue-pred-color").value = o.predColor || "#006400";
    document.getElementById("laue-pred-linewidth").value = o.predLineWidth ?? 2;
    document.getElementById("laue-pred-radius").value = o.predRadius ?? 5;
    document.getElementById("laue-pred-alpha").value = Math.round((o.predAlpha ?? 0.8) * 100);
    document.getElementById("laue-obs-color").value = o.obsColor || "#8b0000";
    document.getElementById("laue-obs-linewidth").value = o.obsLineWidth ?? 2;
    document.getElementById("laue-obs-radius").value = o.obsRadius ?? 5;
    const obsAlpha = o.obsAlpha ?? o.observedAlpha ?? 0.8;
    document.getElementById("laue-obs-alpha").value = Math.round(obsAlpha * 100);
    for (const [key, id] of Object.entries(OVERLAY_CHECKBOXES)) {
      document.getElementById(id).checked = o[key] !== false;
    }
    document.getElementById("laue-show-predicted-labels").checked = o.showPredictedLabels !== false;
    document.getElementById("laue-show-observed-labels").checked = o.showObservedLabels !== false;
    syncVisibilityButtons();
    const editingOverlay = EDIT_MODE_OVERLAYS[state.mode];
    if (editingOverlay && o[editingOverlay] === false) setMode("view");
  }

  function syncVisibilityButtons() {
    for (const button of visibilityButtons) {
      button.setAttribute("aria-pressed", String(state.overlay[button.dataset.overlay] !== false));
    }
  }

  function setOverlayVisibility(key, visible) {
    state.overlay[key] = visible;
    const checkboxId = OVERLAY_CHECKBOXES[key];
    if (checkboxId) document.getElementById(checkboxId).checked = visible;
    syncVisibilityButtons();
  }

  function changeOverlayVisibility(key, visible) {
    setOverlayVisibility(key, visible);
    // Leave editing mode when its handles or targets are hidden.
    if (!visible && EDIT_MODE_OVERLAYS[state.mode] === key) setMode("view");
    else redrawOverlays();
    persistConfig();
  }

  function readCorrections() {
    state.corrections.gaussianBlur = document.getElementById("laue-correction-blur").checked;
    state.corrections.blurRadius = Math.max(0, num("laue-blur-radius"));
    state.corrections.radialNormalize = document.getElementById("laue-correction-radial").checked;
    state.corrections.radialBins = Math.max(4, Math.round(num("laue-radial-bins") || 32));
    return state.corrections;
  }

  function writeCorrectionsToForm(corrections) {
    const c = corrections || state.corrections;
    document.getElementById("laue-correction-blur").checked = !!c.gaussianBlur;
    document.getElementById("laue-correction-radial").checked = !!c.radialNormalize;
    document.getElementById("laue-blur-radius").value = c.blurRadius ?? 0.5;
    document.getElementById("laue-radial-bins").value = c.radialBins ?? 32;
  }

  function autoScaleForRadialNorm() {
    if (!state.displayData || !readCorrections().radialNormalize) return null;
    const pr = LaueFormats.intensityPercentileRange(state.displayData.intensities, 0.02, 0.98);
    const minVal = pr.min;
    const maxVal = pr.max > minVal ? pr.max : minVal + 1;
    document.getElementById("laue-vmin").value = minVal;
    document.getElementById("laue-vmax").value = maxVal;
    state.display.vmin = minVal;
    state.display.vmax = maxVal;
    return { min: minVal, max: maxVal };
  }

  function restoreRawIntensityRange() {
    if (!state.rawIntensityRange) return null;
    document.getElementById("laue-vmin").value = state.rawIntensityRange.min;
    document.getElementById("laue-vmax").value = state.rawIntensityRange.max;
    state.display.vmin = state.rawIntensityRange.min;
    state.display.vmax = state.rawIntensityRange.max;
    return { ...state.rawIntensityRange };
  }

  function displayIntensityLimits() {
    const display = readDisplaySettings();
    if (!state.displayData) {
      return { min: display.vmin ?? 0, max: display.vmax ?? 1 };
    }
    if (display.vmin != null && display.vmax != null) {
      return { min: display.vmin, max: display.vmax };
    }
    const range = LaueFormats.intensityRange(state.displayData.intensities);
    return {
      min: display.vmin ?? range.min,
      max: display.vmax ?? range.max
    };
  }

  function renderDisplayOnly() {
    if (!state.displayData) return;
    const blank = isBlankDetector();
    if (blank) {
      state.imageData = new ImageData(state.displayData.width, state.displayData.height);
      state.imageData.data.fill(255);
    } else {
      const display = readDisplaySettings();
      const limits = displayIntensityLimits();
      state.imageData = LaueFormats.renderToImageData(state.displayData, {
        ...display,
        vmin: limits.min,
        vmax: limits.max
      });
    }
    canvas.width = state.displayData.width;
    canvas.height = state.displayData.height;
    viewerPlaceholder.hidden = true;
    viewerFrame.hidden = false;
    if (colorbarColumn) colorbarColumn.hidden = blank;
    if (clearImageBtn) clearImageBtn.disabled = !state.rawData;
    updateColorbar();
    drawCurveEditor();
    redraw();
  }

  function refreshCorrectedDisplay(rescaleIntensity, predictionOptions) {
    if (!state.transformedData) return;
    if (state.instrument.beamX == null && state.transformedData) {
      state.instrument.beamX = state.transformedData.width / 2;
      state.instrument.beamY = state.transformedData.height / 2;
    }
    // Normalize against the incoming image, which may differ from the blank
    // detector or previous image still held in displayData.
    state.displayData = state.transformedData;
    normalizeBeamStorage();
    const corrections = readCorrections();
    const beam = beamCenterPosition();
    state.displayData = LaueFormats.applyCorrections(
      state.transformedData,
      corrections,
      beam.x,
      beam.y
    );
    if (rescaleIntensity !== false) {
      if (corrections.radialNormalize) autoScaleForRadialNorm();
      else restoreRawIntensityRange();
    }
    renderDisplayOnly();
    applyViewTransform();
    updatePredictions(predictionOptions);
  }

  function onBeamCenterChanged(options = {}) {
    const radialNormalize = readCorrections().radialNormalize;
    if (radialNormalize && options.deferRadialNormalize) {
      redraw();
      return;
    }
    if (radialNormalize) refreshCorrectedDisplay();
    else updatePredictions();
  }

  function applyIntensityRangeFromData() {
    const source = state.transformedData || state.displayData;
    if (!source) return;
    const range = source === state.transformedData && state.rawIntensityRange
      ? state.rawIntensityRange
      : LaueFormats.intensityRange(source.intensities);
    state.rawIntensityRange = range;
    if (!readCorrections().radialNormalize) {
      document.getElementById("laue-vmin").value = range.min;
      document.getElementById("laue-vmax").value = range.max;
      state.display.vmin = range.min;
      state.display.vmax = range.max;
    }
  }

  function setIntensityLimitsToDataRange() {
    const source = state.displayData || state.transformedData;
    if (!source || isBlankDetector()) {
      setStatus("Load an image first.");
      return;
    }
    const range = LaueFormats.intensityRange(source.intensities);
    document.getElementById("laue-vmin").value = range.min;
    document.getElementById("laue-vmax").value = range.max;
    state.display.vmin = range.min;
    state.display.vmax = range.max;
    if (!readCorrections().radialNormalize) {
      state.rawIntensityRange = range;
    }
    renderDisplayOnly();
    persistConfig();
    setStatus(`Intensity limits set to ${formatIntensity(range.min)} – ${formatIntensity(range.max)}.`);
  }

  function setIntensityLimitsToPercentiles() {
    const source = state.displayData || state.transformedData;
    if (!source || isBlankDetector()) {
      setStatus("Load an image first.");
      return;
    }
    const range = LaueFormats.intensityPercentileRange(source.intensities, 0.01, 0.99);
    document.getElementById("laue-vmin").value = range.min;
    document.getElementById("laue-vmax").value = range.max;
    state.display.vmin = range.min;
    state.display.vmax = range.max;
    renderDisplayOnly();
    persistConfig();
    setStatus(`Intensity limits set to 1/99 percentiles: ${formatIntensity(range.min)} – ${formatIntensity(range.max)}.`);
  }

  function updateTransformedDataFromRaw() {
    if (!state.rawData) return false;
    const inst = readInstrument();
    state.instrument = { ...state.instrument, ...inst };
    const t = {
      rotate90: (state.transform.rotate90 + (inst.autoRotate90 || 0)) % 4,
      flipH: Boolean(state.transform.flipH) !== Boolean(inst.autoFlipH),
      flipV: Boolean(state.transform.flipV) !== Boolean(inst.autoFlipV)
    };
    const previous = state.appliedImageTransform;
    const changed = previous && previous.raw === state.rawData &&
      (previous.t.rotate90 !== t.rotate90 || previous.t.flipH !== t.flipH || previous.t.flipV !== t.flipV);
    let beam;
    if (changed) {
      const { width, height } = state.rawData;
      const remap = p => LaueFormats.transformDisplayPoint(
        LaueFormats.transformDisplayPoint(p, width, height, previous.t, true), width, height, t);
      state.observedPeaks = state.observedPeaks.map(remap);
      state.zones = (state.zones || []).map(zone => ({ ...zone, p1: remap(zone.p1), p2: remap(zone.p2) }));
      state.pendingZone = null;
      if (state.rotationCenter) state.rotationCenter = remap(state.rotationCenter);
      beam = remap(beamCenterPosition());
    }
    state.transformedData = LaueFormats.applyDisplayTransform(state.rawData, t);
    state.appliedImageTransform = { raw: state.rawData, t };
    if (beam) {
      state.displayData = state.transformedData;
      setBeamCenterPosition(beam.x, beam.y);
    }
    if (!state.rawIntensityRange) {
      state.rawIntensityRange = LaueFormats.intensityRange(state.transformedData.intensities);
    }
    if (state.instrument.beamX == null) {
      state.instrument.beamX = state.transformedData.width / 2;
      state.instrument.beamY = state.transformedData.height / 2;
    }
    return true;
  }

  function reprocessImage(options) {
    if (!updateTransformedDataFromRaw()) return;
    refreshCorrectedDisplay(options?.rescaleIntensity);
  }

  function scheduleReprocessImage(options) {
    if (reprocessTimer) window.clearTimeout(reprocessTimer);
    reprocessTimer = window.setTimeout(() => {
      reprocessTimer = null;
      reprocessImage(options);
    }, 80);
  }

  function resetCurve() {
    state.display.curvePoints = defaultCurvePoints();
    renderDisplayOnly();
    persistConfig();
  }

  function resetSampleOrientation() {
    document.getElementById("laue-sample-omega").value = 0;
    document.getElementById("laue-sample-chi").value = 0;
    document.getElementById("laue-sample-phi").value = 0;
    updatePredictions();
    persistConfig();
    setStatus("Sample orientation reset to zero.");
  }

  function alignBeamHKL() {
    const hkl = parseHKL(document.getElementById("laue-align-beam-hkl").value);
    const resultEl = document.getElementById("laue-align-beam-result");
    if (!hkl) {
      resultEl.textContent = "Enter a valid HKL triple.";
      return;
    }
    const inst = readInstrument();
    const aligned = LaueMath.alignHKLToBeam(
      readCrystal(),
      hkl,
      { omega: inst.sampleOmega, chi: inst.sampleChi, phi: inst.samplePhi },
      { omega: inst.sampleSignOmega, chi: inst.sampleSignChi, phi: inst.sampleSignPhi }
    );
    document.getElementById("laue-sample-omega").value = aligned.omega.toFixed(4);
    document.getElementById("laue-sample-chi").value = aligned.chi.toFixed(4);
    document.getElementById("laue-sample-phi").value = aligned.phi.toFixed(4);
    updatePredictions();
    persistConfig();
    resultEl.textContent = `Aligned (${hkl.join(" ")}) to beam — dot product ${aligned.alignment.toFixed(5)}.`;
  }

  function updateColorbar() {
    if (!state.displayData || isBlankDetector() || !colorbarCanvas) return;
    const display = readDisplaySettings();
    const { min, max } = displayIntensityLimits();
    const height = Math.max(1, Math.min(720, Math.round(canvasViewport.clientHeight * 0.84)));
    const { exponent, ticks } = LaueFormats.colorbarTicks(min, max, height);
    colorbarColumn.hidden = !ticks.length;
    if (!ticks.length) return;

    const dpr = window.devicePixelRatio || 1;
    colorbarColumn.style.height = `${height}px`;
    colorbarCanvas.width = Math.max(1, Math.round(colorbarCanvas.clientWidth * dpr));
    colorbarCanvas.height = Math.max(1, Math.round(height * dpr));
    LaueFormats.renderColorbar(colorbarCanvas, { ...display, vmin: min, vmax: max });
    colorbarTicks.replaceChildren(...ticks.map(({ fraction, label }) => {
      const tick = document.createElement("span");
      tick.style.top = `${100 * (1 - fraction)}%`;
      tick.textContent = label;
      return tick;
    }));

    const normalized = state.corrections.radialNormalize;
    const title = display.invertIntensity
      ? (normalized ? "Inverted normalized intensity" : "Inverted intensity")
      : (normalized ? "Normalized intensity" : "Intensity");
    colorbarColumn.setAttribute("aria-label", `${title} from ${min} to ${max}`);
    colorbarTitle.textContent = height < 250 ? "Intensity" : title;
    if (exponent) {
      const power = document.createElement("sup");
      power.textContent = String(exponent).replace("-", "−");
      colorbarTitle.append(" (×10", power, ")");
    }
  }

  function formatIntensity(value) {
    if (!Number.isFinite(value)) return "—";
    if (Math.abs(value) >= 1000 || (Math.abs(value) > 0 && Math.abs(value) < 0.01)) {
      return value.toExponential(2);
    }
    return Number(value.toPrecision(4)).toString();
  }

  function computeFitScale() {
    if (!canvasViewport || !canvas.width || !canvas.height) return 1;
    const vw = canvasViewport.clientWidth;
    const vh = canvasViewport.clientHeight;
    if (vw <= 0 || vh <= 0) return 1;
    return Math.min(vw / canvas.width, vh / canvas.height);
  }

  function resetViewToFit() {
    state.view.zoom = 1;
    if (canvas.width && canvas.height) {
      state.view.centerX = canvas.width / 2;
      state.view.centerY = canvas.height / 2;
    } else {
      state.view.centerX = null;
      state.view.centerY = null;
    }
    applyViewTransform();
  }

  function applyViewTransform() {
    if (!canvasInner || !canvas.width || !canvas.height) return;
    const fit = computeFitScale();
    state.view.fitScale = fit;
    const total = fit * state.view.zoom;
    state.view.totalScale = total;

    if (state.view.centerX == null || state.view.centerY == null) {
      state.view.centerX = canvas.width / 2;
      state.view.centerY = canvas.height / 2;
    }

    const vw = canvasViewport ? canvasViewport.clientWidth : canvas.width;
    const vh = canvasViewport ? canvasViewport.clientHeight : canvas.height;
    const tx = vw / 2 - state.view.centerX * total;
    const ty = vh / 2 - state.view.centerY * total;
    state.view.tx = tx;
    state.view.ty = ty;

    canvasInner.style.transform = `translate(${tx}px, ${ty}px) scale(${total})`;
    canvasInner.style.transformOrigin = "0 0";
    if (state.imageData) redraw();
  }

  function viewportPoint(event) {
    const rect = canvasViewport.getBoundingClientRect();
    return {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top
    };
  }

  function viewportToImage(vx, vy) {
    const total = state.view.totalScale || computeFitScale() * state.view.zoom;
    return {
      x: (vx - state.view.tx) / total,
      y: (vy - state.view.ty) / total
    };
  }

  function showZoomRect(x0, y0, x1, y1) {
    if (!zoomRectEl) return;
    const left = Math.min(x0, x1);
    const top = Math.min(y0, y1);
    const width = Math.abs(x1 - x0);
    const height = Math.abs(y1 - y0);
    zoomRectEl.hidden = false;
    zoomRectEl.style.left = `${left}px`;
    zoomRectEl.style.top = `${top}px`;
    zoomRectEl.style.width = `${width}px`;
    zoomRectEl.style.height = `${height}px`;
  }

  function hideZoomRect() {
    if (!zoomRectEl) return;
    zoomRectEl.hidden = true;
  }

  function applyZoomToImageRect(x1, y1, x2, y2) {
    const iw = Math.abs(x2 - x1);
    const ih = Math.abs(y2 - y1);
    if (iw < 3 || ih < 3) return;

    const cx = (x1 + x2) / 2;
    const cy = (y1 + y2) / 2;
    const vw = canvasViewport.clientWidth;
    const vh = canvasViewport.clientHeight;
    const fit = computeFitScale();
    const newTotal = Math.min(vw / iw, vh / ih);
    state.view.zoom = Math.min(8, Math.max(0.25, newTotal / fit));
    state.view.centerX = cx;
    state.view.centerY = cy;
    applyViewTransform();
  }

  function zoomAtPoint(factor, vx, vy) {
    const anchor = viewportToImage(vx, vy);
    state.view.zoom = Math.min(8, Math.max(0.25, state.view.zoom * factor));
    applyViewTransform();
    const after = viewportToImage(vx, vy);
    state.view.centerX += anchor.x - after.x;
    state.view.centerY += anchor.y - after.y;
    applyViewTransform();
  }

  function setZoom(nextZoom) {
    if (!canvasViewport) {
      state.view.zoom = Math.min(8, Math.max(0.25, nextZoom));
      applyViewTransform();
      return;
    }
    const center = { x: canvasViewport.clientWidth / 2, y: canvasViewport.clientHeight / 2 };
    const anchor = viewportToImage(center.x, center.y);
    state.view.zoom = Math.min(8, Math.max(0.25, nextZoom));
    applyViewTransform();
    const after = viewportToImage(center.x, center.y);
    state.view.centerX += anchor.x - after.x;
    state.view.centerY += anchor.y - after.y;
    applyViewTransform();
  }

  async function finishImageLoad(buildStatusMessage, options = {}) {
    const preserveSession = !!options.preserveSession;
    if (!preserveSession) {
      state.rawIntensityRange = null;
      state.appliedImageTransform = null;
      state.observedPeaks = [];
      state.zones = [];
      state.pendingZone = null;
      state.rotationCenter = null;
      state.transform = { rotate90: 0, flipH: false, flipV: false };
      state.instrument.beamX = null;
      state.instrument.beamY = null;
      const meta = state.rawData.meta || {};
      if (meta.detDistanceMm) {
        document.getElementById("laue-det-distance").value = meta.detDistanceMm;
      }
    }
    if (!preserveSession) {
      updateTransformedDataFromRaw();
      applyIntensityRangeFromData();
      refreshCorrectedDisplay();
      resetViewToFit();
      const loaded = state.rawData;
      requestAnimationFrame(() => { if (state.rawData === loaded) resetViewToFit(); });
    } else {
      reprocessImage();
      applyViewTransform();
    }
    if (!state.displayData) {
      throw new Error("Image could not be displayed.");
    }
    setStatus(typeof buildStatusMessage === "function" ? buildStatusMessage() : buildStatusMessage);
    schedulePersistImage();
  }

  async function loadFile(file) {
    showError("");
    setStatus("Loading…");
    try {
      state.rawData = await LaueFormats.loadLaueFile(file);
      state.lastLoadedFileName = file.name || "upload";
      await finishImageLoad(
        () => {
          let msg = `Loaded ${file.name} (${state.displayData.width}×${state.displayData.height}, ${state.rawData.source})`;
          const diag = state.rawData.meta && state.rawData.meta.hs2Diagnostics;
          if (diag) {
            msg += ` — ${diag.fileSize} B, offset ${diag.offset}, ${diag.dtype} ${diag.endianness.slice(0, 2).toUpperCase()}, min/max ${diag.min}/${diag.max}`;
          }
          const nexusPath = state.rawData.meta && state.rawData.meta.nexusPath;
          if (nexusPath) {
            msg += ` — ${nexusPath}`;
          }
          return msg;
        }
      );
    } catch (err) {
      showError(err.message || String(err));
      setStatus("");
    }
  }

  function openImageCacheDb() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error("IndexedDB unavailable"));
        return;
      }
      const req = indexedDB.open(IMAGE_DB_NAME, IMAGE_DB_VERSION);
      req.onerror = () => reject(req.error);
      req.onsuccess = () => resolve(req.result);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(IMAGE_STORE_NAME)) {
          req.result.createObjectStore(IMAGE_STORE_NAME);
        }
      };
    });
  }

  async function persistImageCache() {
    const image = state.rawData;
    if (!image) return;
    const db = await openImageCacheDb();
    if (state.rawData !== image) {
      db.close();
      return;
    }
    const intensities = state.rawData.intensities.slice();
    const record = {
      fileName: state.lastLoadedFileName || "cached-image",
      width: state.rawData.width,
      height: state.rawData.height,
      source: state.rawData.source,
      meta: state.rawData.meta || {},
      intensities: intensities.buffer
    };
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IMAGE_STORE_NAME, "readwrite");
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => reject(tx.error);
      tx.objectStore(IMAGE_STORE_NAME).put(record, IMAGE_CACHE_KEY);
    });
  }

  async function restoreCachedImage() {
    if (!window.indexedDB) return false;
    const db = await openImageCacheDb();
    const record = await new Promise((resolve, reject) => {
      const tx = db.transaction(IMAGE_STORE_NAME, "readonly");
      const req = tx.objectStore(IMAGE_STORE_NAME).get(IMAGE_CACHE_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => {
        db.close();
      };
    });
    if (!record || !record.intensities || !record.width || !record.height) return false;

    const pixelCount = record.width * record.height;
    const intensities = new Float32Array(record.intensities);
    if (intensities.length < pixelCount) return false;

    showError("");
    state.lastLoadedFileName = record.fileName || "cached-image";
    state.rawData = {
      width: record.width,
      height: record.height,
      intensities: pixelCount === intensities.length ? intensities : intensities.subarray(0, pixelCount),
      source: record.source || "cache",
      meta: record.meta || {}
    };
    await finishImageLoad(
      () => `Restored ${state.lastLoadedFileName} (${state.rawData.width}×${state.rawData.height})`,
      { preserveSession: true }
    );
    return true;
  }

  function schedulePersistImage() {
    if (imagePersistTimer) window.clearTimeout(imagePersistTimer);
    imagePersistTimer = window.setTimeout(() => {
      persistImageCache().catch(() => { /* quota or private mode */ });
    }, 400);
  }

  async function deleteImageCache() {
    if (!window.indexedDB) return;
    const db = await openImageCacheDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IMAGE_STORE_NAME, "readwrite");
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => reject(tx.error);
      tx.objectStore(IMAGE_STORE_NAME).delete(IMAGE_CACHE_KEY);
    });
  }

  function isBlankDetector() {
    return !!(state.displayData && state.displayData.blank);
  }

  /** Pixel size of the blank stand-in: the detector's aspect ratio, so mm map to px evenly. */
  function blankDetectorSize() {
    const dw = num("laue-det-width");
    const dh = num("laue-det-height");
    const aspect = dw > 0 && dh > 0 ? dw / dh : 1;
    const long = blankLongSidePx;
    return aspect >= 1
      ? { width: long, height: Math.max(16, Math.round(long / aspect)) }
      : { width: Math.max(16, Math.round(long * aspect)), height: long };
  }

  /** Show a blank detector when no image is loaded so the simulated pattern can still be viewed. */
  function showBlankDetector(keepView = false) {
    const { width, height } = blankDetectorSize();
    state.rawData = null;
    state.transformedData = null;
    state.rawIntensityRange = null;
    state.displayData = { width, height, intensities: new Float32Array(width * height), blank: true };
    state.instrument.beamX = width / 2;
    state.instrument.beamY = height / 2;
    renderDisplayOnly();
    if (keepView) {
      applyViewTransform();
      return;
    }
    resetViewToFit();
    const blank = state.displayData;
    requestAnimationFrame(() => { if (state.displayData === blank) resetViewToFit(); });
  }

  /** Rebuild the blank detector when the detector aspect ratio changes. */
  function syncBlankDetectorShape() {
    if (!isBlankDetector()) return;
    const { width, height } = blankDetectorSize();
    if (width === state.displayData.width && height === state.displayData.height) return;
    showBlankDetector();
  }

  async function clearImage() {
    if (!state.rawData) return;
    if (imagePersistTimer) {
      window.clearTimeout(imagePersistTimer);
      imagePersistTimer = null;
    }
    blankLongSidePx = Math.max(state.rawData.width, state.rawData.height);
    state.lastLoadedFileName = "";
    showError("");
    showBlankDetector();
    updatePredictions();
    persistConfig();
    setStatus(`Image cleared. ${statusEl.textContent}`);
    try {
      await deleteImageCache();
    } catch (_) { /* cache unavailable */ }
  }

  function setDetectorSizeFromImage() {
    if (!state.displayData || isBlankDetector()) {
      setStatus("Load an image first.");
      return;
    }
    syncDetectorSizeFromImage();
    updatePredictions();
    persistConfig();
    setStatus(`Detector size set to ${state.displayData.width} × ${state.displayData.height} px (1 px/mm scale).`);
  }

  function detectorScaleHint(inst, imageSize) {
    if (!imageSize) return "";
    const w = imageSize.width;
    const h = imageSize.height;
    const dw = inst.detWidth;
    const dh = inst.detHeight;
    if (!Number.isFinite(dw) || !Number.isFinite(dh) || dw <= 0 || dh <= 0) return "";
    const tol = 0.05;
    if (Math.abs(dw - w) / w > tol || Math.abs(dh - h) / h > tol) {
      return (
        ` Detector is ${dw} × ${dh} mm over a ${w} × ${h} px image ` +
        `(scale ${(w / dw).toFixed(2)} px/mm). Match detector size to the active area in mm, ` +
        "or use Use image pixel size when 1 px = 1 mm."
      );
    }
    return "";
  }

  let spaceGroupFieldsLink = null;

  function readIntensitySettings() {
    const source = document.getElementById("laue-intensity-source").value;
    const optionalNumber = id => {
      const value = document.getElementById(id).value;
      return value === "" ? null : Number(value);
    };
    state.expectedIntensity = {
      enabled: document.getElementById("laue-show-expected-intensity").checked,
      sourceType: source === "neutron" ? "neutron" : "xray",
      wavelengthMin: optionalNumber("laue-wavelength-min"),
      wavelengthMax: optionalNumber("laue-wavelength-max"),
      minimumPeakOpacity: Number(document.getElementById("laue-minimum-peak-opacity").value) / 100,
      xraySpectrum: document.getElementById("laue-xray-spectrum").value,
      tubeVoltageKv: Number(document.getElementById("laue-tube-voltage").value),
      airWindowAttenuation: document.getElementById("laue-xray-attenuation").checked,
      energyDependent: document.getElementById("laue-xray-dispersion").checked,
      incidentAirCm: optionalNumber("laue-incident-air"),
      beWindowMm: Number(document.getElementById("laue-be-window").value),
      detectorFilmUm: Number(document.getElementById("laue-detector-film").value),
      neutronSpectrum: document.getElementById("laue-neutron-spectrum").value,
      neutronTemperatureK: Number(document.getElementById("laue-neutron-temperature").value)
    };
    return state.expectedIntensity;
  }

  function writeIntensitySettings() {
    const settings = state.expectedIntensity;
    document.getElementById("laue-show-expected-intensity").checked = !!settings.enabled;
    document.getElementById("laue-intensity-source").value = settings.sourceType;
    document.getElementById("laue-wavelength-min").value = settings.wavelengthMin ?? "";
    document.getElementById("laue-wavelength-max").value = settings.wavelengthMax ?? "";
    document.getElementById("laue-minimum-peak-opacity").value = Number((settings.minimumPeakOpacity * 100).toFixed(6));
    document.getElementById("laue-xray-spectrum").value = settings.xraySpectrum;
    document.getElementById("laue-tube-voltage").value = settings.tubeVoltageKv;
    document.getElementById("laue-xray-attenuation").checked = settings.airWindowAttenuation;
    document.getElementById("laue-xray-dispersion").checked = settings.energyDependent;
    document.getElementById("laue-incident-air").value = settings.incidentAirCm ?? "";
    document.getElementById("laue-be-window").value = settings.beWindowMm;
    document.getElementById("laue-detector-film").value = settings.detectorFilmUm;
    document.getElementById("laue-neutron-spectrum").value = settings.neutronSpectrum;
    document.getElementById("laue-neutron-temperature").value = settings.neutronTemperatureK;
  }

  function updateExpectedIntensities(isAllowed) {
    const settings = readIntensitySettings();
    const xray = settings.sourceType === "xray";
    const hasAtoms = state.crystalStructure.atoms.length > 0;
    const checkbox = document.getElementById("laue-show-expected-intensity");
    checkbox.disabled = !hasAtoms;
    if (!hasAtoms) checkbox.checked = settings.enabled = false;
    for (const id of ["laue-intensity-source", "laue-wavelength-min", "laue-wavelength-max", "laue-minimum-peak-opacity",
      "laue-xray-spectrum", "laue-tube-voltage", "laue-neutron-spectrum", "laue-neutron-temperature",
      "laue-xray-attenuation", "laue-xray-dispersion"]) {
      document.getElementById(id).disabled = !hasAtoms || !settings.enabled;
    }
    for (const id of ["laue-incident-air", "laue-be-window", "laue-detector-film"]) {
      document.getElementById(id).disabled = !settings.enabled || !xray || !settings.airWindowAttenuation;
    }
    document.getElementById("laue-xray-spectrum-fields").hidden = !xray;
    document.getElementById("laue-xray-correction-fields").hidden = !xray;
    document.getElementById("laue-attenuation-fields").hidden = !settings.airWindowAttenuation;
    document.getElementById("laue-neutron-spectrum-fields").hidden = xray;
    document.getElementById("laue-tube-voltage-field").hidden = settings.xraySpectrum === "flat";
    document.getElementById("laue-neutron-temperature-field").hidden = settings.neutronSpectrum !== "maxwell";
    document.getElementById("laue-wavelength-max").placeholder = xray ? "6.2" : "8";
    document.getElementById("laue-pred-alpha-label").textContent = settings.enabled ? "Max opacity (%)" : "Opacity (%)";
    const note = document.getElementById("laue-expected-intensity-status");
    state.intensitySpots = [];
    if (!hasAtoms) {
      note.textContent = "Load a CIF to enable intensities.";
      return;
    }
    if (!settings.enabled) {
      note.textContent = `${state.crystalStructure.atoms.length} atom sites loaded.`;
      return;
    }
    try {
      LaueIntensity.markerOpacity(1, settings.minimumPeakOpacity, readOverlaySettings().predAlpha);
      const spectrum = LaueSpectrum.create(settings);
      const band = LaueSpectrum.wavelengthBand(settings, spectrum);
      const crystal = readCrystal();
      const energyDependent = xray && settings.energyDependent;
      const key = JSON.stringify([crystal, settings.sourceType, energyDependent]);
      if (intensityModelCache?.key !== key) {
        intensityModelCache = { key, model: LaueIntensity.createModel(crystal, settings.sourceType, { energyDependent }) };
      }
      const transmission = xray && settings.airWindowAttenuation
        ? LaueXrayCorrections.createTransmission(settings, state.instrument) : null;
      const result = LaueIntensity.calculateSpots(state.predictedPeaks, intensityModelCache.model, band.min, band.max, spectrum, {
        qMin: state.instrument.qMin,
        qMax: state.instrument.qMax,
        isAllowed: isAllowed ?? LaueIntensity.allowedPredicate(crystal),
        transmission
      });
      state.intensitySpots = result.spots;
      const visible = result.spots.filter(spot => spot.onImage && spot.available && spot.intensity > 0).length;
      const missing = result.unavailableSpots ? ` ${result.unavailableSpots} unavailable: missing factors for ${result.missingElements.join(", ")}.` : "";
      const symmetry = crystal.assumedP1 ? " P1 assumed (no CIF symmetry)." : "";
      note.textContent = `${visible} visible spots · ${+band.min.toPrecision(4)}–${+band.max.toPrecision(4)} Å.${missing}${symmetry}`;
    } catch (error) {
      note.textContent = `Expected intensity unavailable: ${error.message}`;
    }
  }

  function updatePredictions(options) {
    if (spaceGroupFieldsLink) spaceGroupFieldsLink.sync();
    if (!state.displayData) return;
    syncBlankDetectorShape();
    state.crystal = readCrystal();
    const inst = readInstrument();
    state.instrument = { ...state.instrument, ...inst };
    const config = buildConfig(state.instrument);
    const imageSize = { width: state.displayData.width, height: state.displayData.height };
    const allowed = allowedPredicateForCrystal(state.crystal);
    try {
      state.predictedPeaks = LaueMath.computePredictedPeaks(
        state.crystal,
        config,
        imageSize,
        allowed
      );
      updateExpectedIntensities(allowed);
      renderPeaksTable();
      const onImage = state.predictedPeaks.filter((p) => p.onImage).length;
      const total = state.predictedPeaks.length;
      const scaleHint = isBlankDetector() ? "" : detectorScaleHint(state.instrument, imageSize);
      if (!total) {
        setStatus(
          "No predicted peaks in Q range (check lattice, space group, sample orientation, and Q min/max)." +
          scaleHint
        );
      } else if (!onImage) {
        setStatus(
          `${total} predicted peaks, none on image.${scaleHint} ` +
          "For backscatter Laue at zero orientation, only high-order reflections may appear far off-screen — " +
          "try Align HKL to direct beam (e.g. 0 0 1 for Si), adjust sample angles, or check transmission vs backscatter."
        );
      } else if (onImage < total) {
        setStatus(
          `${total} predicted peaks, ${onImage} on image (${total - onImage} off-screen).${scaleHint}`
        );
      } else {
        setStatus(`${total} predicted peaks on image.${scaleHint}`);
      }
    } catch (err) {
      state.predictedPeaks = [];
      state.intensitySpots = [];
      setStatus(err.message);
    }
    if (options?.rematch === false) {
      LaueMath.updateAssignmentResiduals(state.crystal, config, imageSize,
        state.predictedPeaks, state.observedPeaks, state.zones);
    } else {
      rematchObservedPeaksIfAny();
      matchZones();
    }
    redraw();
  }

  function matchZones() {
    if (!state.displayData || !state.zones?.length) return;
    const crystal = readCrystal(), config = buildConfig(readInstrument());
    for (const zone of state.zones) {
      try {
        const match = LaueMath.indexZone(crystal, zone, config, state.displayData);
        zone.uvw = match?.uvw || null;
        zone.angleDeg = match?.angleDeg ?? null;
      } catch (_) { zone.uvw = null; zone.angleDeg = null; }
    }
  }

  function renderPeaksTable() {
    if (!peaksTbody) return;
    const rows = state.predictedPeaks
      .filter((p) => p.onImage)
      .sort((a, b) => a.hklSq - b.hklSq)
      .slice(0, 200)
      .map((p) => `
        <tr>
          <td>(${p.h},${p.k},${p.l})</td>
          <td>${p.q.toFixed(3)}</td>
          <td>${Math.round(p.x)}</td>
          <td>${Math.round(p.y)}</td>
        </tr>`)
      .join("");
    peaksTbody.innerHTML = rows || '<tr><td colspan="4">No peaks in range.</td></tr>';
  }

  // Older sessions and newly detected observations are active by default.
  function isActive(item) {
    return item.active !== false;
  }

  function renderObservations() {
    const peaks = state.observedPeaks, zones = state.zones;
    const total = peaks.length + zones.length;
    const count = peaks.filter(isActive).length + zones.filter(isActive).length;
    const summary = `${count} / ${total} active`;
    if (observationCount.textContent !== summary) observationCount.textContent = summary;
    if (!observationList.open) return;
    document.getElementById("laue-observations-empty").hidden = total > 0;
    observationRows.closest("table").hidden = !total;
    const position = p => `(${Number(p.x).toFixed(1)}, ${Number(p.y).toFixed(1)})`;
    // Keep the same controls in place across rematches to preserve focus and scroll.
    while (observationRows.rows.length > total) observationRows.deleteRow(-1);
    for (let i = 0; i < total; i++) {
      const zone = i >= peaks.length;
      const index = zone ? i - peaks.length : i;
      const item = zone ? zones[index] : peaks[index];
      const name = `${zone ? "Zone" : "Peak"} ${index + 1}`;
      const indices = zone ? item.uvw && `[${item.uvw.join(" ")}]`
        : item.matchedH != null && `(${item.matchedH} ${item.matchedK} ${item.matchedL})`;
      const delta = zone ? item.angleDeg : item.matchDist;
      const residual = indices && Number.isFinite(delta) ? delta.toFixed(2) + (zone ? "°" : " px") : "—";
      const coords = zone ? `${position(item.p1)} → ${position(item.p2)}` : position(item);
      const columns = [name, indices || "Unindexed", residual, coords];
      let row = observationRows.rows[i];
      if (!row) {
        row = observationRows.insertRow();
        const input = document.createElement("input");
        input.type = "checkbox";
        row.insertCell().append(input);
        columns.forEach(() => row.insertCell());
      }
      const checkbox = row.cells[0].firstElementChild;
      if (checkbox.checked !== isActive(item)) checkbox.checked = isActive(item);
      if (row.cells[1].textContent !== name) checkbox.setAttribute("aria-label", `Use ${name} in refinement`);
      columns.forEach((value, j) => {
        if (row.cells[j + 1].textContent !== value) row.cells[j + 1].textContent = value;
      });
    }
  }

  function viewTotalScale() {
    return state.view.totalScale || computeFitScale() * state.view.zoom || 1;
  }

  /** Convert desired on-screen pixels to canvas/image units (for hit testing). */
  function screenPxToCanvas(px) {
    return px / viewTotalScale();
  }

  function imageToViewport(ix, iy) {
    const total = viewTotalScale();
    return {
      x: ix * total + (state.view.tx ?? 0),
      y: iy * total + (state.view.ty ?? 0)
    };
  }

  function syncOverlayCanvas() {
    if (!overlayCanvas || !overlayCtx || !canvasViewport) return;
    const dpr = window.devicePixelRatio || 1;
    const w = canvasViewport.clientWidth;
    const h = canvasViewport.clientHeight;
    if (w <= 0 || h <= 0) return;
    const bw = Math.max(1, Math.round(w * dpr));
    const bh = Math.max(1, Math.round(h * dpr));
    if (overlayCanvas.width !== bw || overlayCanvas.height !== bh) {
      overlayCanvas.width = bw;
      overlayCanvas.height = bh;
    }
    overlayCanvas.style.width = `${w}px`;
    overlayCanvas.style.height = `${h}px`;
    overlayCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function hexToRgb(hex) {
    const h = (hex || "#000000").replace("#", "");
    if (h.length !== 6) return [0, 0, 0];
    return [
      parseInt(h.slice(0, 2), 16),
      parseInt(h.slice(2, 4), 16),
      parseInt(h.slice(4, 6), 16)
    ];
  }

  function setOverlayStroke(ctx2d, hex, alpha) {
    const [r, g, b] = hexToRgb(hex);
    ctx2d.globalAlpha = alpha;
    ctx2d.strokeStyle = `rgb(${r}, ${g}, ${b})`;
  }

  function formatPeakIndexLabel(h, k, l) {
    return `${h}${k}${l}`;
  }

  function drawPeakIndexLabel(ctx2d, pos, h, k, l, alpha) {
    const text = formatPeakIndexLabel(h, k, l);
    const textX = pos.x + 6;
    const textY = pos.y + 12;
    const fontSize = 11;
    const padX = 3;
    const padY = 2;

    ctx2d.font = `${fontSize}px sans-serif`;
    const textWidth = ctx2d.measureText(text).width;
    const boxX = textX - padX;
    const boxY = textY - fontSize - padY;
    const boxW = textWidth + padX * 2;
    const boxH = fontSize + padY * 2;

    ctx2d.globalAlpha = 0.5;
    ctx2d.fillStyle = "rgb(0, 0, 0)";
    ctx2d.fillRect(boxX, boxY, boxW, boxH);

    setOverlayFill(ctx2d, "#ffffff", alpha);
    ctx2d.fillText(text, textX, textY);
  }

  function setOverlayFill(ctx2d, hex, alpha) {
    const [r, g, b] = hexToRgb(hex);
    ctx2d.globalAlpha = alpha;
    ctx2d.fillStyle = `rgb(${r}, ${g}, ${b})`;
  }

  function clientToImage(event) {
    const rect = canvas.getBoundingClientRect();
    const sx = canvas.width / Math.max(rect.width, 1);
    const sy = canvas.height / Math.max(rect.height, 1);
    return {
      x: (event.clientX - rect.left) * sx,
      y: (event.clientY - rect.top) * sy
    };
  }

  function redrawOverlays() {
    if (!overlayCanvas || !overlayCtx || !canvasViewport) return;
    syncOverlayCanvas();
    const w = canvasViewport.clientWidth;
    const h = canvasViewport.clientHeight;
    overlayCtx.clearRect(0, 0, w, h);
    if (!state.displayData) return;

    const overlay = readOverlaySettings();
    const total = viewTotalScale();
    const beam = beamCenterPosition();
    const beamVp = imageToViewport(beam.x, beam.y);
    const beamR = state.instrument.beamRadius;

    if (overlay.showZones !== false && (state.zones?.length || state.pendingZone)) drawZoneOverlays();

    if (overlay.showBeamCenter) {
      overlayCtx.globalAlpha = 1;
      overlayCtx.strokeStyle = "rgb(255, 220, 0)";
      overlayCtx.lineWidth = 1;
      overlayCtx.beginPath();
      overlayCtx.arc(beamVp.x, beamVp.y, beamR * total, 0, Math.PI * 2);
      overlayCtx.stroke();
      overlayCtx.fillStyle = "rgb(255, 220, 0)";
      overlayCtx.beginPath();
      overlayCtx.arc(beamVp.x, beamVp.y, 4, 0, Math.PI * 2);
      overlayCtx.fill();
      if (state.mode === "beam-center") {
        overlayCtx.fillStyle = "rgb(255, 120, 0)";
        overlayCtx.beginPath();
        overlayCtx.arc(beamVp.x + beamR * total, beamVp.y, 5, 0, Math.PI * 2);
        overlayCtx.fill();
      }
    }

    if (overlay.showPredictedPeaks) {
      const predA = overlay.predAlpha ?? 0.8;
      setOverlayStroke(overlayCtx, overlay.predColor, predA);
      overlayCtx.lineWidth = overlay.predLineWidth ?? 2;
      const intensity = state.expectedIntensity.enabled;
      const insideBeamCircle = p => Math.hypot(p.x - beam.x, p.y - beam.y) <= beamR;
      // Normalize the display outside the beam circle. Use image coordinates
      // so zoom, pan and hiding the guide have no effect on the intensity scale.
      const maxOutsideBeam = intensity ? state.intensitySpots.reduce((max, p) => {
        return p.onImage && p.available && !insideBeamCircle(p) ? Math.max(max, p.intensity) : max;
      }, 0) : 0;
      for (const p of intensity ? state.intensitySpots : state.predictedPeaks) {
        if (!p.onImage) continue;
        if (intensity && (!p.available || !(p.intensity > 0))) continue;
        const pos = imageToViewport(p.x, p.y);
        const inBeam = intensity && insideBeamCircle(p);
        let alpha = predA;
        if (intensity && !inBeam) {
          try {
            alpha = LaueIntensity.markerOpacity(p.intensity / maxOutsideBeam, state.expectedIntensity.minimumPeakOpacity, predA);
          } catch (_) { continue; } // A transient invalid opacity edit is reported by the controls.
        }
        if (alpha <= 0) continue;
        overlayCtx.beginPath();
        const radius = inBeam ? Math.min(6, overlay.predRadius) : overlay.predRadius;
        overlayCtx.arc(pos.x, pos.y, radius, 0, Math.PI * 2);
        if (intensity) {
          setOverlayFill(overlayCtx, overlay.predColor, alpha);
          overlayCtx.fill();
        } else overlayCtx.stroke();
        if (overlay.showPredictedLabels && !inBeam) {
          drawPeakIndexLabel(overlayCtx, pos, p.h, p.k, p.l, alpha);
        }
      }
    }

    if (overlay.showObservedPeaks) {
      const obsA = overlay.obsAlpha ?? overlay.observedAlpha ?? 0.8;
      setOverlayStroke(overlayCtx, overlay.obsColor || "#8b0000", obsA);
      overlayCtx.lineWidth = overlay.obsLineWidth ?? 2;
      for (const p of state.observedPeaks) {
        const pos = imageToViewport(p.x, p.y);
        if (!isActive(p)) overlayCtx.setLineDash([3, 3]);
        overlayCtx.beginPath();
        overlayCtx.arc(pos.x, pos.y, overlay.obsRadius ?? 5, 0, Math.PI * 2);
        overlayCtx.stroke();
        if (!isActive(p)) overlayCtx.setLineDash([]);
        if (overlay.showObservedLabels && p.matchedH != null) {
          drawPeakIndexLabel(overlayCtx, pos, p.matchedH, p.matchedK, p.matchedL, obsA);
        }
      }
    }

    if (state.highlightedRow) {
      const i = state.highlightedRow.sectionRowIndex;
      const peak = state.observedPeaks[i], zone = state.zones[i - state.observedPeaks.length];
      const points = peak && overlay.showObservedPeaks ? [peak]
        : zone && overlay.showZones ? [zone.p1, zone.p2] : [];
      overlayCtx.save();
      overlayCtx.globalAlpha = 1;
      for (const point of points) {
        const pos = imageToViewport(point.x, point.y);
        overlayCtx.beginPath();
        overlayCtx.arc(pos.x, pos.y, (peak ? overlay.obsRadius : 4) + 5, 0, 2 * Math.PI);
        overlayCtx.strokeStyle = "#142537";
        overlayCtx.lineWidth = 4;
        overlayCtx.stroke();
        overlayCtx.strokeStyle = "#39eaff";
        overlayCtx.lineWidth = 2;
        overlayCtx.stroke();
      }
      overlayCtx.restore();
    }

    if (overlay.showBeamCenter && (state.rotationCenter || state.mode === "rotate-pattern" || state.mode === "move-rotation-center")) {
      const center = rotationCenterPosition();
      const pos = imageToViewport(center.x, center.y);
      overlayCtx.globalAlpha = 1;
      overlayCtx.lineWidth = 2;
      overlayCtx.strokeStyle = "#162f3a";
      overlayCtx.fillStyle = "#00d5ff";
      overlayCtx.beginPath();
      overlayCtx.arc(pos.x, pos.y, 6, 0, Math.PI * 2);
      overlayCtx.fill();
      overlayCtx.stroke();
      overlayCtx.strokeStyle = "#ffffff";
      overlayCtx.beginPath();
      overlayCtx.arc(pos.x, pos.y, 9, 0, Math.PI * 2);
      overlayCtx.stroke();
      if (state.mode === "move-rotation-center") {
        overlayCtx.font = "12px sans-serif";
        overlayCtx.fillStyle = "rgba(0, 0, 0, 0.75)";
        overlayCtx.fillRect(pos.x + 13, pos.y - 22, 96, 19);
        overlayCtx.fillStyle = "#ffffff";
        overlayCtx.fillText("Rotation center", pos.x + 17, pos.y - 8);
      }
    }

    overlayCtx.globalAlpha = 1;
  }

  function redraw() {
    renderObservations();
    if (!state.imageData) return;
    ctx.putImageData(state.imageData, 0, 0);
    redrawOverlays();
  }

  function formatAxisIntensity(value) {
    if (!Number.isFinite(value)) return "—";
    const abs = Math.abs(value);
    if (abs >= 10000 || (abs > 0 && abs < 0.001)) return value.toExponential(1);
    if (abs >= 1000) return value.toFixed(0);
    if (abs >= 10) return value.toFixed(1);
    return value.toPrecision(3);
  }

  function curveIntensityRange() {
    const display = state.display;
    if (display.vmin != null && display.vmax != null) {
      return { min: display.vmin, max: display.vmax };
    }
    if (state.displayData) {
      const range = LaueFormats.intensityRange(state.displayData.intensities);
      return {
        min: display.vmin ?? range.min ?? 0,
        max: display.vmax ?? range.max ?? 1
      };
    }
    return {
      min: display.vmin ?? 0,
      max: display.vmax ?? 1
    };
  }

  function intensityAtNorm(t, minI, maxI) {
    return minI + t * (maxI - minI);
  }

  const CURVE_LOGICAL_WIDTH = 380;
  const CURVE_LOGICAL_HEIGHT = 210;
  const CURVE_DARK_BLUE = "#1e3a8a";

  function prepareCurveCanvas() {
    const w = CURVE_LOGICAL_WIDTH;
    const h = CURVE_LOGICAL_HEIGHT;
    const dpr = window.devicePixelRatio || 1;
    const bw = Math.round(w * dpr);
    const bh = Math.round(h * dpr);
    if (curveCanvas.width !== bw || curveCanvas.height !== bh) {
      curveCanvas.width = bw;
      curveCanvas.height = bh;
    }
    curveCanvas.style.width = `${w}px`;
    curveCanvas.style.height = `${h}px`;
    curveCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    curveCtx.imageSmoothingEnabled = true;
    curveCtx.imageSmoothingQuality = "high";
    return { w, h };
  }

  function curvePlotArea(w, h, leftPad) {
    const left = leftPad ?? 44;
    const top = 10;
    const right = 12;
    const bottom = 28;
    return {
      left,
      top,
      right,
      bottom,
      width: w - left - right,
      height: h - top - bottom
    };
  }

  function curvePlotLeftPad(minI, maxI) {
    const samples = [0, 0.5, 1].map((t) => formatAxisIntensity(intensityAtNorm(t, minI, maxI)));
    const maxLen = Math.max(...samples.map((s) => s.length));
    return Math.max(44, maxLen * 6.5 + 14);
  }

  function curveToPx(pt, plot) {
    return {
      x: plot.left + pt.x * plot.width,
      y: plot.top + (1 - pt.y) * plot.height
    };
  }

  function drawCurveEditor() {
    const { w, h } = prepareCurveCanvas();
    const { min: minI, max: maxI } = curveIntensityRange();
    const plot = curvePlotArea(w, h, curvePlotLeftPad(minI, maxI));
    const axisColor = "#94a3b8";
    const textColor = "#334155";
    const tickFracs = [0, 0.25, 0.5, 0.75, 1];

    curveCtx.fillStyle = "#ffffff";
    curveCtx.fillRect(0, 0, w, h);

    curveCtx.strokeStyle = axisColor;
    curveCtx.lineWidth = 1;
    curveCtx.beginPath();
    curveCtx.moveTo(plot.left, plot.top + plot.height + 0.5);
    curveCtx.lineTo(plot.left + plot.width, plot.top + plot.height + 0.5);
    curveCtx.moveTo(plot.left + 0.5, plot.top);
    curveCtx.lineTo(plot.left + 0.5, plot.top + plot.height);
    curveCtx.stroke();

    curveCtx.fillStyle = textColor;
    curveCtx.font = "10px system-ui, sans-serif";
    curveCtx.textAlign = "center";
    curveCtx.textBaseline = "top";
    for (const tick of tickFracs) {
      const x = plot.left + tick * plot.width;
      curveCtx.beginPath();
      curveCtx.moveTo(x, plot.top + plot.height);
      curveCtx.lineTo(x, plot.top + plot.height + 4);
      curveCtx.stroke();
      curveCtx.fillText(formatAxisIntensity(intensityAtNorm(tick, minI, maxI)), x, plot.top + plot.height + 6);
    }
    curveCtx.fillText("Input intensity", plot.left + plot.width / 2, h - 11);

    curveCtx.textAlign = "right";
    curveCtx.textBaseline = "middle";
    for (const tick of tickFracs) {
      const y = plot.top + (1 - tick) * plot.height;
      curveCtx.beginPath();
      curveCtx.moveTo(plot.left - 4, y);
      curveCtx.lineTo(plot.left, y);
      curveCtx.stroke();
      curveCtx.fillText(formatAxisIntensity(intensityAtNorm(tick, minI, maxI)), plot.left - 6, y);
    }
    curveCtx.save();
    curveCtx.translate(14, plot.top + plot.height / 2);
    curveCtx.rotate(-Math.PI / 2);
    curveCtx.textAlign = "center";
    curveCtx.textBaseline = "bottom";
    curveCtx.fillText("Output intensity", 0, 0);
    curveCtx.restore();

    const pts = [...state.display.curvePoints].sort((a, b) => a.x - b.x);
    const steps = Math.max(240, Math.round(plot.width * 3));
    curveCtx.strokeStyle = CURVE_DARK_BLUE;
    curveCtx.lineWidth = 2;
    curveCtx.lineJoin = "round";
    curveCtx.lineCap = "round";
    curveCtx.beginPath();
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const y = LaueFormats.evaluateCurve(pts, t);
      const x = plot.left + t * plot.width;
      const py = plot.top + (1 - y) * plot.height;
      if (i === 0) curveCtx.moveTo(x, py);
      else curveCtx.lineTo(x, py);
    }
    curveCtx.stroke();

    for (const pt of pts) {
      const px = curveToPx(pt, plot);
      curveCtx.fillStyle = CURVE_DARK_BLUE;
      curveCtx.beginPath();
      curveCtx.arc(px.x, px.y, 4.5, 0, Math.PI * 2);
      curveCtx.fill();
      curveCtx.strokeStyle = "#ffffff";
      curveCtx.lineWidth = 1.5;
      curveCtx.stroke();
    }
  }

  function canvasPointFromEvent(event) {
    const rect = curveCanvas.getBoundingClientRect();
    const w = CURVE_LOGICAL_WIDTH;
    const h = CURVE_LOGICAL_HEIGHT;
    return {
      x: (event.clientX - rect.left) * (w / Math.max(rect.width, 1)),
      y: (event.clientY - rect.top) * (h / Math.max(rect.height, 1))
    };
  }

  function curvePointFromEvent(event) {
    const { w, h } = prepareCurveCanvas();
    const { min: minI, max: maxI } = curveIntensityRange();
    const plot = curvePlotArea(w, h, curvePlotLeftPad(minI, maxI));
    const cpos = canvasPointFromEvent(event);
    const x = (cpos.x - plot.left) / plot.width;
    const y = 1 - (cpos.y - plot.top) / plot.height;
    return { x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) };
  }

  function hitCurvePoint(event, radius = 10) {
    const { w, h } = prepareCurveCanvas();
    const { min: minI, max: maxI } = curveIntensityRange();
    const plot = curvePlotArea(w, h, curvePlotLeftPad(minI, maxI));
    const cpos = canvasPointFromEvent(event);
    for (let i = 0; i < state.display.curvePoints.length; i += 1) {
      const px = curveToPx(state.display.curvePoints[i], plot);
      if ((px.x - cpos.x) ** 2 + (px.y - cpos.y) ** 2 < radius * radius) return i;
    }
    return -1;
  }

  function saveConfigToObject() {
    return {
      crystal: readCrystal(),
      crystalMeta: { ...state.crystalMeta },
      expectedIntensity: readIntensitySettings(),
      instrument: readInstrument(),
      transform: state.transform,
      display: readDisplaySettings(),
      refinement: readRefinementSettings(),
      alignBeamHKL: document.getElementById("laue-align-beam-hkl").value,
      identifyTolerance: document.getElementById("laue-identify-tolerance").value,
      idealOrientation: {
        beam: document.getElementById("laue-target-beam-hkl").value,
        horizontal: document.getElementById("laue-target-horiz-hkl").value
      },
      corrections: readCorrections(),
      overlay: readOverlaySettings(),
      view: state.view,
      rotationCenter: state.rotationCenter,
      zones: (state.zones || []).map(({ p1, p2, uvw, angleDeg, active }) => ({
        p1: { ...p1 }, p2: { ...p2 }, uvw: uvw?.slice() || null, angleDeg, active: active !== false
      })),
      observedPeaks: state.observedPeaks.map(({ x, y, matchedH, matchedK, matchedL, matchDist, active, manual }) => ({
        x, y, matchedH, matchedK, matchedL, matchDist, active: active !== false, manual: !!manual
      }))
    };
  }

  function loadConfigFromObject(obj, { deferRender = false } = {}) {
    if (!obj) return;
    if (typeof obj.alignBeamHKL === "string") document.getElementById("laue-align-beam-hkl").value = obj.alignBeamHKL;
    if (typeof obj.identifyTolerance === "string") document.getElementById("laue-identify-tolerance").value = obj.identifyTolerance;
    if (obj.refinement) {
      const ids = ["omega", "chi", "phi", "distance", "offset-x", "offset-y", "det-omega", "det-chi"];
      REFINE_PARAM_KEYS.forEach((key, i) => {
        if (obj.refinement.flags?.[key] != null) document.getElementById(`laue-refine-${ids[i]}`).checked = !!obj.refinement.flags[key];
      });
      if (obj.refinement.robust != null) document.getElementById("laue-refine-robust").checked = !!obj.refinement.robust;
      if (Number.isFinite(obj.refinement.outlierScalePx) && obj.refinement.outlierScalePx > 0) document.getElementById("laue-refine-outlier-scale").value = obj.refinement.outlierScalePx;
    }
    if (obj.idealOrientation) {
      if (typeof obj.idealOrientation.beam === "string") document.getElementById("laue-target-beam-hkl").value = obj.idealOrientation.beam;
      if (typeof obj.idealOrientation.horizontal === "string") document.getElementById("laue-target-horiz-hkl").value = obj.idealOrientation.horizontal;
    }
    if (obj.crystal) {
      state.crystalStructure = {
        atoms: Array.isArray(obj.crystal.atoms) ? obj.crystal.atoms : [],
        symmetryOperations: Array.isArray(obj.crystal.symmetryOperations) ? obj.crystal.symmetryOperations : [],
        spaceGroupSetting: obj.crystal.spaceGroupSetting || "",
        assumedP1: !!obj.crystal.assumedP1,
        incompleteAtomSites: obj.crystal.incompleteAtomSites || [],
        incompleteSymmetryOperations: !!obj.crystal.incompleteSymmetryOperations
      };
      for (const key of ["a", "b", "c", "alpha", "beta", "gamma", "spaceGroup"]) {
        const val = obj.crystal[key];
        const el = document.getElementById(`laue-${key === "spaceGroup" ? "spacegroup" : key}`);
        if (el && val != null) el.value = val;
      }
    }
    if (obj.crystalMeta) {
      setCrystalMeta(obj.crystalMeta);
    } else if (obj.crystal) {
      setCrystalMeta({
        presetId: obj.crystal.presetId,
        structureModel: obj.crystal.structureModel,
        chemicalFormula: obj.crystal.chemicalFormula
      });
    }
    // Radius-based legacy configs retain their shared radius and maximum
    // opacity; the obsolete minimum radius no longer affects rendering.
    const legacyMaxOpacity = obj.overlay?.predAlpha ?? state.overlay?.predAlpha ?? .8;
    state.expectedIntensity = { ...INTENSITY_DEFAULTS,
      minimumPeakOpacity: Math.max(0, Math.min(.1, legacyMaxOpacity)), ...obj.expectedIntensity };
    if (state.expectedIntensity.sourceType !== "neutron") state.expectedIntensity.sourceType = "xray";
    if (state.expectedIntensity.xraySpectrum === "cu-lines") state.expectedIntensity.xraySpectrum = "w-lines";
    if (state.expectedIntensity.xraySpectrum === "cu-continuum") state.expectedIntensity.xraySpectrum = "w-continuum";
    writeIntensitySettings();
    if (obj.instrument) {
      writeInstrumentToForm(migrateInstrumentConfig(obj.instrument));
      normalizeBeamStorage();
      state.refinementUndo = null;
      setRefinementUndoAvailable(false);
    }
    if (obj.transform) state.transform = { ...obj.transform };
    if (obj.transform || obj.observedPeaks) state.appliedImageTransform = null;
    if (obj.display) {
      state.display = { ...state.display, ...obj.display };
      ensureCurveEndpoints();
    }
    if (obj.corrections) {
      state.corrections = { ...state.corrections, ...obj.corrections };
      writeCorrectionsToForm(state.corrections);
    }
    if (obj.overlay) {
      state.overlay = { ...state.overlay, showZones: true, ...obj.overlay };
      if (obj.overlay.observedAlpha != null && obj.overlay.obsAlpha == null) {
        state.overlay.obsAlpha = obj.overlay.observedAlpha;
      }
    }
    if (obj.observedPeaks) state.observedPeaks = obj.observedPeaks.map((p, i) => ({ ...p, id: i }));
    state.zones = (Array.isArray(obj.zones) ? obj.zones : []).filter(zone =>
      [zone?.p1?.x, zone?.p1?.y, zone?.p2?.x, zone?.p2?.y].every(Number.isFinite))
      .map(zone => ({
        p1: { ...zone.p1 }, p2: { ...zone.p2 }, active: isActive(zone), angleDeg: zone.angleDeg,
        uvw: Array.isArray(zone.uvw) && zone.uvw.length === 3 && zone.uvw.every(Number.isInteger) &&
          zone.uvw.some(v => v !== 0) ? zone.uvw.slice() : null
      }));
    state.pendingZone = null;
    if (obj.view) state.view = { ...state.view, ...obj.view };
    state.rotationCenter = obj.rotationCenter &&
      Number.isFinite(obj.rotationCenter.x) && Number.isFinite(obj.rotationCenter.y)
      ? { x: obj.rotationCenter.x, y: obj.rotationCenter.y } : null;
    document.getElementById("laue-colormap").value = state.display.colormap || "gray";
    document.getElementById("laue-vmin").value = state.display.vmin ?? 0;
    document.getElementById("laue-vmax").value = state.display.vmax ?? "";
    document.getElementById("laue-reverse-colormap").checked = state.display.reverseColormap !== false;
    document.getElementById("laue-invert-intensity").checked = !!state.display.invertIntensity;
    writeOverlaySettingsToForm(state.overlay);
    if (spaceGroupFieldsLink) spaceGroupFieldsLink.sync();
    if (deferRender) return;
    if (state.rawData) reprocessImage();
    else if (isBlankDetector()) updatePredictions();
    else applyViewTransform();
    drawCurveEditor();
  }

  // A pending CIF, cached image or detector read must not overwrite a project.
  async function trackImport(promise) {
    pendingImports++;
    try { await promise; } finally { pendingImports--; }
  }

  function snapshotProject() {
    // Keep full measurement records (including shape statistics and fixed
    // assignments). The lightweight settings cache stores only a subset.
    const config = saveConfigToObject();
    config.observedPeaks = state.observedPeaks;
    config.zones = state.zones;
    const results = state.orientationResults;
    return {
      config,
      rawData: state.rawData,
      session: {
        fileName: state.lastLoadedFileName,
        blankLongSidePx,
        preset: document.getElementById("crystal-preset").value,
        cifStatus: document.getElementById("cif-status").textContent,
        openSections: Array.from(projectSections).filter(section => section.open).map(section => section.id),
        mode: state.mode,
        pendingZone: state.pendingZone,
        refinementUndo: state.refinementUndo,
        refineResult: refineResult.textContent,
        idealResult: idealResult.textContent,
        alignResult: document.getElementById("laue-align-beam-result").textContent,
        orientations: results && identificationIsCurrent(results.inputs) ? results.result : null,
        selectedOrientation: results?.selected
      }
    };
  }

  function applyProject({ rawData, config, session }) {
    window.clearTimeout(reprocessTimer);
    reprocessTimer = null;
    blankLongSidePx = session.blankLongSidePx;
    // Detach the old detector first. Its dimensions must never be used to
    // normalize beam coordinates or transform the incoming measurements.
    state.highlightedRow = null;
    state.displayData = state.transformedData = state.rawIntensityRange = null;
    state.rawData = rawData;
    state.lastLoadedFileName = session.fileName;
    for (const section of projectSections) section.open = session.openSections.includes(section.id);
    loadConfigFromObject(config, { deferRender: true });
    document.getElementById("crystal-preset").value = session.preset;
    const cifStatus = document.getElementById("cif-status");
    cifStatus.textContent = session.cifStatus;
    cifStatus.classList.remove("tool-cif-status-error");
    showError("");
    state.refinementUndo = session.refinementUndo
      ? Object.fromEntries(REFINE_PARAM_KEYS.map(key => [key, session.refinementUndo[key]])) : null;
    setRefinementUndoAvailable(!!state.refinementUndo);
    refineResult.textContent = session.refineResult;
    idealResult.textContent = session.idealResult;
    document.getElementById("laue-align-beam-result").textContent = session.alignResult;
    if (rawData) {
      updateTransformedDataFromRaw();
      refreshCorrectedDisplay(false, { rematch: false });
    } else {
      showBlankDetector(true);
      updatePredictions({ rematch: false });
    }
    setMode(modeButtons.some(button => button.dataset.mode === session.mode) ? session.mode : "view");
    if (state.mode === "add-zone" && session.pendingZone) {
      state.pendingZone = session.pendingZone;
      redrawOverlays();
      setStatus("Click a second point on the zone; Esc cancels.");
    }
    state.orientationResults = null;
    identifyList.replaceChildren();
    identifyStatus.textContent = "";
    if (session.orientations) showOrientationCandidates(session.orientations, identificationInputs(), session.selectedOrientation);
  }

  function projectReady() {
    if (pendingImports || state.refinementRun || state.identificationRun) {
      projectStatus.textContent = "Wait for the current import, search or fit to finish.";
      return false;
    }
    return true;
  }

  function saveProject() {
    if (!projectReady()) return;
    try {
      const file = LaueProject.encode(snapshotProject());
      const link = document.createElement("a");
      link.href = URL.createObjectURL(file);
      link.download = (state.lastLoadedFileName.replace(/\.[^.]+$/, "") || "laue-project") + ".laue";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      projectStatus.textContent = `Saved ${link.download}.`;
    } catch (error) {
      projectStatus.textContent = `Could not save project. ${error.message}`;
    }
  }

  async function loadProject(file) {
    if (!projectReady()) return;
    const layout = document.querySelector(".laue-layout");
    layout.inert = true;
    projectStatus.textContent = "Loading project…";
    try {
      const project = await LaueProject.decode(file);
      const previous = snapshotProject();
      try {
        applyProject(project);
      } catch (error) {
        applyProject(previous);
        throw error;
      }
      persistConfig();
      if (!project.rawData) await deleteImageCache().catch(() => {});
      projectStatus.textContent = `Loaded ${file.name}.`;
    } catch (error) {
      projectStatus.textContent = `Could not load project. ${error.message}`;
    } finally {
      layout.inert = false;
    }
  }

  function persistConfig() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(saveConfigToObject()));
    } catch (_) { /* quota */ }
    schedulePersistImage();
  }

  function restoreConfig() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) loadConfigFromObject(JSON.parse(raw));
    } catch (_) { /* ignore */ }
  }

  function syncDetectionControls() {
    const local = document.getElementById("laue-detection-mode").value === "adaptive";
    document.getElementById("laue-significance-field").hidden = !local;
    document.getElementById("laue-threshold-field").hidden = local;
    document.getElementById("laue-peak-radius-label").textContent = local ? "Spot radius (px)" : "Min. peak radius (px)";
    document.getElementById("laue-local-hint").hidden = !local;
    document.getElementById("laue-fixed-hint").hidden = local;
  }

  function mergeDetections(previous, detected, radius) {
    // Respect explicit additions and manual drags. Carry exclusions over to
    // nearby re-detections without transferring them to unrelated spots.
    const manual = previous.filter(p => p.manual);
    const excluded = previous.filter(p => !p.manual && p.active === false);
    const result = manual.slice();
    for (const peak of detected) {
      const nearby = p => Math.hypot(p.x - peak.x, p.y - peak.y) <= Math.max(1, radius / 2);
      if (manual.some(nearby)) continue;
      result.push({ ...peak, active: !excluded.some(nearby) });
    }
    return result.map((p, id) => ({ ...p, id }));
  }

  function runAutoDetect() {
    if (!state.displayData) return;
    if (isBlankDetector()) {
      setStatus("Load an image first.");
      return;
    }
    const inst = readInstrument();
    const local = inst.peakDetectionMode === "adaptive";
    if (!Number.isInteger(inst.peakMinRadius) || inst.peakMinRadius < 1 ||
        2 * inst.peakMinRadius >= Math.min(state.displayData.width, state.displayData.height)) {
      setStatus("Enter a positive whole-pixel radius less than half the shorter image side.");
      return;
    }
    if (local ? inst.peakSignificance < 1 : !document.getElementById("laue-peak-threshold").value) {
      setStatus(local ? "Enter a signal-to-noise cutoff of at least 1." : "Enter an intensity threshold.");
      return;
    }
    const display = readDisplaySettings();
    const range = LaueFormats.intensityRange(state.displayData.intensities);
    const maxI = display.vmax ?? range.max;
    const minI = display.vmin ?? range.min;
    const intensities = LaueFormats.getEffectiveIntensities(
      state.displayData.intensities,
      minI,
      maxI,
      display.invertIntensity
    );
    const beam = beamCenterPosition();
    const detected = LaueMath.autoDetectPeaks(
      intensities,
      state.displayData.width,
      state.displayData.height,
      inst.peakThreshold,
      inst.peakMinRadius,
      {
        beamX: beam.x,
        beamY: beam.y,
        mode: inst.peakDetectionMode,
        significance: inst.peakSignificance
      }
    );
    state.observedPeaks = mergeDetections(state.observedPeaks, detected, inst.peakMinRadius);
    const message = matchPeaks();
    redraw();
    persistConfig();
    const hint = local ? "Try a lower signal-to-noise cutoff or a different spot radius."
      : "Try a lower threshold or local background detection.";
    setStatus(`Detected ${detected.length} peaks. ${message}` + (detected.length ? "" : " " + hint));
  }

  const REFINE_PARAM_KEYS = [
    "sampleOmega", "sampleChi", "samplePhi",
    "detDistance", "detOffsetX", "detOffsetY",
    "detOmega", "detChi"
  ];

  function matchRadiusPx() {
    return Math.max(0, num("laue-match-radius"));
  }

  function countMatchedPeaks(peaks) {
    return peaks.filter((p) => p.matchedH != null).length;
  }

  function countRefinementParameters(flags) {
    return REFINE_PARAM_KEYS.filter((key) => flags[key]).length;
  }

  function minMatchedPeaksForRefinement(flags) {
    const nParams = countRefinementParameters(flags);
    return nParams > 0 ? Math.floor(nParams / 2) + 1 : 0;
  }

  function matchPeaksStatusMessage() {
    const radius = matchRadiusPx();
    if (!radius) return "Enter a positive match radius to assign indices.";
    const matched = countMatchedPeaks(state.observedPeaks);
    const total = state.observedPeaks.length;
    return `Matched ${matched} / ${total} observed peaks within ${radius} px.`;
  }

  function matchPeaks() {
    state.observedPeaks = LaueMath.matchObservedToPredicted(
      state.observedPeaks,
      state.predictedPeaks.filter((p) => p.onImage),
      matchRadiusPx()
    );
    return matchPeaksStatusMessage();
  }

  function rematchObservedPeaksIfAny() {
    if (state.observedPeaks.length) matchPeaks();
  }

  function identificationInputs() {
    const crystal = readCrystal(), config = buildConfig(readInstrument());
    const imageSize = { width: state.displayData.width, height: state.displayData.height };
    const peaks = state.observedPeaks.map(({ x, y }) => ({ x, y }));
    const zones = state.zones.map(({ p1, p2 }) => ({ p1: { ...p1 }, p2: { ...p2 } }));
    const toleranceDeg = num("laue-identify-tolerance");
    const { detDistance, detWidth, detHeight, detOffsetX, detOffsetY, detOmega, detChi,
      laueMode, maxHklSq, qMin, qMax, sampleSigns } = config;
    // Candidate scores are independent of the current angles, so the user
    // can switch between candidates without rerunning the search.
    const fingerprint = JSON.stringify([crystal, imageSize, peaks, zones, toleranceDeg, detDistance,
      detWidth, detHeight, detOffsetX, detOffsetY, detOmega, detChi, laueMode, maxHklSq, qMin, qMax, sampleSigns]);
    return { crystal, config, imageSize, peaks, zones, toleranceDeg, fingerprint, image: state.rawData || state.displayData };
  }

  function identificationIsCurrent(inputs) {
    return state.displayData && inputs.image === (state.rawData || state.displayData) &&
      inputs.fingerprint === identificationInputs().fingerprint;
  }

  function showOrientationCandidates(result, inputs, selected = -1) {
    state.orientationResults = { result, inputs, selected };
    const { candidates, peakCount, zoneCount } = result;
    identifyStatus.textContent = candidates.length
      ? `Found ${candidates.length} candidates. Select one to set the sample orientation.`
      : "No candidate matched the measurements. Check the cell, detector geometry, or angular tolerance.";
    candidates.forEach((candidate, i) => {
      const item = document.createElement("li");
      const button = document.createElement("button");
      const angles = document.createElement("strong");
      const fit = document.createElement("span");
      button.type = "button";
      button.className = "button secondary";
      button.setAttribute("aria-pressed", String(i === selected));
      angles.textContent = `${i + 1}. Ω ${candidate.omega.toFixed(2)}° · χ ${candidate.chi.toFixed(2)}° · Φ ${candidate.phi.toFixed(2)}°`;
      fit.textContent = [
        peakCount ? `${candidate.matchedPeaks}/${peakCount} peaks` : "",
        zoneCount ? `${candidate.matchedZones}/${zoneCount} zones` : "",
        `${candidate.rmsDeg.toFixed(3)}° RMS`
      ].filter(Boolean).join(" · ");
      button.append(angles, fit);
      item.append(button);
      identifyList.append(item);
      button.addEventListener("click", () => {
        if (state.refinementRun) {
          identifyStatus.textContent = "Wait for the current refinement to finish.";
          return;
        }
        if (!identificationIsCurrent(inputs)) {
          identifyList.replaceChildren();
          identifyStatus.textContent = "The measurements or search settings changed. Find orientations again.";
          return;
        }
        document.getElementById("laue-sample-omega").value = candidate.omega;
        document.getElementById("laue-sample-chi").value = candidate.chi;
        document.getElementById("laue-sample-phi").value = candidate.phi;
        state.orientationResults.selected = i;
        state.refinementUndo = null;
        setRefinementUndoAvailable(false);
        refineResult.textContent = "";
        updatePredictions();
        persistConfig();
        for (const option of identifyList.querySelectorAll("button")) {
          option.setAttribute("aria-pressed", String(option === button));
        }
        identifyStatus.textContent = `Applied candidate ${i + 1}. You can refine it in the next section.`;
      });
    });
  }

  async function runOrientationIdentification() {
    if (!state.displayData || state.identificationRun) return;
    if (state.refinementRun) {
      identifyStatus.textContent = "Wait for the current refinement to finish.";
      return;
    }
    const inputs = identificationInputs();
    const { crystal, config, imageSize, peaks, zones, toleranceDeg } = inputs;
    const run = { cancelled: false };
    const startBtn = document.getElementById("laue-identify-btn");
    const cancelBtn = document.getElementById("laue-identify-cancel-btn");
    state.identificationRun = run;
    state.orientationResults = null;
    startBtn.disabled = true;
    cancelBtn.hidden = false;
    identifyList.replaceChildren();
    identifyStatus.textContent = "Preparing the orientation search…";
    const yieldToBrowser = () => new Promise(resolve => window.setTimeout(resolve, 0));
    try {
      await yieldToBrowser();
      let symmetryRotations = [];
      try {
        symmetryRotations = LaueIntensity.symmetryOperations(crystal).map(operation => operation.rotation);
      } catch (_) { /* An unresolved space group leaves the identity symmetry. */ }
      const result = await LaueMath.identifyOrientations(crystal, config, imageSize, peaks, zones, {
        toleranceDeg,
        symmetryRotations,
        isAllowed: allowedPredicateForCrystal(crystal),
        shouldCancel: () => run.cancelled || !identificationIsCurrent(inputs),
        yieldToBrowser,
        onProgress: ({ pair, totalPairs }) => {
          identifyStatus.textContent = `Searching direction pairs ${pair}/${totalPairs}…`;
        }
      });
      if (run.cancelled || result.cancelled || !identificationIsCurrent(inputs)) {
        identifyStatus.textContent = run.cancelled ? "Orientation search cancelled."
          : "The measurements or search settings changed. Find orientations again.";
        return;
      }
      showOrientationCandidates(result, inputs);
    } catch (error) {
      identifyStatus.textContent = error.message || String(error);
    } finally {
      state.identificationRun = null;
      startBtn.disabled = false;
      cancelBtn.hidden = true;
    }
  }

  function snapshotRefinementInstrument() {
    const inst = readInstrument();
    return {
      sampleOmega: inst.sampleOmega,
      sampleChi: inst.sampleChi,
      samplePhi: inst.samplePhi,
      detDistance: inst.detDistance,
      detOffsetX: inst.detOffsetX,
      detOffsetY: inst.detOffsetY,
      detOmega: inst.detOmega,
      detChi: inst.detChi
    };
  }

  function setRefinementUndoAvailable(available) {
    const btn = document.getElementById("laue-refine-undo-btn");
    if (btn) btn.disabled = !available;
  }

  function nextPaint() {
    return new Promise((resolve) => requestAnimationFrame(resolve));
  }

  function readRefinementSettings() {
    const ids = ["omega", "chi", "phi", "distance", "offset-x", "offset-y", "det-omega", "det-chi"];
    const flags = Object.fromEntries(REFINE_PARAM_KEYS.map((key, i) =>
      [key, !!document.getElementById(`laue-refine-${ids[i]}`)?.checked]));
    return { flags, robust: document.getElementById("laue-refine-robust")?.checked !== false,
      outlierScalePx: Number(document.getElementById("laue-refine-outlier-scale")?.value ?? 2) };
  }

  function refinementFingerprint() {
    return JSON.stringify({ crystal: readCrystal(), instrument: readInstrument(), transform: state.transform,
      settings: readRefinementSettings(), peaks: state.observedPeaks.map(p => [p.x,p.y,p.matchedH,p.matchedK,p.matchedL,isActive(p)]),
      zones: state.zones.map(zone => [zone.p1, zone.p2, zone.uvw, isActive(zone)]) });
  }

  async function runRefinement() {
    if (!state.displayData || state.refinementRun) return;
    if (state.identificationRun) {
      refineResult.textContent = "Wait for the orientation search to finish.";
      return;
    }
    const refineBtn = document.getElementById("laue-refine-btn");
    const cancelBtn = document.getElementById("laue-refine-cancel-btn");
    const settings = readRefinementSettings();
    const flags = settings.flags;
    if (settings.robust && !(Number.isFinite(settings.outlierScalePx) && settings.outlierScalePx > 0)) {
      refineResult.textContent = "Outlier tolerance must be greater than zero.";
      return;
    }
    matchPeaks();
    if (state.zones?.length) matchZones();
    renderObservations();
    redrawOverlays();
    const observations = state.observedPeaks.filter(p => isActive(p) && p.matchedH != null).map(p => ({ ...p }));
    const zones = state.zones.filter(zone => isActive(zone) && zone.uvw)
      .map(zone => ({ p1: { ...zone.p1 }, p2: { ...zone.p2 }, uvw: zone.uvw.slice() }));
    const matchedCount = observations.length, zoneCount = zones.length;
    const constraintMsg = `${matchedCount} matched peak${matchedCount === 1 ? "" : "s"} and ` +
      `${zoneCount} indexed zone${zoneCount === 1 ? "" : "s"} selected.`;
    const selectedParamCount = countRefinementParameters(flags);
    const minMatched = minMatchedPeaksForRefinement(flags);
    if (!selectedParamCount || matchedCount + zoneCount < minMatched) {
      refineResult.textContent = !selectedParamCount ? "Select at least one parameter to refine."
        : `${constraintMsg} Need at least ${minMatched} matched spots or zones for ${selectedParamCount} selected parameters.`;
      return;
    }
    const before = snapshotRefinementInstrument();
    const crystal = readCrystal();
    const config = buildConfig(readInstrument());
    const imageSize = { width: state.displayData.width, height: state.displayData.height };
    const fingerprint = refinementFingerprint();
    const image = state.rawData || state.displayData;
    const run = { cancelled: false, contextChanged: false };
    const shouldCancel = () => {
      run.contextChanged = image !== (state.rawData || state.displayData) || fingerprint !== refinementFingerprint();
      return run.cancelled || run.contextChanged;
    };
    state.refinementRun = run;
    if (refineBtn) refineBtn.disabled = true;
    if (cancelBtn) cancelBtn.hidden = false;
    refineResult.textContent = `${constraintMsg} Refining fixed index assignments…`;
    try {
      const result = await LaueMath.refineOrientation(crystal, config, imageSize, observations, flags,
        allowedPredicateForCrystal(crystal), 100, {
          ...settings, zones, shouldCancel, yieldToBrowser: nextPaint,
          onProgress: progress => {
            refineResult.textContent = `${constraintMsg} Iteration ${progress.iteration}/${progress.maxIterations}: RMS ${zoneCount ? "constraint" : "spot distance"} ${progress.rms.toFixed(3)} px.`;
          }
        });
      if (shouldCancel() || result.status === "cancelled") {
        refineResult.textContent = run.contextChanged
          ? "Refinement cancelled because the image, peaks, zones or settings changed. Current edits were kept."
          : "Refinement cancelled; parameters were not changed.";
        return;
      }
      if (!result.improved) {
        refineResult.textContent = `${constraintMsg} ${result.message || "No improvement; parameters were not changed."}`;
        return;
      }
      state.refinementUndo = before;
      setRefinementUndoAvailable(true);
      writeInstrumentToForm(result.config);
      updatePredictions({ rematch: false });
      persistConfig();
      if (result.usedZones > 0) {
        const spotFit = result.used ? `${result.used} spots: RMS ${result.spotRms.toFixed(3)} px. ` : "";
        const outliers = result.outliers ? ` ${result.outliers} outlier constraints.` : "";
        const excluded = result.excluded ? ` ${result.excluded} invalid or repeated constraints excluded.` : "";
        const coupled = result.coupled ? " Selected parameters are strongly coupled; try fewer detector parameters." : "";
        refineResult.textContent = `${spotFit}${result.usedZones} zones: RMS endpoint distance ${result.zoneRms.toFixed(3)} px (was ${result.initialZoneRms.toFixed(3)} px). ${result.message}${outliers}${excluded}${coupled}`;
        return;
      }
      const fit = settings.robust
        ? `Inlier RMS spot distance: ${result.inlierRms.toFixed(3)} px (${result.inliers} spots within ${3 * settings.outlierScalePx} px; ${result.outliers} farther away). `
        : "";
      const excluded = result.excluded ? ` ${result.excluded} invalid or invisible assignments excluded.` : "";
      const coupled = result.coupled ? " Selected parameters are strongly coupled; try fewer detector parameters." : "";
      refineResult.textContent = `${fit}All ${result.used} fitted spots: RMS ${result.rms.toFixed(3)} px (was ${result.initialRms.toFixed(3)} px). ${result.message}${excluded}${coupled}`;
    } catch (error) {
      refineResult.textContent = `Refinement failed: ${error.message || String(error)}. Parameters were not changed.`;
    } finally {
      if (refineBtn) refineBtn.disabled = false;
      if (cancelBtn) cancelBtn.hidden = true;
      state.refinementRun = null;
    }
  }

  function undoRefinement() {
    if (!state.refinementUndo) return;
    const restored = { ...readInstrument(), ...state.refinementUndo };
    state.refinementUndo = null;
    setRefinementUndoAvailable(false);
    writeInstrumentToForm(restored);
    updatePredictions();
    persistConfig();
    refineResult.textContent = "Restored parameters from before the last refinement.";
    setStatus("Undid last orientation refinement.");
  }

  function runIdealOrientation() {
    const beamHKL = parseHKL(document.getElementById("laue-target-beam-hkl").value);
    const horizHKL = parseHKL(document.getElementById("laue-target-horiz-hkl").value);
    if (!beamHKL || !horizHKL) {
      idealResult.textContent = "Enter valid, nonzero HKL triples.";
      return;
    }
    try {
      const inst = readInstrument();
      const dev = LaueMath.idealOrientationDeviation(readCrystal(),
        { omega: inst.sampleOmega, chi: inst.sampleChi, phi: inst.samplePhi }, beamHKL, horizHKL,
        { omega: inst.sampleSignOmega, chi: inst.sampleSignChi, phi: inst.sampleSignPhi });
      idealResult.innerHTML = `
        Direct-beam angular deviation: ${dev.beamMisalignmentDeg.toFixed(3)}°<br>
        HKL direction tilt out of the horizontal scattering plane: ${dev.horizontalMisalignmentDeg.toFixed(3)}°<br>
        Apply these rotations in order about the fixed lab axes (right-hand rule):<br>
        1. Vertical +z: ${dev.verticalAxisRotationDeg.toFixed(3)}°<br>
        2. Horizontal +y: ${dev.horizontalAxisRotationDeg.toFixed(3)}°<br>
        3. Beam +x: ${dev.beamNormalRotationDeg.toFixed(3)}°<br>
        The second HKL is placed in the horizontal lab x–y scattering plane, on the side requiring the smaller correction.
        These are lab-frame rotations, not increments to the sample Euler-angle controls.`;
    } catch (error) {
      idealResult.textContent = error.message || String(error);
    }
  }

  function parseHKL(text) {
    const parts = String(text).trim().split(/[\s,]+/).map(Number);
    if (parts.length !== 3 || parts.some((v) => !Number.isFinite(v))) return null;
    return parts;
  }

  function applyCifData(data) {
    // Validate before replacing anything: incomplete CIFs must not inherit the
    // previous crystal's cell or silicon extinction metadata.
    LaueMath.reciprocalBasis(data);
    if (data.incompleteAtomSites?.length) throw new Error("CIF atom positions or occupancies are incomplete. Load a CIF with a complete atomic basis.");
    if (data.incompleteSymmetryOperations) throw new Error("CIF symmetry operations are incomplete. Load a complete symmetry loop.");
    if (data.a != null) document.getElementById("laue-a").value = data.a;
    if (data.b != null) document.getElementById("laue-b").value = data.b;
    if (data.c != null) document.getElementById("laue-c").value = data.c;
    if (data.alpha != null) document.getElementById("laue-alpha").value = data.alpha;
    if (data.beta != null) document.getElementById("laue-beta").value = data.beta;
    if (data.gamma != null) document.getElementById("laue-gamma").value = data.gamma;
    if (data.spaceGroupName) document.getElementById("laue-spacegroup").value = data.spaceGroupName;
    else if (Number.isInteger(data.spaceGroupNumber)) {
      document.getElementById("laue-spacegroup").value = String(data.spaceGroupNumber);
    } else document.getElementById("laue-spacegroup").value = data.spaceGroupHallSymbol || "P1";
    state.crystalStructure = {
      atoms: data.atoms || [],
      symmetryOperations: data.symmetryOperations || [],
      spaceGroupSetting: data.spaceGroupHallSymbol || "",
      assumedP1: !data.spaceGroupName && !data.spaceGroupNumber && !data.spaceGroupHallSymbol && !data.symmetryOperations?.length
    };
    setCrystalMeta({
      presetId: "",
      structureModel: "",
      chemicalFormula: data.chemicalFormula || ""
    });
    const presetSelect = document.getElementById("crystal-preset");
    if (presetSelect) presetSelect.value = "";
    const status = document.getElementById("cif-status");
    if (status) {
      status.textContent = describeCif(data);
      status.classList.remove("tool-cif-status-error");
    }
    updatePredictions();
    persistConfig();
  }

  function findNearestPredictedPeak(x, y) {
    let best = null;
    for (const p of state.predictedPeaks) {
      if (!p.onImage) continue;
      const d = Math.hypot(p.x - x, p.y - y);
      if (!best || d < best.d) best = { peak: p, d };
    }
    return best;
  }

  function findObservedPeakIndex(x, y, radiusPx) {
    const hitR = screenPxToCanvas(radiusPx ?? 12);
    let best = -1;
    let bestDist = hitR;
    for (let i = 0; i < state.observedPeaks.length; i += 1) {
      const p = state.observedPeaks[i];
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
    return best;
  }

  function drawZoneOverlays() {
    const config = buildConfig(readInstrument()), size = state.displayData;
    const zones = [...(state.zones || []), ...(state.pendingZone ? [state.pendingZone] : [])];
    const origin = imageToViewport(0, 0), total = viewTotalScale();
    overlayCtx.save();
    overlayCtx.beginPath(); overlayCtx.rect(origin.x, origin.y, size.width * total, size.height * total); overlayCtx.clip();
    for (const zone of zones) {
      overlayCtx.globalAlpha = .9;
      overlayCtx.setLineDash(isActive(zone) ? [] : [6, 4]);
      overlayCtx.strokeStyle = "#ee8a16"; overlayCtx.fillStyle = "#ee8a16"; overlayCtx.lineWidth = 1.5;
      for (const points of LaueMath.zoneCurve(zone, config, size)) {
        overlayCtx.beginPath();
        points.forEach((point, i) => {
          const pos = imageToViewport(point.x, point.y);
          if (i === 0) overlayCtx.moveTo(pos.x, pos.y); else overlayCtx.lineTo(pos.x, pos.y);
        });
        overlayCtx.stroke();
      }
      for (const point of [zone.p1, zone.p2]) {
        const pos = imageToViewport(point.x, point.y);
        overlayCtx.beginPath(); overlayCtx.arc(pos.x, pos.y, 4.5, 0, 2 * Math.PI); overlayCtx.fill();
        overlayCtx.strokeStyle = "#fff"; overlayCtx.lineWidth = 1; overlayCtx.stroke();
      }
      const pos = imageToViewport(zone.p1.x, zone.p1.y);
      overlayCtx.font = "11px sans-serif";
      const label = zone.uvw ? `[${zone.uvw.join(" ")}]` : zone === state.pendingZone ? "" : "[?]";
      if (label) {
        const width = overlayCtx.measureText(label).width;
        overlayCtx.fillStyle = "rgba(0,0,0,.65)"; overlayCtx.fillRect(pos.x + 7, pos.y - 16, width + 6, 15);
        overlayCtx.fillStyle = "#ffae4b"; overlayCtx.fillText(label, pos.x + 10, pos.y - 5);
      }
    }
    overlayCtx.restore();
  }

  function findZoneHit(pos, endpointsOnly) {
    const radius = screenPxToCanvas(12);
    let best = null, bestDistance = radius;
    for (let i = 0; i < state.zones.length; i++) {
      for (const endpoint of ["p1", "p2"]) {
        const p = state.zones[i][endpoint], d = Math.hypot(p.x - pos.x, p.y - pos.y);
        if (d < bestDistance) { bestDistance = d; best = { index: i, endpoint }; }
      }
    }
    if (best || endpointsOnly) return best;
    const config = buildConfig(readInstrument());
    for (let i = 0; i < state.zones.length; i++) {
      for (const segment of LaueMath.zoneCurve(state.zones[i], config, state.displayData)) {
        for (let j = 1; j < segment.length; j++) {
          const a = segment[j - 1], b = segment[j], dx = b.x - a.x, dy = b.y - a.y;
          const t = Math.max(0, Math.min(1, ((pos.x - a.x) * dx + (pos.y - a.y) * dy) / (dx*dx + dy*dy || 1)));
          const d = Math.hypot(pos.x - a.x - t * dx, pos.y - a.y - t * dy);
          if (d < bestDistance) { bestDistance = d; best = { index: i }; }
        }
      }
    }
    return best;
  }

  function addZonePoint(pos) {
    if (!state.pendingZone) {
      state.pendingZone = { p1: { ...pos }, p2: { ...pos } };
      setStatus("Click a second point on the zone; Esc cancels.");
    } else {
      const zone = { p1: { ...state.pendingZone.p1 }, p2: { ...pos }, uvw: null };
      if (Math.hypot(pos.x - zone.p1.x, pos.y - zone.p1.y) < screenPxToCanvas(8) ||
          !LaueMath.measuredZoneAxis(zone, buildConfig(readInstrument()), state.displayData)) {
        setStatus("Choose two separated points on the same zone.");
        return;
      }
      state.zones.push(zone); state.pendingZone = null;
      matchZones(); renderObservations(); persistConfig();
      setStatus(zone.uvw ? `Added zone [${zone.uvw.join(" ")}], deviation ${zone.angleDeg.toFixed(2)}°.` : "Zone added; no axis within 5°. Check orientation or adjust endpoints.");
    }
    redrawOverlays();
  }

  function beamHandleHit(pos) {
    const beam = beamCenterPosition();
    const beamX = beam.x;
    const beamY = beam.y;
    const beamR = state.instrument.beamRadius;
    const hitR = screenPxToCanvas(10);
    if (Math.hypot(pos.x - (beamX + beamR), pos.y - beamY) < hitR) {
      return { type: "beam-radius", cx: beamX, cy: beamY };
    }
    if (Math.hypot(pos.x - beamX, pos.y - beamY) < hitR) {
      return { type: "beam-center", dx: pos.x - beamX, dy: pos.y - beamY };
    }
    return null;
  }

  function clearObservedPeakSelection() {
    for (const p of state.observedPeaks) {
      p.selected = false;
    }
  }

  function onCanvasMouseDown(event) {
    if (!state.displayData) return;

    if (state.mode === "zoom-area" && event.button === 0) {
      const vp = viewportPoint(event);
      state.drag = { type: "zoom-rect", x0: vp.x, y0: vp.y, x1: vp.x, y1: vp.y };
      showZoomRect(vp.x, vp.y, vp.x, vp.y);
      return;
    }

    if (state.mode === "pan-view" && event.button === 0) {
      const vp = viewportPoint(event);
      state.drag = {
        type: "pan-view",
        startVx: vp.x,
        startVy: vp.y,
        startCenterX: state.view.centerX ?? canvas.width / 2,
        startCenterY: state.view.centerY ?? canvas.height / 2
      };
      if (canvasViewport) canvasViewport.classList.add("laue-dragging");
      return;
    }

    if (event.button !== 0) return;

    const pos = clientToImage(event);

    // Center placement must take precedence over the beam's own drag handles.
    if (state.mode === "move-rotation-center") {
      state.drag = { type: "move-rotation-center" };
      placeRotationCenter(pos);
      if (canvasViewport) canvasViewport.classList.add("laue-dragging");
      return;
    }

    if (state.mode === "rotate-pattern") {
      const center = rotationCenterPosition();
      if (Math.hypot(pos.x - center.x, pos.y - center.y) < screenPxToCanvas(12)) return;
      state.drag = { type: "rotate-pattern", cx: center.x, cy: center.y, startAngle: Math.atan2(pos.y - center.y, pos.x - center.x) };
      return;
    }

    if (state.mode === "beam-center") {
      state.drag = beamHandleHit(pos);
      return;
    }

    if (state.mode === "add-zone") { addZonePoint(pos); return; }
    if (state.mode === "remove-zone") {
      const hit = findZoneHit(pos, false);
      if (hit) { state.zones.splice(hit.index, 1); renderObservations(); redrawOverlays(); persistConfig(); }
      return;
    }
    if (state.mode === "move-zone") {
      const hit = findZoneHit(pos, true);
      if (hit) {
        const point = state.zones[hit.index][hit.endpoint];
        state.drag = { type: "move-zone", ...hit, dx: pos.x - point.x, dy: pos.y - point.y };
        if (canvasViewport) canvasViewport.classList.add("laue-dragging");
      }
      return;
    }

    if (state.mode === "add-peak") {
      state.observedPeaks.push({ x: pos.x, y: pos.y, id: state.observedPeaks.length, manual: true });
      matchPeaks();
      redraw();
      persistConfig();
      return;
    }

    if (state.mode === "remove-peak") {
      const hit = findObservedPeakIndex(pos.x, pos.y);
      if (hit < 0) return;
      state.observedPeaks.splice(hit, 1);
      rematchObservedPeaksIfAny();
      redraw();
      persistConfig();
      return;
    }

    if (state.mode === "move-peak") {
      const hit = findObservedPeakIndex(pos.x, pos.y);
      if (hit >= 0) {
        clearObservedPeakSelection();
        const peak = state.observedPeaks[hit];
        peak.selected = true;
        state.drag = {
          type: "move-peak",
          index: hit,
          dx: pos.x - peak.x,
          dy: pos.y - peak.y
        };
        if (canvasViewport) canvasViewport.classList.add("laue-dragging");
        redraw();
      }
      return;
    }

    if (state.mode === "pan-orientation") {
      const anchor = findNearestPredictedPeak(pos.x, pos.y);
      if (!anchor) {
        setStatus("Pan: no predicted peaks on image — check orientation and Q range.");
        return;
      }
      state.drag = {
        type: "pan-orient",
        startX: pos.x,
        startY: pos.y,
        startOmega: num("laue-sample-omega"),
        startChi: num("laue-sample-chi"),
        startPhi: num("laue-sample-phi"),
        hkl: [anchor.peak.h, anchor.peak.k, anchor.peak.l],
        offsetX: pos.x - anchor.peak.x,
        offsetY: pos.y - anchor.peak.y
      };
      return;
    }
  }

  function onCanvasMouseMove(event) {
    if (state.mode === "add-zone" && state.pendingZone) {
      state.pendingZone.p2 = clientToImage(event);
      redrawOverlays(); return;
    }
    if (state.drag && state.drag.type === "zoom-rect") {
      const vp = viewportPoint(event);
      state.drag.x1 = vp.x;
      state.drag.y1 = vp.y;
      showZoomRect(state.drag.x0, state.drag.y0, state.drag.x1, state.drag.y1);
      return;
    }
    if (state.drag && state.drag.type === "pan-view") {
      const vp = viewportPoint(event);
      const total = state.view.totalScale || computeFitScale() * state.view.zoom;
      const dvx = vp.x - state.drag.startVx;
      const dvy = vp.y - state.drag.startVy;
      state.view.centerX = state.drag.startCenterX - dvx / total;
      state.view.centerY = state.drag.startCenterY - dvy / total;
      applyViewTransform();
      return;
    }
    if (!state.drag) return;
    const pos = clientToImage(event);

    if (state.drag.type === "move-zone") {
      const zone = state.zones[state.drag.index];
      if (zone) {
        zone[state.drag.endpoint] = { x: pos.x - state.drag.dx, y: pos.y - state.drag.dy };
        zone.uvw = null; zone.angleDeg = null; redrawOverlays();
      }
    } else if (state.drag.type === "move-rotation-center") {
      placeRotationCenter(pos);
    } else if (state.drag.type === "beam-center") {
      setBeamCenterPosition(pos.x - (state.drag.dx || 0), pos.y - (state.drag.dy || 0));
      onBeamCenterChanged({ deferRadialNormalize: true });
    } else if (state.drag.type === "beam-radius") {
      state.instrument.beamRadius = Math.max(5, Math.hypot(pos.x - state.drag.cx, pos.y - state.drag.cy));
      redraw();
    } else if (state.drag.type === "pan-orient") {
      const signs = {
        omega: document.getElementById("laue-sign-omega").value === "-1" ? -1 : 1,
        chi: document.getElementById("laue-sign-chi").value === "-1" ? -1 : 1,
        phi: document.getElementById("laue-sign-phi").value === "-1" ? -1 : 1
      };
      const inst = readInstrument();
      const config = buildConfig(inst);
      const imageSize = state.displayData
        ? { width: state.displayData.width, height: state.displayData.height }
        : null;
      if (!imageSize) return;
      const angles = LaueMath.panSampleOrientationTrackPoint(
        readCrystal(),
        {
          omega: state.drag.startOmega,
          chi: state.drag.startChi,
          phi: state.drag.startPhi
        },
        signs,
        {
          detOmega: inst.detOmega,
          detChi: inst.detChi,
          laueMode: inst.laueMode
        },
        state.drag.hkl,
        pos.x - state.drag.offsetX,
        pos.y - state.drag.offsetY,
        config,
        imageSize
      );
      document.getElementById("laue-sample-omega").value = angles.omega;
      document.getElementById("laue-sample-chi").value = angles.chi;
      document.getElementById("laue-sample-phi").value = angles.phi;
      updatePredictions();
    } else if (state.drag.type === "rotate-pattern") {
      if (Math.hypot(pos.x - state.drag.cx, pos.y - state.drag.cy) < screenPxToCanvas(12)) return;
      const angle = Math.atan2(pos.y - state.drag.cy, pos.x - state.drag.cx);
      const delta = Math.atan2(
        Math.sin(angle - state.drag.startAngle),
        Math.cos(angle - state.drag.startAngle)
      ) * 180 / Math.PI;
      state.drag.startAngle = angle;
      const inst = readInstrument();
      const rotate = state.rotationCenter ? LaueMath.rotateSampleOrientationAboutPoint : LaueMath.rotateSampleOrientationAboutBeam;
      const angles = rotate(
        { omega: inst.sampleOmega, chi: inst.sampleChi, phi: inst.samplePhi },
        { omega: inst.sampleSignOmega, chi: inst.sampleSignChi, phi: inst.sampleSignPhi },
        -delta,
        { x: state.drag.cx, y: state.drag.cy },
        buildConfig(inst),
        { width: state.displayData.width, height: state.displayData.height }
      );
      document.getElementById("laue-sample-omega").value = angles.omega;
      document.getElementById("laue-sample-chi").value = angles.chi;
      document.getElementById("laue-sample-phi").value = angles.phi;
      updatePredictions();
    } else if (state.drag.type === "move-peak") {
      const peak = state.observedPeaks[state.drag.index];
      if (peak) {
        peak.manual = true;
        peak.x = pos.x - state.drag.dx;
        peak.y = pos.y - state.drag.dy;
        redraw();
      }
    }
  }

  function endDrag() {
    if (state.drag && state.drag.type === "zoom-rect") {
      const { x0, y0, x1, y1 } = state.drag;
      hideZoomRect();
      const p0 = viewportToImage(x0, y0);
      const p1 = viewportToImage(x1, y1);
      applyZoomToImageRect(p0.x, p0.y, p1.x, p1.y);
      state.drag = null;
      persistConfig();
      return;
    }
    if (state.drag) {
      const wasMovePeak = state.drag.type === "move-peak";
      const wasMoveZone = state.drag.type === "move-zone";
      const wasBeamCenter = state.drag.type === "beam-center";
      if (wasMovePeak || wasMoveZone || state.drag.type === "pan-view" || state.drag.type === "move-rotation-center") {
        clearObservedPeakSelection();
        if (canvasViewport) canvasViewport.classList.remove("laue-dragging");
      }
      state.drag = null;
      if (wasBeamCenter) {
        onBeamCenterChanged();
        persistConfig();
        return;
      }
      if (wasMovePeak) rematchObservedPeaksIfAny();
      if (wasMoveZone) matchZones();
      redraw();
      persistConfig();
    }
  }

  function onCanvasContextMenu(event) {
    event.preventDefault();
    if (state.pendingZone) {
      state.pendingZone = null; redrawOverlays(); setStatus("Zone creation cancelled."); return;
    }
    resetViewToFit();
    hideZoomRect();
    setStatus("Zoom reset to fit image.");
  }

  function setMode(mode) {
    if (state.drag?.type === "move-peak" || state.drag?.type === "move-zone" || state.drag?.type === "pan-view" || state.drag?.type === "move-rotation-center") {
      clearObservedPeakSelection();
      if (canvasViewport) canvasViewport.classList.remove("laue-dragging");
    }
    state.drag = null;
    state.pendingZone = null;
    state.mode = mode;
    modeButtons.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.mode === mode);
      btn.setAttribute("aria-pressed", String(btn.dataset.mode === mode));
    });
    if (canvasViewport) {
      canvasViewport.classList.toggle("laue-zoom-area-mode", mode === "zoom-area");
      canvasViewport.classList.toggle("laue-pan-view-mode", mode === "pan-view");
      canvasViewport.classList.toggle("laue-move-peak-mode", mode === "move-peak");
      canvasViewport.classList.toggle("laue-move-rotation-center-mode", mode === "move-rotation-center");
      canvasViewport.classList.toggle("laue-zone-mode", ["add-zone", "move-zone", "remove-zone"].includes(mode));
      canvasViewport.classList.toggle("laue-beam-center-mode", mode === "beam-center");
    }
    redrawOverlays();
    setStatus({
      view: "View mode — scroll wheel to zoom; right-click resets zoom",
      "zoom-area": "Drag a rectangle to zoom; right-click resets zoom",
      "pan-view": "Drag to pan the image view",
      "beam-center": "Drag the beam center or radius handle",
      "pan-orientation": "Drag to pan orientation",
      "rotate-pattern": "Drag around the cyan dot to rotate the pattern. Use Move rotation center to choose a different pivot.",
      "move-rotation-center": "Drag the cyan dot or click anywhere to place the rotation center. It snaps to visible peaks and the beam center.",
      "add-peak": "Click to add observed peak",
      "move-peak": "Click and drag detected peaks to reposition them",
      "remove-peak": "Click to remove nearest observed peak",
      "add-zone": "Click two separated points along a zone",
      "move-zone": "Drag an orange endpoint to adjust a zone",
      "remove-zone": "Click a zone curve or endpoint to remove it"
    }[mode] || mode);
  }

  function bindEvents() {
    const projectInput = document.getElementById("laue-project-file");
    document.getElementById("laue-save-project-btn").addEventListener("click", saveProject);
    document.getElementById("laue-load-project-btn").addEventListener("click", () => {
      if (projectReady()) projectInput.click();
    });
    projectInput.addEventListener("change", () => {
      const file = projectInput.files[0];
      projectInput.value = "";
      if (file) loadProject(file);
    });
    const highlight = row => {
      if (state.highlightedRow === row) return;
      state.highlightedRow = row;
      redrawOverlays();
    };
    observationRows.addEventListener("pointerover", event => highlight(event.target.closest("tr")));
    observationRows.addEventListener("pointerleave", () => highlight(null));
    observationRows.addEventListener("focusin", event => highlight(event.target.closest("tr")));
    observationRows.addEventListener("focusout", () => highlight(null));
    observationList.addEventListener("toggle", () => {
      highlight(null);
      renderObservations();
    });
    observationRows.addEventListener("change", event => {
      const i = event.target.closest("tr").sectionRowIndex;
      const n = state.observedPeaks.length;
      const item = i < n ? state.observedPeaks[i] : state.zones[i - n];
      item.active = event.target.checked;
      if (i < n) setStatus(matchPeaks());
      if (!state.refinementRun) refineResult.textContent = "";
      renderObservations();
      redrawOverlays();
      persistConfig();
    });
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && state.pendingZone) {
        state.pendingZone = null; redrawOverlays(); setStatus("Zone creation cancelled.");
      }
    });
    document.getElementById("laue-file-input").addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) trackImport(loadFile(file));
      e.target.value = "";
    });
    document.getElementById("laue-upload-btn").addEventListener("click", () => {
      document.getElementById("laue-file-input").click();
    });
    if (clearImageBtn) clearImageBtn.addEventListener("click", clearImage);

    document.addEventListener("paste", (e) => {
      if (document.querySelector(".laue-layout").inert) return;
      const items = e.clipboardData && e.clipboardData.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith("image/")) {
          const file = item.getAsFile();
          if (file) trackImport(loadFile(file));
          break;
        }
      }
    });

    ["laue-rotate-cw", "laue-flip-h", "laue-flip-v"].forEach((id) => {
      document.getElementById(id).addEventListener("click", () => {
        if (id === "laue-rotate-cw") state.transform.rotate90 = (state.transform.rotate90 + 1) % 4;
        const rotated = (state.transform.rotate90 + (readInstrument().autoRotate90 || 0)) % 2;
        if (id === "laue-flip-h" || id === "laue-flip-v") {
          const key = (id === "laue-flip-h") !== Boolean(rotated) ? "flipH" : "flipV";
          state.transform[key] = !state.transform[key];
        }
        reprocessImage({ rescaleIntensity: false });
        persistConfig();
      });
    });

    document.getElementById("laue-det-size-from-image").addEventListener("click", setDetectorSizeFromImage);
    document.getElementById("laue-intensity-autoscale").addEventListener("click", setIntensityLimitsToDataRange);
    document.getElementById("laue-intensity-percentile").addEventListener("click", setIntensityLimitsToPercentiles);

    document.getElementById("laue-colormap").addEventListener("change", () => { renderDisplayOnly(); persistConfig(); });
    document.getElementById("laue-vmin").addEventListener("input", () => { renderDisplayOnly(); persistConfig(); });
    document.getElementById("laue-vmax").addEventListener("input", () => { renderDisplayOnly(); persistConfig(); });
    document.getElementById("laue-reverse-colormap").addEventListener("change", () => { renderDisplayOnly(); persistConfig(); });
    document.getElementById("laue-invert-intensity").addEventListener("change", () => { renderDisplayOnly(); persistConfig(); });

    ["laue-correction-blur", "laue-blur-radius"].forEach((id) => {
      const el = document.getElementById(id);
      const onBlurInput = () => {
        scheduleReprocessImage({ rescaleIntensity: false });
        persistConfig();
      };
      const onBlurChange = () => {
        if (reprocessTimer) {
          window.clearTimeout(reprocessTimer);
          reprocessTimer = null;
        }
        reprocessImage({ rescaleIntensity: false });
        persistConfig();
      };
      el.addEventListener("input", onBlurInput);
      el.addEventListener("change", onBlurChange);
    });
    ["laue-correction-radial", "laue-radial-bins"].forEach((id) => {
      const el = document.getElementById(id);
      el.addEventListener("input", () => { scheduleReprocessImage(); persistConfig(); });
      el.addEventListener("change", () => {
        if (reprocessTimer) {
          window.clearTimeout(reprocessTimer);
          reprocessTimer = null;
        }
        reprocessImage();
        persistConfig();
      });
    });

    document.getElementById("laue-curve-reset").addEventListener("click", resetCurve);
    document.getElementById("laue-reset-orientation").addEventListener("click", resetSampleOrientation);
    document.getElementById("laue-align-beam-btn").addEventListener("click", alignBeamHKL);

    [
      "laue-pred-color", "laue-pred-linewidth", "laue-pred-radius",
      "laue-obs-color", "laue-obs-linewidth", "laue-obs-radius", "laue-obs-alpha",
      "laue-show-predicted-labels", "laue-show-observed-labels"
    ].forEach((id) => {
      document.getElementById(id).addEventListener("input", () => { readOverlaySettings(); redraw(); persistConfig(); });
      document.getElementById(id).addEventListener("change", () => { readOverlaySettings(); redraw(); persistConfig(); });
    });
    for (const [key, id] of Object.entries(OVERLAY_CHECKBOXES)) {
      const checkbox = document.getElementById(id);
      checkbox.addEventListener("change", () => changeOverlayVisibility(key, checkbox.checked));
    }
    for (const button of visibilityButtons) {
      const key = button.dataset.overlay;
      button.addEventListener("click", () => changeOverlayVisibility(key, state.overlay[key] === false));
    }
    document.querySelectorAll("#laue-intensity-controls input, #laue-intensity-controls select, #laue-pred-alpha")
      .forEach(el => {
        const update = () => { updateExpectedIntensities(); redraw(); persistConfig(); };
        el.addEventListener("input", update);
        el.addEventListener("change", update);
      });

    document.getElementById("laue-zoom-reset").addEventListener("click", () => resetViewToFit());
    document.getElementById("laue-rotation-center-reset").addEventListener("click", resetRotationCenter);

    if (canvasViewport) {
      canvasViewport.addEventListener("wheel", (e) => {
        if (!state.displayData) return;
        e.preventDefault();
        const vp = viewportPoint(e);
        const factor = e.deltaY > 0 ? 0.9 : 1.1;
        zoomAtPoint(factor, vp.x, vp.y);
      }, { passive: false });

      canvasViewport.addEventListener("mousedown", (e) => {
        if (state.mode !== "zoom-area" || e.button !== 0 || !state.displayData) return;
        if (e.target === canvas) return;
        const vp = viewportPoint(e);
        state.drag = { type: "zoom-rect", x0: vp.x, y0: vp.y, x1: vp.x, y1: vp.y };
        showZoomRect(vp.x, vp.y, vp.x, vp.y);
      });

      canvasViewport.addEventListener("contextmenu", onCanvasContextMenu);
    }

    document.getElementById("laue-clear-unindexed-peaks-btn").addEventListener("click", () => {
      const before = state.observedPeaks.length;
      state.observedPeaks = state.observedPeaks.filter((p) => p.matchedH != null);
      const removed = before - state.observedPeaks.length;
      redraw();
      setStatus(
        removed
          ? `Removed ${removed} unindexed peak${removed === 1 ? "" : "s"} (${state.observedPeaks.length} remaining).`
          : "No unindexed peaks to remove."
      );
      persistConfig();
    });

    document.getElementById("laue-clear-peaks-btn").addEventListener("click", () => {
      state.observedPeaks = [];
      redraw();
      setStatus("Removed all observed peaks.");
      persistConfig();
    });

    curveCanvas.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      const idx = hitCurvePoint(e);
      if (idx >= 0) {
        state.curveDrag = idx;
        return;
      }
      const pt = curvePointFromEvent(e);
      state.display.curvePoints.push(pt);
      ensureCurveEndpoints();
      renderDisplayOnly();
      persistConfig();
    });
    curveCanvas.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      const idx = hitCurvePoint(e);
      if (idx < 0 || state.display.curvePoints.length <= 2) return;
      const pt = state.display.curvePoints[idx];
      if (Math.abs(pt.x) < 1e-6 || Math.abs(pt.x - 1) < 1e-6) return;
      state.display.curvePoints.splice(idx, 1);
      ensureCurveEndpoints();
      renderDisplayOnly();
      persistConfig();
    });
    curveCanvas.addEventListener("mousemove", (e) => {
      if (state.curveDrag == null) return;
      const pt = curvePointFromEvent(e);
      const dragged = state.display.curvePoints[state.curveDrag];
      const lockX = Math.abs(dragged.x) < 1e-6 ? 0 : (Math.abs(dragged.x - 1) < 1e-6 ? 1 : pt.x);
      pt.x = lockX;
      pt.y = curvePointFromEvent(e).y;
      state.display.curvePoints[state.curveDrag] = pt;
      ensureCurveEndpoints();
      state.curveDrag = state.display.curvePoints.findIndex(
        (p) => Math.abs(p.x - lockX) < 1e-6 && Math.abs(p.y - pt.y) < 0.15
      );
      if (state.curveDrag < 0) {
        state.curveDrag = state.display.curvePoints.findIndex((p) => Math.abs(p.x - lockX) < 1e-6);
      }
      renderDisplayOnly();
    });
    window.addEventListener("mouseup", () => {
      state.curveDrag = null;
      endDrag();
    });
    window.addEventListener("mousemove", (e) => {
      if (state.drag && (state.drag.type === "zoom-rect" ||
        (["move-rotation-center", "move-zone", "beam-center", "beam-radius"].includes(state.drag.type) && e.target !== canvas))) {
        onCanvasMouseMove(e);
      }
    });

    canvas.addEventListener("mousedown", onCanvasMouseDown);
    canvas.addEventListener("mousemove", onCanvasMouseMove);
    canvas.addEventListener("contextmenu", onCanvasContextMenu);

    modeButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        const mode = btn.dataset.mode;
        const editingOverlay = EDIT_MODE_OVERLAYS[mode];
        if (editingOverlay && state.overlay[editingOverlay] === false) {
          setOverlayVisibility(editingOverlay, true);
          persistConfig();
        }
        setMode(mode);
      });
    });

    document.querySelectorAll(
      "#laue-crystal-form input, #laue-crystal-form select, " +
        "#laue-instrument-form input, #laue-instrument-form select, " +
        "#laue-sample-param-fields input, #laue-sample-param-fields select, " +
        "#laue-peak-param-fields input"
    )
      .forEach((el) => {
        if (el.id === "laue-spacegroup-number") return; // handled by the symbol/number link
        el.addEventListener("input", () => {
          if (el.closest("#laue-crystal-form")) clearCrystalPresetMeta(el.id === "laue-spacegroup");
          if (el.id === "laue-det-offset-x" || el.id === "laue-det-offset-y") onBeamCenterChanged();
          else if (el.id === "laue-match-radius") {
            rematchObservedPeaksIfAny();
            setStatus(matchPeaksStatusMessage());
            redraw();
          } else if (!el.closest("#laue-detection-fields")) {
            updatePredictions();
          }
          persistConfig();
        });
        el.addEventListener("change", () => {
          if (el.closest("#laue-crystal-form")) clearCrystalPresetMeta(el.id === "laue-spacegroup");
          if (el.id === "laue-auto-flip-h" || el.id === "laue-auto-flip-v" || el.id === "laue-auto-rotate") {
            reprocessImage({ rescaleIntensity: false });
          } else if (el.id === "laue-det-offset-x" || el.id === "laue-det-offset-y") {
            onBeamCenterChanged();
          } else if (el.id === "laue-match-radius") {
            rematchObservedPeaksIfAny();
            setStatus(matchPeaksStatusMessage());
            redraw();
          } else if (!el.closest("#laue-detection-fields")) {
            updatePredictions();
          }
          persistConfig();
        });
      });

    if (window.SpaceGroupFields && typeof window.SpaceGroupFields.linkSpaceGroupFields === "function") {
      spaceGroupFieldsLink = window.SpaceGroupFields.linkSpaceGroupFields({
        symbol: "laue-spacegroup",
        number: "laue-spacegroup-number"
      });
    }

    const resizeViewer = () => {
      if (state.displayData) {
        applyViewTransform();
        updateColorbar();
      }
    };
    if (canvasViewport && window.ResizeObserver) {
      // The plot can resize without a window resize, including while the
      // navigation bar is hiding after a refresh.
      new ResizeObserver(resizeViewer).observe(canvasViewport);
    } else {
      window.addEventListener("resize", resizeViewer);
    }

    document.getElementById("laue-detection-mode").addEventListener("change", () => {
      syncDetectionControls();
      persistConfig();
    });
    document.getElementById("laue-auto-detect-btn").addEventListener("click", runAutoDetect);
    document.getElementById("laue-identify-btn").addEventListener("click", runOrientationIdentification);
    document.getElementById("laue-identify-cancel-btn").addEventListener("click", () => {
      if (state.identificationRun) state.identificationRun.cancelled = true;
    });
    document.getElementById("laue-refine-btn").addEventListener("click", runRefinement);
    document.getElementById("laue-refine-cancel-btn").addEventListener("click", () => {
      if (state.refinementRun) state.refinementRun.cancelled = true;
    });
    document.querySelectorAll("#laue-refinement-section input, #laue-refinement-section select")
      .forEach(el => el.addEventListener("change", persistConfig));
    document.getElementById("laue-refine-undo-btn").addEventListener("click", undoRefinement);
    document.getElementById("laue-ideal-btn").addEventListener("click", runIdealOrientation);

    document.getElementById("laue-save-config-btn").addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(saveConfigToObject(), null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "laue-config.json";
      a.click();
      URL.revokeObjectURL(a.href);
    });
    document.getElementById("laue-load-config-btn").addEventListener("click", () => {
      document.getElementById("laue-config-file").click();
    });
    document.getElementById("laue-config-file").addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      trackImport(file.text().then((text) => loadConfigFromObject(JSON.parse(text))).catch(() => showError("Invalid config file.")));
      e.target.value = "";
    });

    const cifLoadButton = document.getElementById("cif-load-button");
    const cifFileInput = document.getElementById("cif-file");
    if (cifLoadButton && cifFileInput) {
      cifLoadButton.addEventListener("click", () => cifFileInput.click());
      cifFileInput.addEventListener("change", () => {
        const file = cifFileInput.files && cifFileInput.files[0];
        if (!file) return;
        trackImport(file.text().then((text) => applyCifData(parseCif(text))).catch((err) => {
          const status = document.getElementById("cif-status");
          status.textContent = err.message || "Could not read the CIF file.";
          status.classList.add("tool-cif-status-error");
        }));
        cifFileInput.value = "";
      });
    }

    const presetSelect = document.getElementById("crystal-preset");
    if (presetSelect && window.populateCrystalPresetSelect) {
      populateCrystalPresetSelect(presetSelect);
      presetSelect.addEventListener("change", () => {
        const preset = getCrystalPreset(presetSelect.value);
        if (!preset) return;
        state.crystalStructure = { atoms: [], symmetryOperations: [], spaceGroupSetting: "", assumedP1: false };
        applyCrystalPresetToFields(preset, {
          a: document.getElementById("laue-a"),
          b: document.getElementById("laue-b"),
          c: document.getElementById("laue-c"),
          alpha: document.getElementById("laue-alpha"),
          beta: document.getElementById("laue-beta"),
          gamma: document.getElementById("laue-gamma"),
          spaceGroup: document.getElementById("laue-spacegroup")
        });
        setCrystalMeta({
          presetId: preset.id,
          structureModel: preset.structureModel || "",
          chemicalFormula: ""
        });
        presetSelect.value = preset.id;
        if (preset.id === "si-diamond" || preset.id === "ge-diamond") {
          const crystal = readCrystal();
          const signs = {
            omega: num("laue-sign-omega") || 1,
            chi: num("laue-sign-chi") || 1,
            phi: num("laue-sign-phi") || 1
          };
          const aligned = LaueMath.alignHKLToBeam(
            crystal,
            [0, 0, 1],
            { omega: 0, chi: 0, phi: 0 },
            signs
          );
          document.getElementById("laue-sample-omega").value = aligned.omega;
          document.getElementById("laue-sample-chi").value = aligned.chi;
          document.getElementById("laue-sample-phi").value = aligned.phi;
        }
        updatePredictions();
        persistConfig();
      });
    }
  }

  function initLaueViewerSnap() {
    const stackedMq = window.matchMedia("(max-width: 1100px)");
    const reducedMotionMq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const workspace = document.querySelector(".laue-layout");
    const toolsPanel = document.querySelector(".laue-tools-scroll");
    const viewer = document.querySelector(".laue-viewer-panel");
    const backLink = document.querySelector(".laue-layout + .back-link-panel");
    if (!workspace || !viewer) return;

    let snapLock = false;
    let scrollTimer = null;
    const CENTER_BAND_RATIO = 0.075;
    const MAX_CENTER_BAND = 88;
    const EDGE_GUARD = 120;

    function pageScrollY() {
      return window.scrollY || document.documentElement.scrollTop || 0;
    }

    function maxPageScrollY() {
      return Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    }

    function scrollingNearPageEnd(targetY) {
      if (!backLink) return false;
      return targetY > maxPageScrollY() - EDGE_GUARD ||
        backLink.getBoundingClientRect().top < window.innerHeight * 0.68;
    }

    function getSnapRect() {
      if (stackedMq.matches) return viewer.getBoundingClientRect();

      const rects = [toolsPanel, viewer]
        .filter(Boolean)
        .map((el) => el.getBoundingClientRect());
      if (!rects.length) return workspace.getBoundingClientRect();

      const top = Math.min(...rects.map((r) => r.top));
      const bottom = Math.max(...rects.map((r) => r.bottom));
      return { top, height: bottom - top };
    }

    function snapViewerIfNear() {
      if (snapLock || reducedMotionMq.matches) return;

      const vh = window.innerHeight;
      const mid = vh * 0.5;
      const band = Math.min(MAX_CENTER_BAND, vh * CENTER_BAND_RATIO);
      const r = getSnapRect();
      const center = r.top + r.height / 2;
      if (Math.abs(center - mid) > band) return;

      const currentY = pageScrollY();
      const targetY = Math.max(0, Math.min(maxPageScrollY(), currentY + center - mid));
      if (Math.abs(targetY - currentY) < 2) return;
      if (currentY < EDGE_GUARD || targetY < EDGE_GUARD || scrollingNearPageEnd(targetY)) return;

      snapLock = true;
      window.scrollTo({ top: targetY, behavior: "smooth" });
      window.setTimeout(() => {
        snapLock = false;
      }, 400);
    }

    function scheduleSnapCheck() {
      if (scrollTimer) window.clearTimeout(scrollTimer);
      scrollTimer = window.setTimeout(snapViewerIfNear, 120);
    }

    window.addEventListener("scroll", scheduleSnapCheck, { passive: true });
    if ("onscrollend" in window) {
      window.addEventListener("scrollend", snapViewerIfNear, { passive: true });
    }
  }

  function initLaueNavAutoHide() {
    let hidden = false;

    function setHidden(nextHidden) {
      if (nextHidden === hidden) return;
      hidden = nextHidden;
      document.body.classList.toggle("laue-nav-hidden", hidden);
      if (state.displayData) {
        requestAnimationFrame(() => applyViewTransform());
      }
    }

    function updateNavHidden() {
      const winY = window.scrollY || document.documentElement.scrollTop || 0;
      setHidden(winY > 4);
    }

    window.addEventListener("scroll", updateNavHidden, { passive: true });
    updateNavHidden();
  }

  async function bootstrap() {
    bindEvents();
    initLaueViewerSnap();
    initLaueNavAutoHide();
    ensureCurveEndpoints();
    drawCurveEditor();
    restoreConfig();
    let restored = false;
    try {
      restored = await restoreCachedImage();
      if (restored) {
        rematchObservedPeaksIfAny();
        resetViewToFit();
      }
    } catch (_) { /* ignore cache read errors */ }
    if (!restored) {
      showBlankDetector();
      updatePredictions();
    }
    setMode("pan-orientation");
  }

  trackImport(bootstrap());
})();
