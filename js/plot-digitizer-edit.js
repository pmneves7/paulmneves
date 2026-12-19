(function () {
  "use strict";

  /**
   * Image edit / correction module for the plot digitizer.
   * Loaded before plot-digitizer.js; initialized from there via DigitizerImageEdit.init().
   */

  let hooks = null;
  let previewCanvas = null;
  let previewDirty = true;
  let previewMeta = null;
  let previewTimer = null;

  const EDIT_MODES = new Set([
    "edit-crop",
    "edit-persp",
    "edit-lens-center",
    "edit-bg-pick",
    "edit-remove-rect",
    "edit-remove-lasso",
    "edit-remove-poly"
  ]);

  const CORNER_KEYS = ["tl", "tr", "br", "bl"];
  const EDGE_KEYS = ["tm", "rm", "bm", "lm"];
  const PERSP_HANDLE_KEYS = [...CORNER_KEYS, ...EDGE_KEYS];
  const PERSP_HANDLE_LABELS = {
    tl: "corner top-left",
    tr: "corner top-right",
    br: "corner bottom-right",
    bl: "corner bottom-left",
    tm: "edge top",
    rm: "edge right",
    bm: "edge bottom",
    lm: "edge left"
  };
  const REMOVE_MODES = new Set(["edit-remove-rect", "edit-remove-lasso", "edit-remove-poly"]);
  const REMOVE_POLY_CLOSE_RADIUS_PX = 10;

  const PARAM_SPECS = [
    { key: "rotationDeg", range: "dig-edit-rotation-range", num: "dig-edit-rotation", min: -45, max: 45, default: 0 },
    { key: "skewXDeg", range: "dig-edit-skew-x-range", num: "dig-edit-skew-x", min: -30, max: 30, default: 0 },
    { key: "skewYDeg", range: "dig-edit-skew-y-range", num: "dig-edit-skew-y", min: -30, max: 30, default: 0 },
    { key: "stretchXPercent", range: "dig-edit-stretch-x-range", num: "dig-edit-stretch-x", min: 50, max: 150, default: 100 },
    { key: "stretchYPercent", range: "dig-edit-stretch-y-range", num: "dig-edit-stretch-y", min: 50, max: 150, default: 100 },
    { key: "lensK", range: "dig-edit-lens-range", num: "dig-edit-lens", min: -100, max: 100, default: 0 },
    { key: "moireStrength", range: "dig-edit-moire-range", num: "dig-edit-moire", min: 0, max: 100, default: 0 },
    { key: "brightness", range: "dig-edit-brightness-range", num: "dig-edit-brightness", min: -100, max: 100, default: 0 },
    { key: "contrast", range: "dig-edit-contrast-range", num: "dig-edit-contrast", min: -100, max: 100, default: 0 },
    { key: "sharpness", range: "dig-edit-sharpness-range", num: "dig-edit-sharpness", min: 0, max: 100, default: 0 }
  ];

  const BG_PARAM_SPECS = [
    { key: "transparencyTolerance", range: "dig-edit-bg-tolerance-range", num: "dig-edit-bg-tolerance", min: 0, max: 120, default: 24 },
    { key: "transparencySoftness", range: "dig-edit-bg-softness-range", num: "dig-edit-bg-softness", min: 0, max: 120, default: 32 }
  ];

  const els = {};

  function defaultEditState() {
    return {
      rotationDeg: 0,
      skewXDeg: 0,
      skewYDeg: 0,
      stretchXPercent: 100,
      stretchYPercent: 100,
      lensK: 0,
      moireStrength: 0,
      moireMethod: "adaptive",
      brightness: 0,
      contrast: 0,
      sharpness: 0,
      lensCenter: null,
      corners: null,
      crop: null,
      customCorners: false,
      perspAwaitingDraw: false,
      cropAwaitingDraw: false,
      transparencyEnabled: false,
      transparencyKeys: [],
      transparencyTolerance: 24,
      transparencySoftness: 32,
      transparencyPreviewBgEnabled: false,
      transparencyPreviewBgColor: { r: 255, g: 255, b: 255 },
      removeSelection: null,
      removePolyPoints: [],
      removeLassoPoints: [],
      removeDrag: null
    };
  }

  function cloneCanvas(src) {
    const c = document.createElement("canvas");
    c.width = src.width;
    c.height = src.height;
    const cx = c.getContext("2d");
    cx.imageSmoothingEnabled = false;
    cx.drawImage(src, 0, 0);
    return c;
  }

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function isRemoveMode(mode) {
    return REMOVE_MODES.has(mode);
  }

  function copyPoint(p) {
    return { x: p.x, y: p.y };
  }

  function dist(a, b) {
    return Math.hypot(b.x - a.x, b.y - a.y);
  }

  function degToRad(d) {
    return d * Math.PI / 180;
  }

  function lensKFromSlider(v) {
    return v / 200;
  }

  function defaultLensCenter(w, h) {
    return { x: (w - 1) / 2, y: (h - 1) / 2 };
  }

  function midpoint(a, b) {
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }

  function pointInPolygon(x, y, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i].x;
      const yi = pts[i].y;
      const xj = pts[j].x;
      const yj = pts[j].y;
      const intersect = ((yi > y) !== (yj > y))
        && (x < (xj - xi) * (y - yi) / (yj - yi + 1e-12) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function cancelRemoveSelection(state, clearSelection = true) {
    if (!state.edit) return;
    if (clearSelection) state.edit.removeSelection = null;
    state.edit.removePolyPoints = [];
    state.edit.removeLassoPoints = [];
    state.edit.removeDrag = null;
    updateRemoveButtons(state);
  }

  function defaultCorners(w, h) {
    const tl = { x: 0, y: 0 };
    const tr = { x: w - 1, y: 0 };
    const br = { x: w - 1, y: h - 1 };
    const bl = { x: 0, y: h - 1 };
    return {
      tl,
      tr,
      br,
      bl,
      tm: midpoint(tl, tr),
      rm: midpoint(tr, br),
      bm: midpoint(bl, br),
      lm: midpoint(tl, bl)
    };
  }

  function getEffectiveCorners(edit, w, h) {
    if (edit.customCorners && edit.corners) {
      const c = edit.corners;
      const tl = copyPoint(c.tl);
      const tr = copyPoint(c.tr);
      const br = copyPoint(c.br);
      const bl = copyPoint(c.bl);
      return {
        tl,
        tr,
        br,
        bl,
        tm: c.tm ? copyPoint(c.tm) : midpoint(tl, tr),
        rm: c.rm ? copyPoint(c.rm) : midpoint(tr, br),
        bm: c.bm ? copyPoint(c.bm) : midpoint(bl, br),
        lm: c.lm ? copyPoint(c.lm) : midpoint(tl, bl)
      };
    }
    return defaultCorners(w, h);
  }

  function clearCrop(state) {
    state.edit.crop = null;
    state.edit.cropAwaitingDraw = true;
  }

  function clearPerspective(state) {
    if (!state.image) return;
    state.edit.corners = null;
    state.edit.customCorners = false;
    state.edit.perspAwaitingDraw = false;
    if (state.selected && state.selected.type === "persp") {
      state.selected = null;
    }
  }

  function hasActiveCrop(edit, src) {
    if (!edit.crop || !src) return false;
    const w = previewMeta && previewMeta.canvas ? previewMeta.canvas.width : src.width;
    const h = previewMeta && previewMeta.canvas ? previewMeta.canvas.height : src.height;
    return cropIsEffective(edit.crop, w, h);
  }

  function hasActivePerspective(edit, srcW, srcH) {
    if (!edit.customCorners || !edit.corners) return false;
    return !isIdentityPerspective(getEffectiveCorners(edit, srcW, srcH), srcW, srcH);
  }

  function applyLensToPoint(p, center, k, w, h) {
    if (!k) return copyPoint(p);
    const nx = (p.x - center.x) / Math.max(w, 1);
    const ny = (p.y - center.y) / Math.max(h, 1);
    const r2 = nx * nx + ny * ny;
    const factor = 1 + k * r2;
    return {
      x: center.x + (p.x - center.x) * factor,
      y: center.y + (p.y - center.y) * factor
    };
  }

  function invertLensPoint(p, center, k, w, h) {
    if (!k) return copyPoint(p);
    const dx = p.x - center.x, dy = p.y - center.y;
    const rd = Math.hypot(dx / Math.max(w, 1), dy / Math.max(h, 1));
    if (rd === 0) return copyPoint(p);
    // Invert rd = r*(1+k*r^2) on the monotonic branch containing the center.
    let lo = 0, hi = k < 0 ? Math.sqrt(-1 / (3 * k)) : rd;
    if (k < 0 && rd > hi * (1 + k * hi * hi) + 1e-12) return { x: NaN, y: NaN };
    let r = Math.min(rd, hi);
    for (let i = 0; i < 40; i++) {
      const residual = r * (1 + k * r * r) - rd;
      if (Math.abs(residual) < 1e-13) break;
      if (residual > 0) hi = r; else lo = r;
      const next = r - residual / (1 + 3 * k * r * r);
      r = Number.isFinite(next) && next > lo && next < hi ? next : (lo + hi) / 2;
    }
    const scale = r / rd;
    return { x: center.x + dx * scale, y: center.y + dy * scale };
  }

  function solveLinear8(a, b) {
    const n = 8;
    const m = a.map((row) => row.slice());
    const v = b.slice();
    for (let col = 0; col < n; col++) {
      let pivot = col;
      for (let row = col + 1; row < n; row++) {
        if (Math.abs(m[row][col]) > Math.abs(m[pivot][col])) pivot = row;
      }
      if (Math.abs(m[pivot][col]) < 1e-12) return null;
      [m[col], m[pivot]] = [m[pivot], m[col]];
      [v[col], v[pivot]] = [v[pivot], v[col]];
      const div = m[col][col];
      for (let j = col; j < n; j++) m[col][j] /= div;
      v[col] /= div;
      for (let row = 0; row < n; row++) {
        if (row === col) continue;
        const factor = m[row][col];
        if (factor === 0) continue;
        for (let j = col; j < n; j++) m[row][j] -= factor * m[col][j];
        v[row] -= factor * v[col];
      }
    }
    return v;
  }

  function homographyFrom4(src, dst) {
    const a = [];
    const b = [];
    for (let i = 0; i < 4; i++) {
      const sx = src[i].x;
      const sy = src[i].y;
      const dx = dst[i].x;
      const dy = dst[i].y;
      a.push([sx, sy, 1, 0, 0, 0, -dx * sx, -dx * sy]);
      b.push(dx);
      a.push([0, 0, 0, sx, sy, 1, -dy * sx, -dy * sy]);
      b.push(dy);
    }
    const h = solveLinear8(a, b);
    if (!h) return null;
    return [
      h[0], h[1], h[2],
      h[3], h[4], h[5],
      h[6], h[7], 1
    ];
  }

  function applyHomography(H, p) {
    const w = H[6] * p.x + H[7] * p.y + H[8];
    if (Math.abs(w) < 1e-12) return null;
    return {
      x: (H[0] * p.x + H[1] * p.y + H[2]) / w,
      y: (H[3] * p.x + H[4] * p.y + H[5]) / w
    };
  }

  function invertHomography(H) {
    const a = H[0]; const b = H[1]; const c = H[2];
    const d = H[3]; const e = H[4]; const f = H[5];
    const g = H[6]; const h = H[7]; const i = H[8];
    const A = e * i - f * h;
    const B = c * h - b * i;
    const C = b * f - c * e;
    const D = f * g - d * i;
    const E = a * i - c * g;
    const F = c * d - a * f;
    const G = d * h - e * g;
    const Hh = b * g - a * h;
    const I = a * e - b * d;
    const det = a * A + b * D + c * G;
    if (Math.abs(det) < 1e-12) return null;
    return [A / det, B / det, C / det, D / det, E / det, F / det, G / det, Hh / det, I / det];
  }

  function buildAffineMatrix(edit, w, h, opts = {}) {
    const cx = (w - 1) / 2;
    const cy = (h - 1) / 2;
    const rot = degToRad(edit.rotationDeg);
    const skx = degToRad(edit.skewXDeg);
    const sky = degToRad(edit.skewYDeg);
    const sx = opts.skipStretch ? 1 : (edit.stretchXPercent ?? 100) / 100;
    const sy = opts.skipStretch ? 1 : (edit.stretchYPercent ?? 100) / 100;
    const cos = Math.cos(rot);
    const sin = Math.sin(rot);
    const tx = Math.tan(skx);
    const ty = Math.tan(sky);
    const e = (cos + ty * sin) * sx;
    const f = (-sin + ty * cos) * sx;
    const g = (sin + tx * cos) * sy;
    const h2 = (cos + tx * sin) * sy;
    const txOut = cx - e * cx - f * cy;
    const tyOut = cy - g * cx - h2 * cy;
    return [e, f, txOut, g, h2, tyOut];
  }

  function hasNonDefaultStretch(edit) {
    return (edit.stretchXPercent ?? 100) !== 100 || (edit.stretchYPercent ?? 100) !== 100;
  }

  function computeRectifiedAxes(corners, edit) {
    const sx = (edit.stretchXPercent ?? 100) / 100;
    const sy = (edit.stretchYPercent ?? 100) / 100;
    const topW = dist(corners.tl, corners.tr);
    const botW = dist(corners.bl, corners.br);
    const leftH = dist(corners.tl, corners.bl);
    const rightH = dist(corners.tr, corners.br);
    const maxU = Math.max(Math.max(topW, botW), 1) * sx;
    const maxV = Math.max(Math.max(leftH, rightH), 1) * sy;
    return { maxU, maxV };
  }

  function applyAffine(M, p) {
    return {
      x: M[0] * p.x + M[1] * p.y + M[2],
      y: M[3] * p.x + M[4] * p.y + M[5]
    };
  }

  function invertAffine(M) {
    const a = M[0]; const b = M[1]; const c = M[2];
    const d = M[3]; const e = M[4]; const f = M[5];
    const det = a * e - b * d;
    if (Math.abs(det) < 1e-12) return null;
    const ia = e / det;
    const ib = -b / det;
    const id = -d / det;
    const ie = a / det;
    return [ia, ib, -(ia * c + ib * f), id, ie, -(id * c + ie * f)];
  }

  function bboxOfPoints(pts) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    pts.forEach((p) => {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    });
    return { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY };
  }

  function sampleBilinear(data, w, h, x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return [0, 0, 0, 0];
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const x1 = x0 + 1;
    const y1 = y0 + 1;
    const tx = x - x0;
    const ty = y - y0;
    const idx = (xi, yi) => {
      if (xi < 0 || yi < 0 || xi >= w || yi >= h) return null;
      const i = (yi * w + xi) * 4;
      return [data[i], data[i + 1], data[i + 2], data[i + 3]];
    };
    const c00 = idx(x0, y0);
    const c10 = idx(x1, y0);
    const c01 = idx(x0, y1);
    const c11 = idx(x1, y1);
    const samples = [
      { c: c00, w: (1 - tx) * (1 - ty) },
      { c: c10, w: tx * (1 - ty) },
      { c: c01, w: (1 - tx) * ty },
      { c: c11, w: tx * ty }
    ];
    let pr = 0;
    let pg = 0;
    let pb = 0;
    let pa = 0;
    let weight = 0;
    samples.forEach(({ c, w: ww }) => {
      if (!c) return;
      const a = c[3] / 255;
      weight += ww;
      pa += c[3] * ww;
      pr += c[0] * a * ww;
      pg += c[1] * a * ww;
      pb += c[2] * a * ww;
    });
    if (weight <= 0) return [0, 0, 0, 0];
    pa /= weight;
    if (pa <= 0) return [0, 0, 0, 0];
    const invA = 255 / pa;
    return [
      clamp(pr / weight * invA, 0, 255),
      clamp(pg / weight * invA, 0, 255),
      clamp(pb / weight * invA, 0, 255),
      pa
    ];
  }

  function rgbToHex(r, g, b) {
    const h = (n) => Math.round(clamp(n, 0, 255)).toString(16).padStart(2, "0");
    return `#${h(r)}${h(g)}${h(b)}`;
  }

  function parseColorInput(str) {
    if (!str) return null;
    let s = str.trim();
    if (!s) return null;
    if (!s.startsWith("#")) s = `#${s}`;
    if (/^#[0-9a-f]{3}$/i.test(s)) {
      s = `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
    }
    if (!/^#[0-9a-f]{6}$/i.test(s)) return null;
    return {
      r: parseInt(s.slice(1, 3), 16),
      g: parseInt(s.slice(3, 5), 16),
      b: parseInt(s.slice(5, 7), 16)
    };
  }

  function colorDistance(r, g, b, key) {
    const dr = r - key.r;
    const dg = g - key.g;
    const db = b - key.b;
    return Math.sqrt(dr * dr + dg * dg + db * db);
  }

  function keyWeight(r, g, b, key, tolerance, softness) {
    const d = colorDistance(r, g, b, key);
    const inner = tolerance;
    const outer = tolerance + softness;
    if (d <= inner) return 1;
    if (d >= outer) return 0;
    return 1 - (d - inner) / Math.max(outer - inner, 1);
  }

  function isTransparencyActive(edit) {
    return !!(edit.transparencyEnabled && edit.transparencyKeys && edit.transparencyKeys.length);
  }

  function hasGeometricPendingEdits(edit, src) {
    if (!edit || !src) return false;
    if (edit.rotationDeg !== 0 || edit.skewXDeg !== 0 || edit.skewYDeg !== 0) return true;
    if (hasNonDefaultStretch(edit)) return true;
    if (edit.lensK !== 0) return true;
    if ((edit.moireStrength || 0) > 0) return true;
    if (hasActiveCrop(edit, src)) return true;
    if (hasActivePerspective(edit, src.width, src.height)) return true;
    if (edit.lensCenter) {
      const c = defaultLensCenter(src.width, src.height);
      if (dist(edit.lensCenter, c) > 0.5) return true;
    }
    return false;
  }

  function shouldShowTransparencyPreview(state) {
    if (!state || !state.image) return false;
    return isTransparencyActive(state.edit) && !hasGeometricPendingEdits(state.edit, state.image);
  }

  function applyTransparencyKeys(srcCanvas, keys, tolerance, softness) {
    const w = srcCanvas.width;
    const h = srcCanvas.height;
    const srcData = srcCanvas.getContext("2d").getImageData(0, 0, w, h);
    const out = srcCanvas.getContext("2d").createImageData(w, h);
    const s = srcData.data;
    const d = out.data;

    if (!keys || !keys.length) {
      for (let i = 0; i < s.length; i += 4) {
        d[i] = s[i];
        d[i + 1] = s[i + 1];
        d[i + 2] = s[i + 2];
        d[i + 3] = s[i + 3] || 255;
      }
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      c.getContext("2d").putImageData(out, 0, 0);
      return c;
    }

    for (let i = 0; i < s.length; i += 4) {
      let r = s[i];
      let g = s[i + 1];
      let b = s[i + 2];
      let a = s[i + 3];
      if (a === 0) {
        d[i + 3] = 0;
        continue;
      }

      for (const key of keys) {
        const wKey = keyWeight(r, g, b, key, tolerance, softness);
        if (wKey <= 0) continue;
        const retain = 1 - wKey;
        if (retain < 1e-5) {
          r = 0;
          g = 0;
          b = 0;
          a = 0;
          break;
        }
        r = (r - wKey * key.r) / retain;
        g = (g - wKey * key.g) / retain;
        b = (b - wKey * key.b) / retain;
        r = clamp(r, 0, 255);
        g = clamp(g, 0, 255);
        b = clamp(b, 0, 255);
        a = a * retain;
      }

      d[i] = Math.round(r);
      d[i + 1] = Math.round(g);
      d[i + 2] = Math.round(b);
      d[i + 3] = Math.round(a);
    }

    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    c.getContext("2d").putImageData(out, 0, 0);
    return c;
  }

  function canvasHasAlpha(c) {
    if (!c || !c.width) return false;
    const data = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 255) return true;
    }
    return false;
  }

  function sampleCanvasPixel(canvas, x, y) {
    const w = canvas.width;
    const h = canvas.height;
    const xi = clamp(Math.round(x), 0, w - 1);
    const yi = clamp(Math.round(y), 0, h - 1);
    const data = canvas.getContext("2d").getImageData(xi, yi, 1, 1).data;
    return { r: data[0], g: data[1], b: data[2], a: data[3] };
  }

  function moireBlendAmount(strength) {
    return clamp(strength, 0, 100) / 100;
  }

  function boxBlurPlane(src, w, h, radius, horizontal) {
    if (radius <= 0) return new Float32Array(src);
    const dst = new Float32Array(src.length);
    const span = radius * 2 + 1;

    if (horizontal) {
      for (let y = 0; y < h; y++) {
        const row = y * w;
        let sum = src[row] * (radius + 1);
        for (let x = 1; x <= radius; x++) sum += src[row + Math.min(x, w - 1)];
        for (let x = 0; x < w; x++) {
          dst[row + x] = sum / span;
          const addX = Math.min(x + radius + 1, w - 1);
          const subX = Math.max(x - radius, 0);
          sum += src[row + addX] - src[row + subX];
        }
      }
    } else {
      for (let x = 0; x < w; x++) {
        let sum = src[x] * (radius + 1);
        for (let y = 1; y <= radius; y++) sum += src[Math.min(y, h - 1) * w + x];
        for (let y = 0; y < h; y++) {
          dst[y * w + x] = sum / span;
          const addY = Math.min(y + radius + 1, h - 1);
          const subY = Math.max(y - radius, 0);
          sum += src[addY * w + x] - src[subY * w + x];
        }
      }
    }

    return dst;
  }

  function blurPlane(src, w, h, radius, passes) {
    let data = src;
    for (let i = 0; i < passes; i++) {
      data = boxBlurPlane(data, w, h, radius, true);
      data = boxBlurPlane(data, w, h, radius, false);
    }
    return data;
  }

  function samplePlaneBilinear(plane, w, h, x, y) {
    const x0 = clamp(Math.floor(x), 0, w - 1);
    const y0 = clamp(Math.floor(y), 0, h - 1);
    const x1 = Math.min(x0 + 1, w - 1);
    const y1 = Math.min(y0 + 1, h - 1);
    const tx = clamp(x - x0, 0, 1);
    const ty = clamp(y - y0, 0, 1);
    const a = plane[y0 * w + x0] * (1 - tx) + plane[y0 * w + x1] * tx;
    const b = plane[y1 * w + x0] * (1 - tx) + plane[y1 * w + x1] * tx;
    return a * (1 - ty) + b * ty;
  }

  function fastMoireCanvas(src, strength) {
    const t = moireBlendAmount(strength);
    if (t <= 0) return src;

    const w = src.width;
    const h = src.height;
    const srcData = src.getContext("2d").getImageData(0, 0, w, h);
    const s = srcData.data;
    const out = src.getContext("2d").createImageData(w, h);
    const d = out.data;
    const n = w * h;
    const yPlane = new Float32Array(n);
    const chromaScale = t < 0.45 ? 2 : 4;
    const cw = Math.ceil(w / chromaScale);
    const ch = Math.ceil(h / chromaScale);
    const cbSmall = new Float32Array(cw * ch);
    const crSmall = new Float32Array(cw * ch);
    const counts = new Uint16Array(cw * ch);

    for (let p = 0; p < n; p++) {
      const i = p * 4;
      const r = s[i];
      const g = s[i + 1];
      const b = s[i + 2];
      const y = r * 0.299 + g * 0.587 + b * 0.114;
      const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
      const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
      const x = p % w;
      const cy = Math.floor(p / w / chromaScale);
      const cx = Math.floor(x / chromaScale);
      const ci = cy * cw + cx;
      yPlane[p] = y;
      cbSmall[ci] += cb;
      crSmall[ci] += cr;
      counts[ci]++;
    }

    for (let i = 0; i < cbSmall.length; i++) {
      const count = Math.max(counts[i], 1);
      cbSmall[i] /= count;
      crSmall[i] /= count;
    }

    const chromaRadius = Math.max(1, Math.round(1 + t * 5));
    const smoothCb = blurPlane(cbSmall, cw, ch, chromaRadius, 2);
    const smoothCr = blurPlane(crSmall, cw, ch, chromaRadius, 2);
    const lumaRadius = Math.max(1, Math.round(1 + t * 3));
    const smoothY = blurPlane(yPlane, w, h, lumaRadius, 2);
    const chromaMix = 1 - Math.pow(1 - t, 1.8);
    const maxLumaMix = 0.18 + t * 0.76;
    const edgeLimit = 12 + t * 48;

    for (let yy = 0; yy < h; yy++) {
      const yPrev = Math.max(yy - 1, 0);
      const yNext = Math.min(yy + 1, h - 1);
      for (let xx = 0; xx < w; xx++) {
        const xPrev = Math.max(xx - 1, 0);
        const xNext = Math.min(xx + 1, w - 1);
        const p = yy * w + xx;
        const i = p * 4;
        const chromaX = xx / chromaScale;
        const chromaY = yy / chromaScale;
        const origCb = 128 - 0.168736 * s[i] - 0.331264 * s[i + 1] + 0.5 * s[i + 2];
        const origCr = 128 + 0.5 * s[i] - 0.418688 * s[i + 1] - 0.081312 * s[i + 2];
        const cb = origCb * (1 - chromaMix) + samplePlaneBilinear(smoothCb, cw, ch, chromaX, chromaY) * chromaMix;
        const cr = origCr * (1 - chromaMix) + samplePlaneBilinear(smoothCr, cw, ch, chromaX, chromaY) * chromaMix;
        const gx = Math.abs(smoothY[yy * w + xNext] - smoothY[yy * w + xPrev]);
        const gy = Math.abs(smoothY[yNext * w + xx] - smoothY[yPrev * w + xx]);
        const flatness = clamp(1 - (gx + gy) / edgeLimit, 0, 1);
        const lumaMix = maxLumaMix * flatness;
        const y = yPlane[p] * (1 - lumaMix) + smoothY[p] * lumaMix;

        d[i] = clamp(Math.round(y + 1.402 * (cr - 128)), 0, 255);
        d[i + 1] = clamp(Math.round(y - 0.344136 * (cb - 128) - 0.714136 * (cr - 128)), 0, 255);
        d[i + 2] = clamp(Math.round(y + 1.772 * (cb - 128)), 0, 255);
        d[i + 3] = s[i + 3];
      }
    }

    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    c.getContext("2d").putImageData(out, 0, 0);
    return c;
  }

  function applyMoireReduction(src, edit) {
    const strength = edit.moireStrength || 0;
    if (strength <= 0) return src;
    return fastMoireCanvas(src, strength);
  }

  function warpLensCanvas(src, edit) {
    const w = src.width;
    const h = src.height;
    const k = lensKFromSlider(edit.lensK);
    const center = edit.lensCenter || defaultLensCenter(w, h);
    if (!k) return cloneCanvas(src);

    const srcCtx = src.getContext("2d");
    const srcData = srcCtx.getImageData(0, 0, w, h);
    const out = document.createElement("canvas");
    out.width = w;
    out.height = h;
    const outData = out.getContext("2d").createImageData(w, h);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const srcPt = invertLensPoint({ x, y }, center, k, w, h);
        const rgba = sampleBilinear(srcData.data, w, h, srcPt.x, srcPt.y);
        const i = (y * w + x) * 4;
        outData.data[i] = rgba[0];
        outData.data[i + 1] = rgba[1];
        outData.data[i + 2] = rgba[2];
        outData.data[i + 3] = rgba[3] !== undefined ? Math.round(rgba[3]) : 255;
      }
    }
    out.getContext("2d").putImageData(outData, 0, 0);
    return out;
  }

  function quadBezier(p0, p1, p2, t) {
    const mt = 1 - t;
    return {
      x: mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x,
      y: mt * mt * p0.y + 2 * mt * t * p1.y + t * t * p2.y
    };
  }

  function coonsPatch(corners, u, v) {
    const { tl, tr, br, bl, tm, rm, bm, lm } = corners;
    const top = quadBezier(tl, tm, tr, u);
    const bot = quadBezier(bl, bm, br, u);
    const left = quadBezier(tl, lm, bl, v);
    const right = quadBezier(tr, rm, br, v);
    return {
      x: (1 - v) * top.x + v * bot.x + (1 - u) * left.x + u * right.x
        - ((1 - u) * (1 - v) * tl.x + u * (1 - v) * tr.x + u * v * br.x + (1 - u) * v * bl.x),
      y: (1 - v) * top.y + v * bot.y + (1 - u) * left.y + u * right.y
        - ((1 - u) * (1 - v) * tl.y + u * (1 - v) * tr.y + u * v * br.y + (1 - u) * v * bl.y)
    };
  }

  function invertCoonsPatch(corners, target, iterations = 24, clampUV = true) {
    const box = bboxOfPoints([corners.tl, corners.tr, corners.br, corners.bl]);
    let u = box.w > 0 ? clamp((target.x - box.minX) / box.w, 0, 1) : 0.5;
    let v = box.h > 0 ? clamp((target.y - box.minY) / box.h, 0, 1) : 0.5;
    for (let i = 0; i < iterations; i++) {
      const p = coonsPatch(corners, u, v);
      const du = 0.001;
      const dv = 0.001;
      const pu = coonsPatch(corners, clampUV ? clamp(u + du, 0, 1) : u + du, v);
      const pv = coonsPatch(corners, u, clampUV ? clamp(v + dv, 0, 1) : v + dv);
      const dxdu = (pu.x - p.x) / du;
      const dxdv = (pv.x - p.x) / dv;
      const dydu = (pu.y - p.y) / du;
      const dydv = (pv.y - p.y) / dv;
      const det = dxdu * dydv - dxdv * dydu;
      if (Math.abs(det) < 1e-14) break;
      const rx = target.x - p.x;
      const ry = target.y - p.y;
      const duStep = (dydv * rx - dxdv * ry) / det;
      const dvStep = (-dydu * rx + dxdu * ry) / det;
      u = clampUV ? clamp(u + duStep, 0, 1) : u + duStep;
      v = clampUV ? clamp(v + dvStep, 0, 1) : v + dvStep;
    }
    return {
      u: clampUV ? clamp(u, 0, 1) : u,
      v: clampUV ? clamp(v, 0, 1) : v
    };
  }

  function sourceToRectified(corners, srcPt, maxU, maxV) {
    const uv = invertCoonsPatch(corners, srcPt, 24, false);
    return { x: uv.u * maxU, y: uv.v * maxV };
  }

  function computePerspectiveOutputLayout(corners, srcW, srcH, edit) {
    const { maxU, maxV } = computeRectifiedAxes(corners, edit);
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    function addSourcePoint(srcPt) {
      const rect = sourceToRectified(corners, srcPt, maxU, maxV);
      minX = Math.min(minX, rect.x);
      minY = Math.min(minY, rect.y);
      maxX = Math.max(maxX, rect.x);
      maxY = Math.max(maxY, rect.y);
    }

    const step = Math.max(1, Math.round(Math.max(srcW, srcH) / 256));
    for (let x = 0; x < srcW; x += step) {
      addSourcePoint({ x, y: 0 });
      addSourcePoint({ x, y: srcH - 1 });
    }
    for (let y = 0; y < srcH; y += step) {
      addSourcePoint({ x: 0, y });
      addSourcePoint({ x: srcW - 1, y });
    }
    addSourcePoint({ x: 0, y: 0 });
    addSourcePoint({ x: srcW - 1, y: 0 });
    addSourcePoint({ x: srcW - 1, y: srcH - 1 });
    addSourcePoint({ x: 0, y: srcH - 1 });

    const padLeft = Math.max(0, Math.ceil(-minX));
    const padTop = Math.max(0, Math.ceil(-minY));
    const outW = Math.max(srcW, Math.ceil(maxX + padLeft) + 1);
    const outH = Math.max(srcH, Math.ceil(maxY + padTop) + 1);

    return { padLeft, padTop, outW, outH, maxU, maxV };
  }

  function warpPerspectiveFullImage(src, corners, edit) {
    const srcW = src.width;
    const srcH = src.height;
    const layout = computePerspectiveOutputLayout(corners, srcW, srcH, edit);
    const { padLeft, padTop, outW, outH, maxU, maxV } = layout;
    const srcCtx = src.getContext("2d");
    const srcData = srcCtx.getImageData(0, 0, srcW, srcH);
    const out = document.createElement("canvas");
    out.width = outW;
    out.height = outH;
    const outData = out.getContext("2d").createImageData(outW, outH);

    for (let oy = 0; oy < outH; oy++) {
      const ry = oy - padTop;
      const v = ry / maxV;
      for (let ox = 0; ox < outW; ox++) {
        const rx = ox - padLeft;
        const u = rx / maxU;
        const srcPt = coonsPatch(corners, u, v);
        const rgba = sampleBilinear(srcData.data, srcW, srcH, srcPt.x, srcPt.y);
        const i = (oy * outW + ox) * 4;
        outData.data[i] = rgba[0];
        outData.data[i + 1] = rgba[1];
        outData.data[i + 2] = rgba[2];
        outData.data[i + 3] = rgba[3] !== undefined ? Math.round(rgba[3]) : 255;
      }
    }
    out.getContext("2d").putImageData(outData, 0, 0);
    return { canvas: out, outW, outH, padLeft, padTop, maxU, maxV };
  }

  function warpPerspectiveCanvas(src, corners) {
    const srcW = src.width;
    const srcH = src.height;
    const topW = dist(corners.tl, corners.tr);
    const botW = dist(corners.bl, corners.br);
    const leftH = dist(corners.tl, corners.bl);
    const rightH = dist(corners.tr, corners.br);
    const outW = Math.max(1, Math.round(Math.max(topW, botW)));
    const outH = Math.max(1, Math.round(Math.max(leftH, rightH)));

    const srcPts = [corners.tl, corners.tr, corners.br, corners.bl];
    const dstPts = [
      { x: 0, y: 0 },
      { x: outW - 1, y: 0 },
      { x: outW - 1, y: outH - 1 },
      { x: 0, y: outH - 1 }
    ];
    const H = homographyFrom4(srcPts, dstPts);
    if (!H) return { canvas: cloneCanvas(src), H: null, invH: null, outW: srcW, outH: srcH };
    const invH = invertHomography(H);

    const srcCtx = src.getContext("2d");
    const srcData = srcCtx.getImageData(0, 0, srcW, srcH);
    const out = document.createElement("canvas");
    out.width = outW;
    out.height = outH;
    const outData = out.getContext("2d").createImageData(outW, outH);

    for (let v = 0; v < outH; v++) {
      for (let u = 0; u < outW; u++) {
        const srcPt = applyHomography(invH, { x: u, y: v });
        const rgba = srcPt
          ? sampleBilinear(srcData.data, srcW, srcH, srcPt.x, srcPt.y)
          : [0, 0, 0, 0];
        const i = (v * outW + u) * 4;
        outData.data[i] = rgba[0];
        outData.data[i + 1] = rgba[1];
        outData.data[i + 2] = rgba[2];
        outData.data[i + 3] = rgba[3] !== undefined ? Math.round(rgba[3]) : 255;
      }
    }
    out.getContext("2d").putImageData(outData, 0, 0);
    return { canvas: out, H, invH, outW, outH };
  }

  function warpAffineCanvas(src, M) {
    const w = src.width;
    const h = src.height;
    const corners = [
      { x: 0, y: 0 },
      { x: w - 1, y: 0 },
      { x: w - 1, y: h - 1 },
      { x: 0, y: h - 1 }
    ].map((p) => applyAffine(M, p));
    const box = bboxOfPoints(corners);
    const outW = Math.max(1, Math.ceil(box.w) + 1);
    const outH = Math.max(1, Math.ceil(box.h) + 1);
    const shiftM = [M[0], M[1], M[2] - box.minX, M[3], M[4], M[5] - box.minY];
    const invM = invertAffine(shiftM);

    const srcCtx = src.getContext("2d");
    const srcData = srcCtx.getImageData(0, 0, w, h);
    const out = document.createElement("canvas");
    out.width = outW;
    out.height = outH;
    const outData = out.getContext("2d").createImageData(outW, outH);

    for (let y = 0; y < outH; y++) {
      for (let x = 0; x < outW; x++) {
        const srcPt = applyAffine(invM, { x, y });
        const rgba = sampleBilinear(srcData.data, w, h, srcPt.x, srcPt.y);
        const i = (y * outW + x) * 4;
        outData.data[i] = rgba[0];
        outData.data[i + 1] = rgba[1];
        outData.data[i + 2] = rgba[2];
        outData.data[i + 3] = rgba[3] !== undefined ? Math.round(rgba[3]) : 255;
      }
    }
    out.getContext("2d").putImageData(outData, 0, 0);
    return { canvas: out, shiftM, invShiftM: invM, offset: { x: box.minX, y: box.minY } };
  }

  function applyCropCanvas(src, crop) {
    if (!crop) return { canvas: cloneCanvas(src), crop: null };
    const x = clamp(Math.round(crop.x), 0, src.width - 1);
    const y = clamp(Math.round(crop.y), 0, src.height - 1);
    const w = clamp(Math.round(crop.w), 1, src.width - x);
    const h = clamp(Math.round(crop.h), 1, src.height - y);
    const out = document.createElement("canvas");
    out.width = w;
    out.height = h;
    out.getContext("2d").drawImage(src, x, y, w, h, 0, 0, w, h);
    return { canvas: out, crop: { x, y, w, h } };
  }

  function isIdentityPerspective(corners, w, h) {
    const d = defaultCorners(w, h);
    return PERSP_HANDLE_KEYS.every((k) => dist(corners[k], d[k]) < 0.5);
  }

  function lensWarpCorners(corners, center, k, srcW, srcH) {
    const out = {};
    PERSP_HANDLE_KEYS.forEach((key) => {
      out[key] = applyLensToPoint(corners[key], center, k, srcW, srcH);
    });
    return out;
  }

  function adjustImage(src, { brightness, contrast, sharpness }) {
    if (!brightness && !contrast && !sharpness) return src;

    const out = document.createElement("canvas");
    out.width = src.width;
    out.height = src.height;
    const imageData = src.getContext("2d").getImageData(0, 0, src.width, src.height);
    const pixels = imageData.data;
    const original = sharpness ? pixels.slice() : pixels;
    const contrastScale = 1 + contrast / 100;
    const toneOffset = 128 * (1 - contrastScale) + brightness;
    const sharpenAmount = sharpness / 100;
    const stride = src.width * 4;

    for (let y = 0; y < src.height; y++) {
      for (let x = 0; x < src.width; x++) {
        const i = y * stride + x * 4;
        if (original[i + 3] === 0) continue;
        if (!sharpness) {
          for (let channel = 0; channel < 3; channel++) {
            pixels[i + channel] = original[i + channel] * contrastScale + toneOffset;
          }
          continue;
        }

        // Alpha weighting keeps transparent backgrounds from darkening edges.
        const left = x > 0 ? i - 4 : i;
        const right = x < src.width - 1 ? i + 4 : i;
        const up = y > 0 ? i - stride : i;
        const down = y < src.height - 1 ? i + stride : i;
        const aLeft = original[left + 3];
        const aRight = original[right + 3];
        const aUp = original[up + 3];
        const aDown = original[down + 3];
        const totalAlpha = aLeft + aRight + aUp + aDown;

        for (let channel = 0; channel < 3; channel++) {
          const value = original[i + channel];
          const average = totalAlpha > 0
            ? (original[left + channel] * aLeft + original[right + channel] * aRight
              + original[up + channel] * aUp + original[down + channel] * aDown) / totalAlpha
            : value;
          const sharpened = value + sharpenAmount * (value - average);
          pixels[i + channel] = sharpened * contrastScale + toneOffset;
        }
      }
    }

    out.getContext("2d").putImageData(imageData, 0, 0);
    return out;
  }

  function buildPreviewPipeline(src, edit, opts = {}) {
    const srcW = src.width;
    const srcH = src.height;
    const center = edit.lensCenter || defaultLensCenter(srcW, srcH);
    const k = lensKFromSlider(edit.lensK);

    const lensCanvas = warpLensCanvas(src, edit);
    const corners = getEffectiveCorners(edit, srcW, srcH);
    const lensCorners = lensWarpCorners(corners, center, k, srcW, srcH);

    let perspCanvas = lensCanvas;
    let perspW = srcW;
    let perspH = srcH;
    let perspPad = { x: 0, y: 0 };
    let perspMax = { u: Math.max(srcW - 1, 1), v: Math.max(srcH - 1, 1) };
    const activePersp = hasActivePerspective(edit, srcW, srcH);
    const activeCrop = hasActiveCrop(edit, src);
    const usePersp = opts.applyPerspective === true && activePersp && !activeCrop;
    if (usePersp) {
      const warped = warpPerspectiveFullImage(lensCanvas, lensCorners, edit);
      perspCanvas = warped.canvas;
      perspW = warped.outW;
      perspH = warped.outH;
      perspPad = { x: warped.padLeft, y: warped.padTop };
      perspMax = { u: warped.maxU, v: warped.maxV };
    }

    const M = buildAffineMatrix(edit, perspW, perspH, { skipStretch: usePersp });
    const hasAffine = edit.rotationDeg !== 0 || edit.skewXDeg !== 0 || edit.skewYDeg !== 0
      || (!usePersp && hasNonDefaultStretch(edit));
    let affineCanvas = perspCanvas;
    let affineMeta = null;
    if (hasAffine) {
      affineMeta = warpAffineCanvas(perspCanvas, M);
      affineCanvas = affineMeta.canvas;
    }

    const moireCanvas = applyMoireReduction(affineCanvas, edit);

    const cropRect = activeCrop && !activePersp ? edit.crop : null;
    const tolerance = Number(edit.transparencyTolerance);
    const softness = Number(edit.transparencySoftness);
    const keyedCanvas = isTransparencyActive(edit)
      ? applyTransparencyKeys(
        moireCanvas,
        edit.transparencyKeys,
        Number.isFinite(tolerance) ? tolerance : 24,
        Number.isFinite(softness) ? softness : 32
      )
      : moireCanvas;
    const adjustedCanvas = opts.skipAdjustments ? keyedCanvas : adjustImage(keyedCanvas, edit);
    const cropped = applyCropCanvas(adjustedCanvas, cropRect);

    function mapSourceToDisplay(p) {
      let pt = copyPoint(p);
      pt = applyLensToPoint(pt, center, k, srcW, srcH);
      if (usePersp) {
        const rect = sourceToRectified(lensCorners, pt, perspMax.u, perspMax.v);
        pt = { x: rect.x + perspPad.x, y: rect.y + perspPad.y };
      }
      if (hasAffine && affineMeta) {
        pt = applyAffine(affineMeta.shiftM, pt);
      }
      return pt;
    }

    function mapSourceToFinal(p) {
      const pt = mapSourceToDisplay(p);
      if (!pt) return null;
      if (cropped.crop) {
        pt.x -= cropped.crop.x;
        pt.y -= cropped.crop.y;
        if (pt.x < 0 || pt.y < 0 || pt.x >= cropped.canvas.width || pt.y >= cropped.canvas.height) return null;
      }
      return pt;
    }

    function mapDisplayToSource(p) {
      let pt = copyPoint(p);
      if (hasAffine && affineMeta) {
        pt = applyAffine(affineMeta.invShiftM, pt);
      }
      if (usePersp) {
        const rx = pt.x - perspPad.x;
        const ry = pt.y - perspPad.y;
        const u = perspMax.u > 0 ? rx / perspMax.u : 0;
        const v = perspMax.v > 0 ? ry / perspMax.v : 0;
        pt = coonsPatch(lensCorners, u, v);
      }
      pt = invertLensPoint(pt, center, k, srcW, srcH);
      return Number.isFinite(pt.x) && Number.isFinite(pt.y) ? pt : null;
    }

    return {
      canvas: adjustedCanvas,
      preChromaCanvas: moireCanvas,
      finalCanvas: cropped.canvas,
      crop: cropped.crop,
      mapSourceToDisplay,
      mapSourceToFinal,
      mapDisplayToSource,
      srcW,
      srcH
    };
  }

  function cropCanvasSize(state) {
    if (previewCanvas) {
      return { w: previewCanvas.width, h: previewCanvas.height };
    }
    if (state.image) {
      return { w: state.image.width, h: state.image.height };
    }
    return { w: 0, h: 0 };
  }

  function cropIsEffective(crop, w, h) {
    if (!crop || w <= 0 || h <= 0) return false;
    return crop.x > 0.5 || crop.y > 0.5 || crop.w < w - 0.5 || crop.h < h - 0.5;
  }

  function hasPendingEdits(edit, src) {
    if (!edit || !src) return false;
    if (edit.rotationDeg !== 0 || edit.skewXDeg !== 0 || edit.skewYDeg !== 0) return true;
    if (hasNonDefaultStretch(edit)) return true;
    if (edit.lensK !== 0) return true;
    if ((edit.moireStrength || 0) > 0) return true;
    if (edit.brightness || edit.contrast || edit.sharpness) return true;
    if (hasActiveCrop(edit, src)) return true;
    if (hasActivePerspective(edit, src.width, src.height)) return true;
    if (edit.lensCenter) {
      const c = defaultLensCenter(src.width, src.height);
      if (dist(edit.lensCenter, c) > 0.5) return true;
    }
    if (edit.transparencyEnabled && edit.transparencyKeys && edit.transparencyKeys.length) return true;
    if (edit.transparencyPreviewBgEnabled) return true;
    return false;
  }

  function identityPreviewMeta(src) {
    return {
      canvas: src,
      preChromaCanvas: src,
      finalCanvas: src,
      crop: null,
      mapSourceToDisplay: (p) => copyPoint(p),
      mapSourceToFinal: (p) => copyPoint(p),
      mapDisplayToSource: (p) => copyPoint(p),
      srcW: src.width,
      srcH: src.height
    };
  }

  function ensurePreview(force, opts = {}) {
    const state = hooks.getState();
    if (!state.image) {
      previewCanvas = null;
      previewMeta = null;
      return null;
    }
    const edit = state.edit;
    if (
      !force
      && !previewDirty
      && previewCanvas
      && !opts.applyPerspective
    ) {
      return previewCanvas;
    }

    const needsPreview = hasPendingEdits(edit, state.image)
      || isTransparencyActive(edit)
      || opts.applyPerspective;
    if (!needsPreview) {
      previewDirty = false;
      previewCanvas = state.image;
      previewMeta = identityPreviewMeta(state.image);
      syncCropFieldsFromEdit(state);
      updateReadout(state);
      return previewCanvas;
    }

    previewDirty = false;
    const pipeline = buildPreviewPipeline(state.image, edit, {
      ...opts,
      skipAdjustments: state.activeTab !== "edit"
    });
    previewCanvas = pipeline.canvas;
    previewMeta = pipeline;
    syncCropFieldsFromEdit(state);
    renderTransparencyKeyList(state);
    updateReadout(state);
    updateCanvasWrapAlpha();
    return previewCanvas;
  }

  function markPreviewDirty() {
    previewDirty = true;
    if (previewTimer) clearTimeout(previewTimer);
    previewTimer = setTimeout(() => {
      previewTimer = null;
      if (hooks && hooks.getState().activeTab === "edit") hooks.refreshAll();
    }, 40);
  }

  function syncCropFieldsFromEdit(state) {
    if (!previewMeta || !previewMeta.canvas) return;
    const pw = previewMeta.canvas.width;
    const ph = previewMeta.canvas.height;
    const crop = state.edit.crop;
    if (!crop) {
      if (els.cropX) els.cropX.value = 0;
      if (els.cropY) els.cropY.value = 0;
      if (els.cropW) els.cropW.value = pw;
      if (els.cropH) els.cropH.value = ph;
      return;
    }
    if (els.cropX) els.cropX.value = Math.round(crop.x);
    if (els.cropY) els.cropY.value = Math.round(crop.y);
    if (els.cropW) els.cropW.value = Math.round(crop.w);
    if (els.cropH) els.cropH.value = Math.round(crop.h);
  }

  function syncCropFromFields(state) {
    const pw = previewMeta && previewMeta.canvas ? previewMeta.canvas.width : state.image.width;
    const ph = previewMeta && previewMeta.canvas ? previewMeta.canvas.height : state.image.height;
    const x = Number(els.cropX.value);
    const y = Number(els.cropY.value);
    const w = Number(els.cropW.value);
    const h = Number(els.cropH.value);
    if (![x, y, w, h].every(Number.isFinite)) return;
    if (w <= 0 || h <= 0) {
      state.edit.crop = null;
      state.edit.cropAwaitingDraw = true;
      return;
    }
    clearPerspective(state);
    state.edit.crop = {
      x: clamp(x, 0, pw - 1),
      y: clamp(y, 0, ph - 1),
      w: clamp(w, 1, pw - x),
      h: clamp(h, 1, ph - y)
    };
    state.edit.cropAwaitingDraw = false;
  }

  function updateReadout(state) {
    if (!els.readout) return;
    let message = "No pending edits.";
    if (hasPendingEdits(state.edit, state.image)) {
      const { width, height } = previewMeta.finalCanvas;
      const keys = isTransparencyActive(state.edit) ? state.edit.transparencyKeys.length : 0;
      const keyNote = keys ? ` · ${keys} background color${keys === 1 ? "" : "s"}` : "";
      message = `Preview: ${width} × ${height} px${keyNote} · Pending edits`;
    }
    if (els.readout.textContent !== message) els.readout.textContent = message;
  }

  function parseInputNumber(raw) {
    const trimmed = String(raw).trim();
    if (
      trimmed === ""
      || trimmed === "-"
      || trimmed === "+"
      || trimmed.endsWith(".")
      || /[eE][+-]?$/.test(trimmed)
    ) {
      return null;
    }
    const v = Number(trimmed);
    return Number.isFinite(v) ? v : null;
  }

  function syncParamsFromInputs(state, opts = {}) {
    const fromRange = opts.fromRange === true;
    PARAM_SPECS.forEach((spec) => {
      const numEl = els[spec.key];
      if (!numEl) return;
      const v = fromRange && els[spec.key + "Range"]
        ? Number(els[spec.key + "Range"].value)
        : parseInputNumber(numEl.value);
      if (v === null) return;
      const clamped = clamp(v, spec.min, spec.max);
      state.edit[spec.key] = clamped;
      if (els[spec.key + "Range"]) els[spec.key + "Range"].value = String(clamped);
      numEl.value = String(clamped);
    });
    BG_PARAM_SPECS.forEach((spec) => {
      const numEl = els[spec.key];
      if (!numEl) return;
      const v = fromRange && els[spec.key + "Range"]
        ? Number(els[spec.key + "Range"].value)
        : parseInputNumber(numEl.value);
      if (v === null) return;
      const clamped = clamp(v, spec.min, spec.max);
      state.edit[spec.key] = clamped;
      if (els[spec.key + "Range"]) els[spec.key + "Range"].value = String(clamped);
      numEl.value = String(clamped);
    });
    syncMoireMethodFromInputs(state);
  }

  function syncMoireMethodFromInputs(state) {
    const selected = document.querySelector('input[name="dig-edit-moire-method"]:checked');
    if (selected && selected.value === "adaptive") {
      state.edit.moireMethod = selected.value;
    } else {
      state.edit.moireMethod = "adaptive";
    }
  }

  function syncMoireMethodToInputs(state) {
    const method = state.edit.moireMethod || "adaptive";
    document.querySelectorAll('input[name="dig-edit-moire-method"]').forEach((el) => {
      el.checked = el.value === method;
    });
  }

  function syncInputsFromParams(state) {
    PARAM_SPECS.forEach((spec) => {
      const v = state.edit[spec.key];
      if (els[spec.key]) els[spec.key].value = String(v);
      if (els[spec.key + "Range"]) els[spec.key + "Range"].value = String(v);
    });
    BG_PARAM_SPECS.forEach((spec) => {
      const v = state.edit[spec.key];
      if (els[spec.key]) els[spec.key].value = String(v);
      if (els[spec.key + "Range"]) els[spec.key + "Range"].value = String(v);
    });
    syncMoireMethodToInputs(state);
    if (els.transparencyEnabled) {
      els.transparencyEnabled.checked = !!state.edit.transparencyEnabled;
    }
    if (els.transparencyPreviewBgEnabled) {
      els.transparencyPreviewBgEnabled.checked = !!state.edit.transparencyPreviewBgEnabled;
    }
    const previewBg = state.edit.transparencyPreviewBgColor || { r: 255, g: 255, b: 255 };
    const previewBgHex = rgbToHex(previewBg.r, previewBg.g, previewBg.b);
    if (els.transparencyPreviewBgColor) els.transparencyPreviewBgColor.value = previewBgHex;
    if (els.transparencyPreviewBgHex) els.transparencyPreviewBgHex.value = previewBgHex;
  }

  function getAlphaPreviewBackgroundFill(state) {
    if (!state || !state.edit || !state.edit.transparencyPreviewBgEnabled) return null;
    const c = state.edit.transparencyPreviewBgColor || { r: 255, g: 255, b: 255 };
    return rgbToHex(c.r, c.g, c.b);
  }

  function syncPreviewBgFromInputs(state) {
    if (els.transparencyPreviewBgEnabled) {
      state.edit.transparencyPreviewBgEnabled = els.transparencyPreviewBgEnabled.checked;
    }
    const rgb = parseColorInput(els.transparencyPreviewBgHex && els.transparencyPreviewBgHex.value)
      || (els.transparencyPreviewBgColor ? parseColorInput(els.transparencyPreviewBgColor.value) : null);
    if (rgb) {
      state.edit.transparencyPreviewBgColor = { r: rgb.r, g: rgb.g, b: rgb.b };
      if (els.transparencyPreviewBgColor) els.transparencyPreviewBgColor.value = rgbToHex(rgb.r, rgb.g, rgb.b);
      if (els.transparencyPreviewBgHex) els.transparencyPreviewBgHex.value = rgbToHex(rgb.r, rgb.g, rgb.b);
    }
  }

  function setColorPickerInputs(rgb) {
    if (!rgb) return;
    const hex = rgbToHex(rgb.r, rgb.g, rgb.b);
    if (els.bgColor) els.bgColor.value = hex;
    if (els.bgHex) els.bgHex.value = hex;
  }

  function keyAlreadyListed(state, rgb) {
    return state.edit.transparencyKeys.some(
      (k) => colorDistance(rgb.r, rgb.g, rgb.b, k) < 4
    );
  }

  function addTransparencyKey(state, rgb) {
    if (!rgb) return false;
    if (keyAlreadyListed(state, rgb)) {
      hooks.flashStatus("That color is already in the removal list.");
      return false;
    }
    state.edit.transparencyKeys.push({ r: rgb.r, g: rgb.g, b: rgb.b });
    if (!state.edit.transparencyEnabled) {
      state.edit.transparencyEnabled = true;
      if (els.transparencyEnabled) els.transparencyEnabled.checked = true;
    }
    setColorPickerInputs(rgb);
    renderTransparencyKeyList(state);
    markPreviewDirty();
    return true;
  }

  function removeTransparencyKey(state, index) {
    if (index < 0 || index >= state.edit.transparencyKeys.length) return;
    state.edit.transparencyKeys.splice(index, 1);
    renderTransparencyKeyList(state);
    markPreviewDirty();
  }

  function renderTransparencyKeyList(state) {
    if (!els.bgKeyList) return;
    els.bgKeyList.innerHTML = "";
    state.edit.transparencyKeys.forEach((key, idx) => {
      const li = document.createElement("li");
      const swatch = document.createElement("span");
      swatch.className = "digitizer-edit-key-swatch";
      swatch.style.background = rgbToHex(key.r, key.g, key.b);
      const label = document.createElement("span");
      label.className = "digitizer-edit-key-label";
      label.textContent = rgbToHex(key.r, key.g, key.b);
      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "tool-inline-button";
      removeBtn.textContent = "remove";
      removeBtn.addEventListener("click", () => {
        removeTransparencyKey(state, idx);
        hooks.refreshAll();
      });
      li.appendChild(swatch);
      li.appendChild(label);
      li.appendChild(removeBtn);
      els.bgKeyList.appendChild(li);
    });
  }

  function updateCanvasWrapAlpha() {
    const state = hooks.getState();
    const wrap = document.getElementById("dig-canvas-wrap");
    if (!wrap) return;
    let showAlpha = false;
    if (state.image && canvasHasAlpha(state.image)) showAlpha = true;
    if (state.activeTab === "edit" && isTransparencyActive(state.edit)) showAlpha = true;
    else if (shouldShowTransparencyPreview(state)) showAlpha = true;
    wrap.classList.toggle("has-alpha", showAlpha);
  }

  function updateRemoveButtons(state = hooks.getState()) {
    const hasSelection = !!(state && state.edit && state.edit.removeSelection);
    if (els.deleteSelection) els.deleteSelection.disabled = !hasSelection;
    if (els.clearSelection) els.clearSelection.disabled = !hasSelection;
  }

  function getExportCanvas() {
    const state = hooks.getState();
    if (!state.image) return null;
    ensurePreview(true);
    if (state.activeTab === "edit" && (hasPendingEdits(state.edit, state.image) || isTransparencyActive(state.edit))) {
      return bakeNewBackground((previewMeta && previewMeta.finalCanvas) || previewCanvas || state.image, state);
    }
    if (canvasHasAlpha(state.image)) return state.image;
    return state.image;
  }

  function bakeNewBackground(src, state) {
    const fill = getAlphaPreviewBackgroundFill(state);
    if (!fill) return src;
    const out = document.createElement("canvas");
    out.width = src.width;
    out.height = src.height;
    const ctx = out.getContext("2d");
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(src, 0, 0);
    out._hasAlpha = false;
    return out;
  }

  function resetEditState(state, keepCorners) {
    state.edit = defaultEditState();
    if (state.image) {
      state.edit.lensCenter = defaultLensCenter(state.image.width, state.image.height);
      if (keepCorners) {
        state.edit.corners = defaultCorners(state.image.width, state.image.height);
        state.edit.customCorners = false;
      }
    }
    state.editDrag = null;
    syncInputsFromParams(state);
    updateRemoveButtons(state);
    markPreviewDirty();
  }

  function initCorners(state) {
    if (!state.image) return;
    state.edit.corners = null;
    state.edit.customCorners = false;
    state.edit.lensCenter = defaultLensCenter(state.image.width, state.image.height);
  }

  function mapPerspHandleToDisplay(corners, mapFn) {
    const out = {};
    PERSP_HANDLE_KEYS.forEach((key) => {
      out[key] = mapFn(corners[key]);
    });
    return out;
  }

  function isPerspNewDrag(state) {
    return !!(state.editDrag && state.editDrag.kind === "persp" && state.editDrag.handle === "new");
  }

  function getPerspDisplayOverlay(state) {
    if (!state.image || !previewMeta) return null;
    const srcW = state.image.width;
    const srcH = state.image.height;

    if (isPerspNewDrag(state)) {
      const start = state.editDrag.startPt;
      const cur = state.cursor;
      if (!start || !cur) return null;
      const x1 = Math.min(start.x, cur.x);
      const y1 = Math.min(start.y, cur.y);
      const x2 = Math.max(start.x, cur.x);
      const y2 = Math.max(start.y, cur.y);
      const tl = { x: x1, y: y1 };
      const tr = { x: x2, y: y1 };
      const br = { x: x2, y: y2 };
      const bl = { x: x1, y: y2 };
      return {
        tl,
        tr,
        br,
        bl,
        tm: midpoint(tl, tr),
        rm: midpoint(tr, br),
        bm: midpoint(bl, br),
        lm: midpoint(tl, bl)
      };
    }

    if (!state.edit.customCorners || !state.edit.corners) return null;
    if (!shouldDrawPerspectiveOverlay(state.edit, state, srcW, srcH)) return null;
    const corners = getEffectiveCorners(state.edit, srcW, srcH);
    return mapPerspHandleToDisplay(corners, (p) => previewMeta.mapSourceToDisplay(p));
  }

  function strokePerspQuad(ctx, dp, scale) {
    if (!dp.tl || !dp.tr || !dp.br || !dp.bl) return;
    const s = scale || 1;
    ctx.save();
    ctx.strokeStyle = "rgba(46, 140, 95, 0.85)";
    ctx.lineWidth = 1.5 * s;
    ctx.setLineDash([6 * s, 4 * s]);
    ctx.beginPath();
    ctx.moveTo(dp.tl.x, dp.tl.y);
    if (dp.tm) ctx.quadraticCurveTo(dp.tm.x, dp.tm.y, dp.tr.x, dp.tr.y);
    else ctx.lineTo(dp.tr.x, dp.tr.y);
    if (dp.rm) ctx.quadraticCurveTo(dp.rm.x, dp.rm.y, dp.br.x, dp.br.y);
    else ctx.lineTo(dp.br.x, dp.br.y);
    if (dp.bm) ctx.quadraticCurveTo(dp.bm.x, dp.bm.y, dp.bl.x, dp.bl.y);
    else ctx.lineTo(dp.bl.x, dp.bl.y);
    if (dp.lm) ctx.quadraticCurveTo(dp.lm.x, dp.lm.y, dp.tl.x, dp.tl.y);
    else ctx.lineTo(dp.tl.x, dp.tl.y);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }

  function shouldDrawPerspectiveOverlay(edit, state, srcW, srcH) {
    if (hasActiveCrop(edit, { width: srcW, height: srcH })) return false;
    if (isPerspNewDrag(state)) return state.mode === "edit-persp";
    if (!edit.customCorners || !edit.corners) return false;
    if (state.mode === "edit-persp") return true;
    return hasActivePerspective(edit, srcW, srcH);
  }

  function shouldDrawLensCenter(edit, state, srcW, srcH) {
    if (edit.lensK !== 0) return true;
    if (state.mode === "edit-lens-center") return true;
    if (!edit.lensCenter) return false;
    const c = defaultLensCenter(srcW, srcH);
    return dist(edit.lensCenter, c) > 0.5;
  }

  function drawRemovePath(ctx, pts, close, scale) {
    if (!pts || pts.length < 2) return;
    const s = scale || 1;
    ctx.save();
    ctx.strokeStyle = "#c0392b";
    ctx.fillStyle = "rgba(192, 57, 43, 0.18)";
    ctx.lineWidth = 2 * s;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    if (close && pts.length >= 3) {
      ctx.closePath();
      ctx.fill();
    }
    ctx.stroke();
    ctx.restore();
  }

  function drawRemoveSelection(ctx, selection, scale) {
    if (!selection) return;
    const s = scale || 1;
    if (selection.kind === "rect") {
      const x = Math.min(selection.a.x, selection.b.x);
      const y = Math.min(selection.a.y, selection.b.y);
      const w = Math.abs(selection.b.x - selection.a.x);
      const h = Math.abs(selection.b.y - selection.a.y);
      ctx.save();
      ctx.fillStyle = "rgba(192, 57, 43, 0.18)";
      ctx.strokeStyle = "#c0392b";
      ctx.lineWidth = 2 * s;
      ctx.setLineDash([6 * s, 4 * s]);
      ctx.fillRect(x, y, w, h);
      ctx.strokeRect(x + 0.5, y + 0.5, w, h);
      ctx.restore();
      return;
    }
    drawRemovePath(ctx, selection.points, true, s);
  }

  function drawRemoveOverlays(ctx, scale) {
    const state = hooks.getState();
    const edit = state.edit;
    if (state.overlays.edit.removal) drawRemoveSelection(ctx, edit.removeSelection, scale);

    if (edit.removeDrag && edit.removeDrag.kind === "rect") {
      drawRemoveSelection(ctx, { kind: "rect", a: edit.removeDrag.startPt, b: edit.removeDrag.currentPt }, scale);
    }
    if (edit.removeLassoPoints && edit.removeLassoPoints.length >= 2) {
      drawRemovePath(ctx, edit.removeLassoPoints, edit.removeLassoPoints.length >= 3, scale);
    }
    if (edit.removePolyPoints && edit.removePolyPoints.length) {
      const pts = edit.removePolyPoints.slice();
      if (state.cursor && state.pointerInside) pts.push(state.cursor);
      drawRemovePath(ctx, pts, edit.removePolyPoints.length >= 3, scale);
      ctx.save();
      edit.removePolyPoints.forEach((pt, i) => {
        ctx.fillStyle = i === 0 && edit.removePolyPoints.length >= 3 ? "#f1c054" : "#fff";
        ctx.strokeStyle = "#c0392b";
        ctx.lineWidth = 1.5 * scale;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, (i === 0 ? 6 : 4) * scale, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });
      ctx.restore();
    }
  }

  function drawOverlays(ctx, scale) {
    const state = hooks.getState();
    if (!state.image || state.activeTab !== "edit" || !previewMeta) return;

    const s = scale;
    const edit = state.edit;
    const overlays = state.overlays.edit;
    const srcW = state.image.width;
    const srcH = state.image.height;

    const showPerspective = overlays.perspective || state.editDrag?.kind === "persp";
    const dp = showPerspective ? getPerspDisplayOverlay(state) : null;
    if (dp) {
      strokePerspQuad(ctx, dp, s);

      const activeHandle = (state.editDrag && state.editDrag.kind === "persp" && state.editDrag.handle !== "new")
        ? state.editDrag.handle
        : (state.selected && state.selected.type === "persp" ? state.selected.key : null);
      ctx.save();
      PERSP_HANDLE_KEYS.forEach((key) => {
        const p = dp[key];
        if (!p) return;
        const isCorner = CORNER_KEYS.includes(key);
        if (activeHandle === key) {
          ctx.strokeStyle = "#f1c054";
          ctx.lineWidth = 2.5 * s;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 9 * s, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.fillStyle = isCorner ? "#2a8c5f" : "#3a7ca5";
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 1.5 * s;
        ctx.beginPath();
        ctx.arc(p.x, p.y, isCorner ? 5 * s : 4.5 * s, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });
      ctx.restore();
    }

    if (overlays.lensCenter && edit.lensCenter && shouldDrawLensCenter(edit, state, srcW, srcH)) {
      const p = previewMeta.mapSourceToDisplay(edit.lensCenter);
      if (p) drawHandle(ctx, p, "#a25d12", "C", s, state.mode === "edit-lens-center");
    }

    const showCrop = overlays.crop || state.editDrag?.kind === "crop";
    if (showCrop && edit.crop && previewCanvas && !hasActivePerspective(edit, srcW, srcH)) {
      const crop = edit.crop;
      ctx.save();
      ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
      ctx.fillRect(0, 0, previewCanvas.width, crop.y);
      ctx.fillRect(0, crop.y, crop.x, crop.h);
      ctx.fillRect(crop.x + crop.w, crop.y, previewCanvas.width - crop.x - crop.w, crop.h);
      ctx.fillRect(0, crop.y + crop.h, previewCanvas.width, previewCanvas.height - crop.y - crop.h);
      ctx.strokeStyle = "#f1c054";
      ctx.lineWidth = 2 * s;
      ctx.setLineDash([]);
      ctx.strokeRect(crop.x + 0.5, crop.y + 0.5, crop.w - 1, crop.h - 1);

      if (state.mode === "edit-crop") {
        const handles = [
          { id: "nw", x: crop.x, y: crop.y },
          { id: "ne", x: crop.x + crop.w, y: crop.y },
          { id: "se", x: crop.x + crop.w, y: crop.y + crop.h },
          { id: "sw", x: crop.x, y: crop.y + crop.h },
          { id: "n", x: crop.x + crop.w / 2, y: crop.y },
          { id: "s", x: crop.x + crop.w / 2, y: crop.y + crop.h },
          { id: "e", x: crop.x + crop.w, y: crop.y + crop.h / 2 },
          { id: "w", x: crop.x, y: crop.y + crop.h / 2 }
        ];
        handles.forEach((h) => {
          ctx.fillStyle = "#f1c054";
          ctx.strokeStyle = "#fff";
          ctx.lineWidth = 1.5 * s;
          ctx.beginPath();
          ctx.arc(h.x, h.y, 5 * s, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        });
      }
      ctx.restore();
    }

    drawRemoveOverlays(ctx, s);
  }

  function drawHandle(ctx, p, color, label, s, active) {
    const r = 7 * s;
    if (active) {
      ctx.save();
      ctx.strokeStyle = "#f1c054";
      ctx.lineWidth = 2.5 * s;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r + 4 * s, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    ctx.save();
    ctx.fillStyle = color;
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 1.5 * s;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    if (label) {
      ctx.font = `bold ${11 * s}px system-ui, sans-serif`;
      ctx.fillStyle = "#fff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, p.x, p.y);
    }
    ctx.restore();
  }

  function findCropHandle(p, crop) {
    if (!crop) return null;
    const tol = 10;
    const handles = [
      { id: "nw", x: crop.x, y: crop.y },
      { id: "ne", x: crop.x + crop.w, y: crop.y },
      { id: "se", x: crop.x + crop.w, y: crop.y + crop.h },
      { id: "sw", x: crop.x, y: crop.y + crop.h },
      { id: "n", x: crop.x + crop.w / 2, y: crop.y },
      { id: "s", x: crop.x + crop.w / 2, y: crop.y + crop.h },
      { id: "e", x: crop.x + crop.w, y: crop.y + crop.h / 2 },
      { id: "w", x: crop.x, y: crop.y + crop.h / 2 }
    ];
    for (const h of handles) {
      if (Math.hypot(p.x - h.x, p.y - h.y) <= tol) return h.id;
    }
    if (p.x >= crop.x && p.x <= crop.x + crop.w && p.y >= crop.y && p.y <= crop.y + crop.h) {
      return "move";
    }
    return null;
  }

  function applyCropDrag(state, handle, startCrop, startPt, curPt) {
    const maxW = previewCanvas ? previewCanvas.width : (state.image ? state.image.width : 1);
    const maxH = previewCanvas ? previewCanvas.height : (state.image ? state.image.height : 1);

    if (handle === "new") {
      let x = Math.min(startPt.x, curPt.x);
      let y = Math.min(startPt.y, curPt.y);
      let w = Math.abs(curPt.x - startPt.x);
      let h = Math.abs(curPt.y - startPt.y);
      w = Math.max(w, 8);
      h = Math.max(h, 8);
      x = clamp(x, 0, maxW - w);
      y = clamp(y, 0, maxH - h);
      w = clamp(w, 8, maxW - x);
      h = clamp(h, 8, maxH - y);
      clearPerspective(state);
      state.edit.crop = { x, y, w, h };
      state.edit.cropAwaitingDraw = false;
      return;
    }

    const dx = curPt.x - startPt.x;
    const dy = curPt.y - startPt.y;
    let { x, y, w, h } = { ...startCrop };
    if (handle === "move") {
      x = clamp(x + dx, 0, maxW - w);
      y = clamp(y + dy, 0, maxH - h);
    } else {
      if (handle.includes("w")) { x += dx; w -= dx; }
      if (handle.includes("e")) { w += dx; }
      if (handle.includes("n")) { y += dy; h -= dy; }
      if (handle.includes("s")) { h += dy; }
      if (w < 8) w = 8;
      if (h < 8) h = 8;
      x = clamp(x, 0, maxW - w);
      y = clamp(y, 0, maxH - h);
      w = clamp(w, 8, maxW - x);
      h = clamp(h, 8, maxH - y);
    }
    clearPerspective(state);
    state.edit.crop = { x, y, w, h };
  }

  function findPerspHandle(p, state) {
    if (!state.edit.customCorners || !state.edit.corners || !previewMeta || !state.image) return null;
    const srcW = state.image.width;
    const srcH = state.image.height;
    const corners = getEffectiveCorners(state.edit, srcW, srcH);
    const tol = 12;
    for (const key of PERSP_HANDLE_KEYS) {
      const dp = previewMeta.mapSourceToDisplay(corners[key]);
      if (dp && Math.hypot(p.x - dp.x, p.y - dp.y) <= tol) return key;
    }
    return null;
  }

  function findPerspHandleHit(p) {
    const state = hooks.getState();
    if (!state.image || state.activeTab !== "edit") return null;
    if (!state.overlays.edit.perspective) return null;
    if (!shouldDrawPerspectiveOverlay(state.edit, state, state.image.width, state.image.height)) {
      return null;
    }
    ensurePreview(true);
    return findPerspHandle(p, state);
  }

  function getPerspHandleDisplayPoint(key) {
    const state = hooks.getState();
    if (!state.image || !state.edit.corners || !PERSP_HANDLE_KEYS.includes(key)) return null;
    ensurePreview(false);
    if (!previewMeta) return null;
    const corners = getEffectiveCorners(state.edit, state.image.width, state.image.height);
    return previewMeta.mapSourceToDisplay(corners[key]);
  }

  function movePerspHandleBy(key, dx, dy) {
    const state = hooks.getState();
    if (!state.image || !state.edit.corners || !PERSP_HANDLE_KEYS.includes(key)) return false;
    ensurePreview(true);
    if (!previewMeta) return false;
    const corners = getEffectiveCorners(state.edit, state.image.width, state.image.height);
    const dp = previewMeta.mapSourceToDisplay(corners[key]);
    if (!dp) return false;
    const srcPt = previewMeta.mapDisplayToSource({ x: dp.x + dx, y: dp.y + dy });
    if (!srcPt) return false;
    clearCrop(state);
    state.edit.corners[key] = srcPt;
    state.edit.customCorners = true;
    markPreviewDirty();
    return true;
  }

  function drawZoomPerspOverlay(zoomCtx, sx, sy, k, marker) {
    const state = hooks.getState();
    if (!state.image || !previewMeta) return;
    if (!state.overlays.edit.perspective && state.editDrag?.kind !== "persp") return;
    ensurePreview(false);
    const dp = getPerspDisplayOverlay(state);
    if (!dp) return;

    const toZoom = (p) => ({ x: (p.x - sx) * k, y: (p.y - sy) * k });
    const zdp = {};
    PERSP_HANDLE_KEYS.forEach((key) => {
      if (dp[key]) zdp[key] = toZoom(dp[key]);
    });

    zoomCtx.save();
    zoomCtx.strokeStyle = "rgba(46, 140, 95, 0.85)";
    zoomCtx.lineWidth = 1.5;
    zoomCtx.setLineDash([6, 4]);
    zoomCtx.beginPath();
    if (zdp.tl) zoomCtx.moveTo(zdp.tl.x, zdp.tl.y);
    if (zdp.tm) zoomCtx.quadraticCurveTo(zdp.tm.x, zdp.tm.y, zdp.tr.x, zdp.tr.y);
    else if (zdp.tr) zoomCtx.lineTo(zdp.tr.x, zdp.tr.y);
    if (zdp.rm) zoomCtx.quadraticCurveTo(zdp.rm.x, zdp.rm.y, zdp.br.x, zdp.br.y);
    else if (zdp.br) zoomCtx.lineTo(zdp.br.x, zdp.br.y);
    if (zdp.bm) zoomCtx.quadraticCurveTo(zdp.bm.x, zdp.bm.y, zdp.bl.x, zdp.bl.y);
    else if (zdp.bl) zoomCtx.lineTo(zdp.bl.x, zdp.bl.y);
    if (zdp.lm) zoomCtx.quadraticCurveTo(zdp.lm.x, zdp.lm.y, zdp.tl.x, zdp.tl.y);
    else if (zdp.tl) zoomCtx.lineTo(zdp.tl.x, zdp.tl.y);
    zoomCtx.closePath();
    zoomCtx.stroke();
    zoomCtx.restore();

    PERSP_HANDLE_KEYS.forEach((key) => {
      const p = dp[key];
      if (!p) return;
      const isCorner = CORNER_KEYS.includes(key);
      const color = isCorner ? "#2a8c5f" : "#3a7ca5";
      const selected = state.selected
        && state.selected.type === "persp"
        && state.selected.key === key;
      marker(p, color, color, selected);
    });
  }

  function mapDisplayPointToSource(p) {
    if (!previewMeta) return null;
    return previewMeta.mapDisplayToSource(p);
  }

  function applyPerspHandleDrag(state, handle, p) {
    const srcPt = mapDisplayPointToSource(p);
    if (!srcPt || !state.edit.corners) return;
    clearCrop(state);
    state.edit.corners[handle] = srcPt;
    state.edit.customCorners = true;
  }

  function applyPerspNewDrag(state, startPt, curPt) {
    if (!previewMeta || !state.image) return;
    const x1 = Math.min(startPt.x, curPt.x);
    const y1 = Math.min(startPt.y, curPt.y);
    const x2 = Math.max(startPt.x, curPt.x);
    const y2 = Math.max(startPt.y, curPt.y);
    if (Math.abs(x2 - x1) < 8 || Math.abs(y2 - y1) < 8) return;
    const tl = mapDisplayPointToSource({ x: x1, y: y1 });
    const tr = mapDisplayPointToSource({ x: x2, y: y1 });
    const br = mapDisplayPointToSource({ x: x2, y: y2 });
    const bl = mapDisplayPointToSource({ x: x1, y: y2 });
    if (!tl || !tr || !br || !bl) return;
    clearCrop(state);
    state.edit.corners = {
      tl,
      tr,
      br,
      bl,
      tm: midpoint(tl, tr),
      rm: midpoint(tr, br),
      bm: midpoint(bl, br),
      lm: midpoint(tl, bl)
    };
    state.edit.customCorners = true;
    state.edit.perspAwaitingDraw = false;
  }

  let editDragMove = null;
  let editDragEnd = null;

  function stopEditDragListeners() {
    if (editDragMove) {
      window.removeEventListener("mousemove", editDragMove);
      editDragMove = null;
    }
    if (editDragEnd) {
      window.removeEventListener("mouseup", editDragEnd);
      editDragEnd = null;
    }
  }

  function startEditDragListeners() {
    stopEditDragListeners();
    editDragMove = (e) => {
      const state = hooks.getState();
      if (!state.editDrag || !hooks.clientToImage) return;
      handleMouseMove(hooks.clientToImage(e));
    };
    editDragEnd = () => {
      stopEditDragListeners();
      handleMouseUp();
    };
    window.addEventListener("mousemove", editDragMove);
    window.addEventListener("mouseup", editDragEnd);
  }

  function handleCanvasClick(p) {
    const state = hooks.getState();
    if (!state.image || state.activeTab !== "edit") return false;
    ensurePreview(true);

    const mode = state.mode;
    if (mode === "edit-remove-poly") {
      const pts = state.edit.removePolyPoints;
      if (pts.length >= 3) {
        const first = pts[0];
        const closeR = REMOVE_POLY_CLOSE_RADIUS_PX * (hooks.displayScale ? hooks.displayScale() : 1);
        if (Math.hypot(p.x - first.x, p.y - first.y) <= closeR) {
          state.edit.removeSelection = { kind: "poly", points: pts.slice() };
          state.edit.removePolyPoints = [];
          updateRemoveButtons(state);
          hooks.flashStatus("Cleanup polygon selected. Press Delete to remove those pixels.");
          hooks.refreshAll();
          return true;
        }
      }
      pts.push({ x: p.x, y: p.y });
      hooks.redrawCanvas();
      return true;
    }

    if (mode === "edit-crop" || mode === "edit-persp") {
      return true;
    }

    if (mode === "edit-bg-pick") {
      const sampleSource = previewMeta.preChromaCanvas || previewCanvas;
      if (!sampleSource) return true;
      const sample = sampleCanvasPixel(sampleSource, p.x, p.y);
      if (!addTransparencyKey(state, sample)) return true;
      hooks.flashStatus(`Added ${rgbToHex(sample.r, sample.g, sample.b)} to background removal.`);
      hooks.refreshAll();
      return true;
    }

    const srcPt = previewMeta.mapDisplayToSource(p);
    if (!srcPt) return true;

    if (mode === "edit-lens-center") {
      state.edit.lensCenter = srcPt;
      markPreviewDirty();
      hooks.refreshAll();
      return true;
    }

    return false;
  }

  function startRemoveDrag(state, kind, p) {
    state.editDrag = { kind: "remove", moved: false };
    state.edit.removeDrag = {
      kind,
      startPt: { x: p.x, y: p.y },
      currentPt: { x: p.x, y: p.y },
      moved: false
    };
    if (kind === "lasso") {
      state.edit.removeLassoPoints = [{ x: p.x, y: p.y }];
    }
    state.cursor = { x: p.x, y: p.y };
    state.pointerInside = true;
    startEditDragListeners();
  }

  function handleMouseDown(p) {
    const state = hooks.getState();
    if (!state.image || state.activeTab !== "edit") return false;
    ensurePreview(true);

    if (state.mode === "edit-remove-rect") {
      startRemoveDrag(state, "rect", p);
      if (hooks.updateModeBar) hooks.updateModeBar();
      return true;
    }

    if (state.mode === "edit-remove-lasso") {
      startRemoveDrag(state, "lasso", p);
      if (hooks.updateModeBar) hooks.updateModeBar();
      return true;
    }

    if (state.mode === "edit-crop") {
      clearPerspective(state);
      const handle = state.overlays.edit.crop && state.edit.crop ? findCropHandle(p, state.edit.crop) : null;
      if (handle) {
        state.editDrag = { kind: "crop", handle, startPt: p, startCrop: { ...state.edit.crop }, moved: false };
      } else if (state.edit.cropAwaitingDraw || !state.edit.crop) {
        state.editDrag = { kind: "crop", handle: "new", startPt: p, startCrop: null, moved: false };
      } else {
        return true;
      }
      state.cursor = { x: p.x, y: p.y };
      state.pointerInside = true;
      startEditDragListeners();
      if (hooks.updateModeBar) hooks.updateModeBar();
      return true;
    }

    if (state.mode === "edit-persp") {
      const handle = state.overlays.edit.perspective ? findPerspHandle(p, state) : null;
      if (handle) {
        state.selected = { type: "persp", key: handle };
        state.editDrag = { kind: "persp", handle, startPt: p, moved: false };
        state.cursor = { x: p.x, y: p.y };
        state.pointerInside = true;
        startEditDragListeners();
        if (hooks.updateModeBar) hooks.updateModeBar();
        return true;
      }
      if (state.edit.perspAwaitingDraw) {
        state.selected = null;
        state.editDrag = { kind: "persp", handle: "new", startPt: p, moved: false };
        state.cursor = { x: p.x, y: p.y };
        state.pointerInside = true;
        startEditDragListeners();
        if (hooks.updateModeBar) hooks.updateModeBar();
        return true;
      }
      return true;
    }

    return false;
  }

  function handleMouseMove(p) {
    const state = hooks.getState();
    if (!state.editDrag) return false;
    if (state.edit.removeDrag) {
      state.edit.removeDrag.currentPt = { x: p.x, y: p.y };
      state.edit.removeDrag.moved = true;
      if (state.edit.removeDrag.kind === "lasso") {
        const pts = state.edit.removeLassoPoints;
        const last = pts[pts.length - 1];
        if (!last || Math.hypot(p.x - last.x, p.y - last.y) >= 1.5) {
          pts.push({ x: p.x, y: p.y });
        }
      }
    } else if (state.editDrag.kind === "crop") {
      applyCropDrag(state, state.editDrag.handle, state.editDrag.startCrop, state.editDrag.startPt, p);
    } else if (state.editDrag.kind === "persp") {
      if (state.editDrag.handle === "new") {
        applyPerspNewDrag(state, state.editDrag.startPt, p);
      } else {
        applyPerspHandleDrag(state, state.editDrag.handle, p);
      }
    }
    state.editDrag.moved = true;
    state.cursor = { x: p.x, y: p.y };
    state.pointerInside = true;
    hooks.redrawCanvas();
    return true;
  }

  function handleMouseUp() {
    const state = hooks.getState();
    if (!state.editDrag && !state.edit.removeDrag) return false;
    if (state.edit.removeDrag) {
      const drag = state.edit.removeDrag;
      const moved = drag.moved;
      const kind = drag.kind;
      state.edit.removeDrag = null;
      state.editDrag = null;
      stopEditDragListeners();
      if (moved) {
        if (kind === "rect") {
          state.edit.removeSelection = {
            kind: "rect",
            a: drag.startPt,
            b: drag.currentPt
          };
        } else {
          const pts = state.edit.removeLassoPoints.slice();
          if (pts.length >= 3) {
            state.edit.removeSelection = { kind: "lasso", points: pts };
          }
          state.edit.removeLassoPoints = [];
        }
        if (state.edit.removeSelection) {
          hooks.flashStatus("Cleanup region selected. Press Delete to remove those pixels.");
        }
        state.suppressNextClick = true;
        updateRemoveButtons(state);
        hooks.refreshAll();
      } else {
        cancelRemoveSelection(state, false);
      }
      if (hooks.updateModeBar) hooks.updateModeBar();
      return true;
    }
    const { moved, handle, kind } = state.editDrag;
    state.editDrag = null;
    stopEditDragListeners();
    if (kind === "crop") {
      if (!moved && handle === "new") {
        state.edit.crop = null;
      } else {
        syncCropFieldsFromEdit(state);
        if (moved) {
          state.suppressNextClick = true;
          markPreviewDirty();
          hooks.refreshAll();
        }
      }
      if (hooks.updateModeBar) hooks.updateModeBar();
    } else if (kind === "persp") {
      if (moved) {
        state.suppressNextClick = true;
        previewDirty = true;
        hooks.refreshAll();
      } else if (hooks.updateModeBar) {
        hooks.updateModeBar();
      }
    }
    return true;
  }

  function cancelEditDrag() {
    stopEditDragListeners();
    const state = hooks.getState();
    state.editDrag = null;
    cancelRemoveSelection(state, false);
  }

  function cancelPerspectiveRegion() {
    const state = hooks.getState();
    if (!state.image) return;
    stopEditDragListeners();
    state.editDrag = null;
    state.edit.perspAwaitingDraw = true;
    state.edit.corners = null;
    state.edit.customCorners = false;
    if (state.selected && state.selected.type === "persp") {
      state.selected = null;
    }
    markPreviewDirty();
    hooks.flashStatus("Perspective region cancelled.");
    hooks.refreshAll();
  }

  function cancelCropRegion() {
    const state = hooks.getState();
    if (!state.image) return;
    stopEditDragListeners();
    state.editDrag = null;
    state.edit.crop = null;
    state.edit.cropAwaitingDraw = true;
    markPreviewDirty();
    hooks.flashStatus("Crop region cancelled.");
    hooks.refreshAll();
  }

  function hasActiveRegionAction(state) {
    if (!state.image || state.activeTab !== "edit") return false;
    if (state.editDrag && (state.editDrag.kind === "crop" || state.editDrag.kind === "persp")) {
      return true;
    }
    if (state.mode === "edit-crop" && state.edit.crop) {
      return true;
    }
    if (state.mode === "edit-persp" && state.edit.corners && state.edit.customCorners) {
      return true;
    }
    return false;
  }

  function cancelActiveRegion() {
    const state = hooks.getState();
    if (state.mode === "edit-crop") {
      cancelCropRegion();
      return true;
    }
    if (state.mode === "edit-persp") {
      cancelPerspectiveRegion();
      return true;
    }
    return false;
  }

  function applyActiveRegionEdit(mode) {
    const state = hooks.getState();
    if (!state.image) return false;
    stopEditDragListeners();
    state.editDrag = null;

    if (mode === "edit-crop") {
      if (!hasActiveCrop(state.edit, state.image)) {
        hooks.flashStatus("Draw a crop region first, then click Crop region again to apply.");
        hooks.refreshAll();
        return true;
      }
    } else if (mode === "edit-persp") {
      if (!hasActivePerspective(state.edit, state.image.width, state.image.height)) {
        hooks.flashStatus("Draw a perspective region first, then click Correct perspective again to apply.");
        hooks.refreshAll();
        return true;
      }
    } else {
      return false;
    }

    applyEdits();
    return true;
  }

  function onEditModeChange(mode) {
    const state = hooks.getState();
    if (!state.image) return;
    if (!isRemoveMode(mode)) {
      cancelRemoveSelection(state, false);
    } else {
      state.edit.removePolyPoints = [];
      state.edit.removeLassoPoints = [];
      state.edit.removeDrag = null;
    }
    if (mode === "edit-persp") {
      previewDirty = true;
      clearCrop(state);
      if (!state.edit.customCorners || !state.edit.corners) {
        state.edit.perspAwaitingDraw = true;
        state.edit.corners = null;
        state.edit.customCorners = false;
      } else {
        state.edit.perspAwaitingDraw = false;
      }
    } else if (mode === "edit-crop") {
      previewDirty = true;
      clearPerspective(state);
      state.edit.perspAwaitingDraw = false;
      if (!state.edit.crop) {
        state.edit.cropAwaitingDraw = true;
      } else {
        state.edit.cropAwaitingDraw = false;
      }
    }
    hooks.refreshAll();
  }

  function handleEscape(state) {
    if (!state || !state.edit) return false;
    if (state.edit.removePolyPoints.length || state.edit.removeLassoPoints.length || state.edit.removeDrag) {
      cancelRemoveSelection(state, false);
      stopEditDragListeners();
      return true;
    }
    if (state.edit.removeSelection) {
      cancelRemoveSelection(state, true);
      return true;
    }
    return false;
  }

  function remapAllPoints(mapFn) {
    const state = hooks.getState();
    const CALIBRATION_KEYS = hooks.CALIBRATION_KEYS;
    CALIBRATION_KEYS.forEach((k) => {
      if (state.calibration[k]) {
        const np = mapFn(state.calibration[k]);
        state.calibration[k] = np;
      }
    });
    state.points = state.points.map(mapFn).filter(Boolean);
    if (state.scale.a) state.scale.a = mapFn(state.scale.a);
    if (state.scale.b) state.scale.b = mapFn(state.scale.b);
    hooks.remapMeasurements(mapFn);
  }

  function applyEdits() {
    const state = hooks.getState();
    if (!state.image) return;
    const srcW = state.image.width;
    const srcH = state.image.height;
    const shouldBakePerspective = hasActivePerspective(state.edit, srcW, srcH);
    ensurePreview(true, { applyPerspective: shouldBakePerspective });
    if (!previewCanvas || !previewMeta) return;

    const mapFn = (pt) => previewMeta.mapSourceToFinal(pt);

    remapAllPoints(mapFn);
    state.image = cloneCanvas(bakeNewBackground(previewMeta.finalCanvas || previewMeta.preChromaCanvas || previewCanvas, state));
    state.image._hasAlpha = canvasHasAlpha(state.image);
    resetEditState(state, true);
    previewDirty = true;
    ensurePreview(true);
    hooks.flashStatus("Edits applied to the working image.");
    hooks.refreshAll();
  }

  function selectionMaskContains(selection, x, y) {
    if (!selection) return false;
    if (selection.kind === "rect") {
      const left = Math.min(selection.a.x, selection.b.x);
      const right = Math.max(selection.a.x, selection.b.x);
      const top = Math.min(selection.a.y, selection.b.y);
      const bottom = Math.max(selection.a.y, selection.b.y);
      return x >= left && x <= right && y >= top && y <= bottom;
    }
    return selection.points && selection.points.length >= 3
      ? pointInPolygon(x, y, selection.points)
      : false;
  }

  function clearSelectionFromCanvas(src, selection) {
    const out = cloneCanvas(src);
    const outCtx = out.getContext("2d");
    const imageData = outCtx.getImageData(0, 0, out.width, out.height);
    const data = imageData.data;
    for (let y = 0; y < out.height; y++) {
      for (let x = 0; x < out.width; x++) {
        if (!selectionMaskContains(selection, x + 0.5, y + 0.5)) continue;
        const i = (y * out.width + x) * 4;
        data[i] = 0;
        data[i + 1] = 0;
        data[i + 2] = 0;
        data[i + 3] = 0;
      }
    }
    outCtx.putImageData(imageData, 0, 0);
    out._hasAlpha = true;
    return out;
  }

  function deleteSelectedPixels() {
    const state = hooks.getState();
    if (!state.image || !state.edit || !state.edit.removeSelection) {
      if (hooks.flashStatus) hooks.flashStatus("Select a cleanup region first.");
      return false;
    }
    const srcW = state.image.width;
    const srcH = state.image.height;
    const shouldBakePerspective = hasActivePerspective(state.edit, srcW, srcH);
    ensurePreview(true, { applyPerspective: shouldBakePerspective });
    if (!previewMeta) return false;

    const base = previewMeta.finalCanvas || previewMeta.preChromaCanvas || previewCanvas || state.image;
    const cleared = clearSelectionFromCanvas(base, state.edit.removeSelection);
    const mapFn = (pt) => previewMeta.mapSourceToFinal(pt);

    remapAllPoints(mapFn);
    state.image = cleared;
    state.image._hasAlpha = true;
    resetEditState(state, true);
    previewDirty = true;
    ensurePreview(true);
    updateRemoveButtons(state);
    updateCanvasWrapAlpha();
    hooks.flashStatus("Selected pixels removed.");
    hooks.refreshAll();
    return true;
  }

  function revertToOriginal() {
    const state = hooks.getState();
    if (!state.originalImage) {
      hooks.flashStatus("No original image to revert to.");
      return;
    }
    if (!window.confirm(
      "Restore the image to its originally loaded state? This clears all pending edits, "
      + "calibration points, digitized data, and measurements."
    )) {
      return;
    }
    state.image = cloneCanvas(state.originalImage);
    state.selected = null;
    state.editDrag = null;
    state.pendingMeasurement = null;
    canvasResizeFromImage(state);
    hooks.clearAnnotationState();
    resetEditState(state, true);
    previewDirty = true;
    ensurePreview(true);
    hooks.flashStatus("Reverted to the originally loaded image.");
    hooks.refreshAll();
  }

  function canvasResizeFromImage(state) {
    if (!hooks.setCanvasSize || !state.image) return;
    hooks.setCanvasSize(state.image.width, state.image.height);
  }

  function exportImageBlob(done) {
    const state = hooks.getState();
    if (!state.image) return;
    const out = getExportCanvas();
    if (!out) return;
    out.toBlob((blob) => {
      if (!blob) {
        hooks.flashStatus("Could not export the image.");
        return;
      }
      done(blob);
    }, "image/png");
  }

  function saveImage() {
    exportImageBlob((blob) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "edited-plot.png";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    });
  }

  async function copyImageToClipboard() {
    const state = hooks.getState();
    if (!state.image) return;
    const out = getExportCanvas();
    if (!out) return;
    if (!navigator.clipboard || typeof ClipboardItem === "undefined") {
      hooks.flashStatus("Clipboard image copy is not supported in this browser.");
      return;
    }
    try {
      const item = new ClipboardItem({
        "image/png": new Promise((resolve, reject) => {
          out.toBlob((blob) => {
            if (!blob) reject(new Error("Could not encode image"));
            else resolve(blob);
          }, "image/png");
        })
      });
      await navigator.clipboard.write([item]);
      hooks.flashStatus("Image copied to clipboard.");
    } catch (err) {
      hooks.flashStatus("Could not copy to the clipboard.");
    }
  }

  function onImageLoaded() {
    const state = hooks.getState();
    state.originalImage = cloneCanvas(state.image);
    resetEditState(state, true);
    initCorners(state);
    previewDirty = true;
  }

  function onImageCleared() {
    previewCanvas = null;
    previewMeta = null;
    previewDirty = true;
  }

  function onTabEnter() {
    previewDirty = true;
    ensurePreview(true);
    hooks.refreshAll();
  }

  function onTabLeave() {
    previewDirty = true;
    previewCanvas = null;
    previewMeta = null;
  }

  function getDisplaySize() {
    ensurePreview(true);
    if (previewCanvas) return { width: previewCanvas.width, height: previewCanvas.height };
    const state = hooks.getState();
    if (!state.image) return { width: 0, height: 0 };
    return { width: state.image.width, height: state.image.height };
  }

  function wireControls() {
    function resetParam(state, spec) {
      const v = spec.default;
      state.edit[spec.key] = v;
      if (els[spec.key]) els[spec.key].value = String(v);
      if (els[spec.key + "Range"]) els[spec.key + "Range"].value = String(v);
      markPreviewDirty();
      hooks.refreshAll();
    }

    function wireParamSpecs(specs) {
      specs.forEach((spec) => {
        els[spec.key] = document.getElementById(spec.num);
        els[spec.key + "Range"] = document.getElementById(spec.range);
        const onChange = () => {
          const state = hooks.getState();
          syncParamsFromInputs(state);
          markPreviewDirty();
          hooks.refreshAll();
        };
        if (els[spec.key]) els[spec.key].addEventListener("change", onChange);
        if (els[spec.key + "Range"]) {
          els[spec.key + "Range"].addEventListener("input", () => {
            if (els[spec.key]) els[spec.key].value = els[spec.key + "Range"].value;
            const state = hooks.getState();
            syncParamsFromInputs(state, { fromRange: true });
            markPreviewDirty();
            hooks.refreshAll();
          });
        }
        const numEl = els[spec.key];
        if (!numEl) return;
        const controls = numEl.closest(".digitizer-edit-param-controls");
        if (!controls || controls.querySelector(".digitizer-edit-param-reset")) return;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "tool-inline-button digitizer-edit-param-reset";
        btn.textContent = "Reset";
        btn.title = `Reset to ${spec.default}`;
        const label = numEl.closest(".digitizer-edit-param")?.querySelector("label");
        if (label) btn.setAttribute("aria-label", `Reset ${label.textContent}`);
        btn.addEventListener("click", () => resetParam(hooks.getState(), spec));
        controls.appendChild(btn);
      });
    }

    wireParamSpecs(PARAM_SPECS);

    document.querySelectorAll('input[name="dig-edit-moire-method"]').forEach((el) => {
      el.addEventListener("change", () => {
        const state = hooks.getState();
        syncMoireMethodFromInputs(state);
        markPreviewDirty();
        hooks.refreshAll();
      });
    });

    els.cropX = document.getElementById("dig-edit-crop-x");
    els.cropY = document.getElementById("dig-edit-crop-y");
    els.cropW = document.getElementById("dig-edit-crop-w");
    els.cropH = document.getElementById("dig-edit-crop-h");
    els.readout = document.getElementById("dig-edit-readout");
    els.bgColor = document.getElementById("dig-edit-bg-color");
    els.bgHex = document.getElementById("dig-edit-bg-hex");
    els.bgKeyList = document.getElementById("dig-edit-bg-key-list");
    els.transparencyEnabled = document.getElementById("dig-edit-bg-enabled");
    els.transparencyPreviewBgEnabled = document.getElementById("dig-edit-bg-preview-enabled");
    els.transparencyPreviewBgColor = document.getElementById("dig-edit-bg-preview-color");
    els.transparencyPreviewBgHex = document.getElementById("dig-edit-bg-preview-hex");
    els.deleteSelection = document.getElementById("dig-edit-delete-selection");
    els.clearSelection = document.getElementById("dig-edit-clear-selection");

    if (els.deleteSelection) {
      els.deleteSelection.addEventListener("click", deleteSelectedPixels);
    }
    if (els.clearSelection) {
      els.clearSelection.addEventListener("click", () => {
        cancelRemoveSelection(hooks.getState(), true);
        hooks.refreshAll();
      });
    }
    updateRemoveButtons(hooks.getState());

    if (els.transparencyPreviewBgEnabled) {
      els.transparencyPreviewBgEnabled.addEventListener("change", () => {
        syncPreviewBgFromInputs(hooks.getState());
        markPreviewDirty();
        hooks.refreshAll();
      });
    }

    if (els.transparencyPreviewBgColor && els.transparencyPreviewBgHex) {
      const onPreviewBgColorChange = () => {
        syncPreviewBgFromInputs(hooks.getState());
        markPreviewDirty();
        hooks.refreshAll();
      };
      els.transparencyPreviewBgColor.addEventListener("input", () => {
        els.transparencyPreviewBgHex.value = els.transparencyPreviewBgColor.value;
        onPreviewBgColorChange();
      });
      els.transparencyPreviewBgHex.addEventListener("change", () => {
        const rgb = parseColorInput(els.transparencyPreviewBgHex.value);
        if (rgb) els.transparencyPreviewBgColor.value = rgbToHex(rgb.r, rgb.g, rgb.b);
        onPreviewBgColorChange();
      });
    }

    if (els.transparencyEnabled) {
      els.transparencyEnabled.addEventListener("change", () => {
        const state = hooks.getState();
        const enabling = els.transparencyEnabled.checked;
        if (enabling) {
          if (state.edit.transparencyKeys.length === 0) {
            const rgb = parseColorInput(els.bgHex && els.bgHex.value)
              || (els.bgColor ? parseColorInput(els.bgColor.value) : null);
            if (!rgb) {
              els.transparencyEnabled.checked = false;
              hooks.flashStatus("Enter a background color first.");
              return;
            }
            addTransparencyKey(state, rgb);
          } else {
            state.edit.transparencyEnabled = true;
            markPreviewDirty();
          }
        } else {
          state.edit.transparencyEnabled = false;
          markPreviewDirty();
        }
        hooks.refreshAll();
      });
    }

    wireParamSpecs(BG_PARAM_SPECS);

    if (els.bgColor && els.bgHex) {
      els.bgColor.addEventListener("input", () => {
        els.bgHex.value = els.bgColor.value;
      });
      els.bgHex.addEventListener("change", () => {
        const rgb = parseColorInput(els.bgHex.value);
        if (rgb) els.bgColor.value = rgbToHex(rgb.r, rgb.g, rgb.b);
      });
    }

    const bgAddBtn = document.getElementById("dig-edit-bg-add");
    if (bgAddBtn) {
      bgAddBtn.addEventListener("click", () => {
        const state = hooks.getState();
        const rgb = parseColorInput(els.bgHex && els.bgHex.value) || (els.bgColor ? parseColorInput(els.bgColor.value) : null);
        if (!rgb) {
          hooks.flashStatus("Enter a valid color code (e.g. #ffffff).");
          return;
        }
        if (addTransparencyKey(state, rgb)) {
          hooks.flashStatus(`Added ${rgbToHex(rgb.r, rgb.g, rgb.b)} to background removal.`);
          hooks.refreshAll();
        }
      });
    }

    const bgClearBtn = document.getElementById("dig-edit-bg-clear");
    if (bgClearBtn) {
      bgClearBtn.addEventListener("click", () => {
        const state = hooks.getState();
        state.edit.transparencyKeys = [];
        renderTransparencyKeyList(state);
        markPreviewDirty();
        hooks.refreshAll();
      });
    }

    [els.cropX, els.cropY, els.cropW, els.cropH].forEach((el) => {
      if (!el) return;
      el.addEventListener("change", () => {
        const state = hooks.getState();
        syncCropFromFields(state);
        markPreviewDirty();
        hooks.refreshAll();
      });
    });

    const resetCornersBtn = document.getElementById("dig-edit-reset-corners");
    if (resetCornersBtn) {
      resetCornersBtn.addEventListener("click", () => {
        const state = hooks.getState();
        if (!state.image) return;
        clearCrop(state);
        state.edit.corners = defaultCorners(state.image.width, state.image.height);
        state.edit.customCorners = true;
        state.edit.perspAwaitingDraw = false;
        syncInputsFromParams(state);
        markPreviewDirty();
        hooks.refreshAll();
      });
    }

    const clearCropBtn = document.getElementById("dig-edit-clear-crop");
    if (clearCropBtn) {
      clearCropBtn.addEventListener("click", () => {
        const state = hooks.getState();
        state.edit.crop = null;
        state.edit.cropAwaitingDraw = true;
        markPreviewDirty();
        hooks.refreshAll();
      });
    }

    document.getElementById("dig-edit-apply").addEventListener("click", applyEdits);
    document.getElementById("dig-edit-reset").addEventListener("click", () => {
      const state = hooks.getState();
      resetEditState(state, true);
      ensurePreview(true);
      hooks.refreshAll();
    });
    document.getElementById("dig-edit-revert").addEventListener("click", revertToOriginal);
    const copyBtn = document.getElementById("dig-edit-copy");
    if (copyBtn) copyBtn.addEventListener("click", copyImageToClipboard);
    document.getElementById("dig-edit-save").addEventListener("click", saveImage);

    const rotateBtn = document.getElementById("dig-rotate-ccw");
    const flipH = document.getElementById("dig-flip-h");
    const flipV = document.getElementById("dig-flip-v");
    if (rotateBtn) rotateBtn.addEventListener("click", () => hooks.transformImage("rotate-ccw"));
    if (flipH) flipH.addEventListener("click", () => hooks.transformImage("mirror-h"));
    if (flipV) flipV.addEventListener("click", () => hooks.transformImage("mirror-v"));
  }

  window.DigitizerImageEdit = {
    EDIT_MODES,
    init(h) {
      hooks = h;
      stateDefaults(h.getState());
      wireControls();
    },
    onImageLoaded,
    restoreState() {
      const state = hooks.getState();
      stateDefaults(state);
      state.edit.removeDrag = null;
      syncInputsFromParams(state);
      markPreviewDirty();
    },
    onImageCleared,
    onTabEnter,
    onTabLeave,
    ensurePreview,
    getPreviewCanvas() {
      return ensurePreview(false);
    },
    getDisplayCanvas() {
      const state = hooks.getState();
      if (!state.image) return null;
      if (state.activeTab === "edit" || shouldShowTransparencyPreview(state)) {
        return ensurePreview(false);
      }
      return null;
    },
    shouldShowTransparencyPreview(state) {
      return shouldShowTransparencyPreview(state);
    },
    isTransparencyActive(edit) {
      return isTransparencyActive(edit);
    },
    canvasHasAlpha,
    getAlphaPreviewBackgroundFill(state) {
      return getAlphaPreviewBackgroundFill(state);
    },
    needsAlphaCheckerboard(state, displayImage) {
      if (!state || !state.image || !displayImage) return false;
      if (isTransparencyActive(state.edit)) return true;
      if (shouldShowTransparencyPreview(state)) return true;
      if (displayImage._hasAlpha === true) return true;
      if (displayImage === state.image && state.image._hasAlpha === true) return true;
      if (displayImage._hasAlpha === false) return false;
      if (canvasHasAlpha(displayImage)) {
        displayImage._hasAlpha = true;
        return true;
      }
      displayImage._hasAlpha = false;
      return false;
    },
    getDisplaySize,
    drawOverlays,
    handleCanvasClick,
    handleMouseDown,
    handleMouseMove,
    handleMouseUp,
    handleEscape,
    cancelEditDrag,
    cancelPerspectiveRegion,
    cancelCropRegion,
    cancelActiveRegion,
    hasActiveRegionAction,
    applyActiveRegionEdit,
    onEditModeChange,
    markPreviewDirty,
    hasPendingEdits(state) {
      return hasPendingEdits(state.edit, state.image);
    },
    applyEdits,
    deleteSelectedPixels,
    saveImage,
    copyImageToClipboard,
    updateCanvasWrap: updateCanvasWrapAlpha,
    getExportCanvas,
    findPerspHandleHit,
    getPerspHandleDisplayPoint,
    movePerspHandleBy,
    drawZoomPerspOverlay,
    PERSP_HANDLE_LABELS
  };

  function stateDefaults(state) {
    state.edit = { ...defaultEditState(), ...state.edit };
    if (state.editDrag === undefined) state.editDrag = null;
    if (!state.originalImage) state.originalImage = null;
  }
})();
