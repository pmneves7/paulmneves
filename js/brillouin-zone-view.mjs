const { add, cross, dot, norm, scale, subtract } = globalThis.LaueMath;
const ZERO = [0, 0, 0];
const CARTESIAN = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const AXIS_COLORS = ["#c3333b", "#27834c", "#285dc4"];
const BASIS_LABELS = ["b₁", "b₂", "b₃"];
const clamp = (n, low, high) => Math.max(low, Math.min(high, n));

function line(ctx, a, b, color, width, dash = []) {
  if (width <= 0) return;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.setLineDash(dash);
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  ctx.setLineDash([]);
}

function arrow(ctx, start, end, color, width, minHeadSize = 8) {
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  if (length < 1) return;
  const size = Math.min(length * 0.65, Math.max(minHeadSize, width * 2.8));
  const x = (end.x - start.x) / length * size;
  const y = (end.y - start.y) / length * size;
  const base = { x: end.x - x, y: end.y - y };
  line(ctx, start, base, color, width);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(end.x, end.y);
  ctx.lineTo(base.x + y * 0.4, base.y - x * 0.4);
  ctx.lineTo(base.x - y * 0.4, base.y + x * 0.4);
  ctx.closePath();
  ctx.fill();
}

function pathPoints(sections, tolerance) {
  const points = [];
  for (const item of sections.flat()) {
    const existing = points.find(node => norm(subtract(node.point, item.point)) <= tolerance);
    if (existing) {
      if (!existing.labels.includes(item.label)) existing.labels.push(item.label);
    } else {
      points.push({ point: item.point, labels: [item.label] });
    }
  }
  return points;
}

function cameraAxes(yaw, pitch) {
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  const right = [cos, -sin, 0];
  const up = [-sin * Math.sin(pitch), -cos * Math.sin(pitch), Math.cos(pitch)];
  return { right, up, forward: cross(right, up) };
}

function compass(ctx, width, height, axes, size) {
  const factor = Math.min(size / 100, width / 100, height / 100);
  const origin = { x: 49 * factor, y: height - 48 * factor };
  ctx.font = `600 ${12 * factor}px system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const vectors = CARTESIAN.map((v, i) => ({
    x: dot(v, axes.right), y: -dot(v, axes.up), z: dot(v, axes.forward), i
  })).sort((a, b) => a.z - b.z);
  for (const { x, y, i } of vectors) {
    arrow(ctx, origin, { x: origin.x + x * 27 * factor, y: origin.y + y * 27 * factor },
      AXIS_COLORS[i], 2 * factor, 8 * factor);
    ctx.fillStyle = AXIS_COLORS[i];
    ctx.fillText("XYZ"[i], origin.x + x * 37 * factor, origin.y + y * 37 * factor);
  }
}

function outlineEdges(ctx, zone, vertices, facing, style, foreground) {
  ctx.globalAlpha = foreground ? 1 : 0.32;
  for (const [i, j] of zone.edges) {
    const belongsToFront = zone.faces.some((face, index) =>
      facing[index] && face.indices.includes(i) && face.indices.includes(j));
    if (belongsToFront === foreground) line(ctx, vertices[i], vertices[j],
      style.outlineColor, style.outlineWidth * (foreground ? 1 : 0.72));
  }
  ctx.globalAlpha = 1;
}

function renderLabels(ctx, labels, markers, width, height, center, style, offsets) {
  ctx.font = `${style.labelBold ? "700" : "500"} ${style.labelSize}px system-ui, sans-serif`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  const boxes = [];
  for (const label of labels) {
    const halfW = Math.min(width / 2, ctx.measureText(label.text).width / 2 + 5);
    const halfH = style.labelSize * 0.65 + 3;
    const anchor = label.anchor;
    const offset = offsets.get(label.id);
    let dx = anchor.x - center.x;
    let dy = anchor.y - center.y;
    if (Math.hypot(dx, dy) < 10) { dx = 1; dy = -1; }
    const direction = Math.atan2(dy, dx);
    const distance = label.id.startsWith("basis:") ? 10 : style.pointSize / 2 + 3;
    const position = (x, y) => ({
      x: clamp(x, halfW + 2, Math.max(halfW + 2, width - halfW - 2)),
      y: clamp(y, halfH + 2, Math.max(halfH + 2, height - halfH - 2))
    });
    let box;
    if (offset) {
      box = position(anchor.x + offset.x, anchor.y + offset.y);
    } else {
      let bestScore = Infinity;
      for (const turn of [0, -0.65, 0.65, -1.3, 1.3, -2.1, 2.1, Math.PI]) {
        const x = Math.cos(direction + turn);
        const y = Math.sin(direction + turn);
        const radius = distance + Math.abs(x) * halfW + Math.abs(y) * halfH;
        const candidate = position(anchor.x + x * radius, anchor.y + y * radius);
        const overlap = boxes.filter(other => Math.abs(candidate.x - other.x) < halfW + other.halfW
          && Math.abs(candidate.y - other.y) < halfH + other.halfH).length;
        const hits = markers.filter(p => Math.abs(candidate.x - p.x) < halfW + 3
          && Math.abs(candidate.y - p.y) < halfH + 3).length;
        const score = overlap * 10 + hits * 5 + Math.abs(turn)
          + Math.hypot(candidate.x - anchor.x - x * radius, candidate.y - anchor.y - y * radius) / 25;
        if (score < bestScore) {
          box = candidate;
          bestScore = score;
        }
      }
    }
    boxes.push({ ...label, ...box, halfW, halfH });
  }

  for (const box of boxes) {
    const { anchor, x, y, halfW, halfH, color } = box;
    if (!offsets.has(box.id)) continue;
    const dx = anchor.x - x;
    const dy = anchor.y - y;
    const boundary = Math.min(halfW / Math.abs(dx), halfH / Math.abs(dy));
    if (boundary >= 1) continue;
    ctx.globalAlpha = 0.62;
    line(ctx, anchor, { x: x + dx * boundary, y: y + dy * boundary }, color, 1);
    ctx.globalAlpha = 1;
  }

  for (const box of boxes) {
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 3;
    ctx.strokeText(box.text, box.x, box.y, width - 5);
    ctx.fillStyle = box.color;
    ctx.fillText(box.text, box.x, box.y, width - 5);
  }
  return boxes;
}

export class BrillouinZoneView {
  constructor(canvas, labelLayer, offsetsChanged) {
    this.canvas = canvas;
    this.labelLayer = labelLayer;
    this.offsetsChanged = offsetsChanged;
    this.camera = this.defaultCamera();
    this.offsets = new Map();
    this.buttons = new Map();
    this.pointers = new Map();
    this.style = {};
    this.attachControls();
    this.resizeObserver = new ResizeObserver(() => this.scheduleDraw());
    this.resizeObserver.observe(canvas);
  }

  defaultCamera() {
    return { ...cameraAxes(0.53, 0.43), zoom: 1, x: 0, y: 0 };
  }

  setScene(scene, { resetCamera = false, resetLabels = false } = {}) {
    this.scene = scene;
    this.points = scene ? pathPoints(scene.sections, Math.max(...scene.reciprocal.map(norm)) * 1e-9) : [];
    this.zoneRadius = scene ? Math.max(...scene.zone.vertices.map(norm), ...this.points.map(node => norm(node.point))) : 1;
    if (resetCamera) this.camera = this.defaultCamera();
    if (resetLabels) this.resetLabels();
    this.scheduleDraw();
  }

  setStyle(style) {
    this.style = style;
    this.scheduleDraw();
  }

  resetLabels() {
    this.offsets.clear();
    this.offsetsChanged(false);
    this.scheduleDraw();
  }

  resetView() {
    this.camera = this.defaultCamera();
    this.scheduleDraw();
  }

  zoom(multiplier) {
    this.camera.zoom = clamp(this.camera.zoom * multiplier, 0.25, 8);
    this.scheduleDraw();
  }

  rotate(x, y) {
    // Moving the near side right or down follows the pointer in screen space.
    const { right, up, forward } = this.camera;
    const yaw = x * 0.009;
    const pitch = y * 0.009;
    const yawForward = subtract(scale(forward, Math.cos(yaw)), scale(right, Math.sin(yaw)));
    this.camera.right = add(scale(right, Math.cos(yaw)), scale(forward, Math.sin(yaw)));
    this.camera.up = subtract(scale(up, Math.cos(pitch)), scale(yawForward, Math.sin(pitch)));
    this.camera.forward = cross(this.camera.right, this.camera.up);
    this.scheduleDraw();
  }

  pan(x, y) {
    this.camera.x += x;
    this.camera.y += y;
    this.scheduleDraw();
  }

  attachControls() {
    const canvas = this.canvas;
    canvas.addEventListener("pointerdown", event => {
      if (event.button !== 0 && event.button !== 2) return;
      this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY,
        pan: event.button === 2 || event.shiftKey });
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener("pointermove", event => {
      const previous = this.pointers.get(event.pointerId);
      if (!previous) return;
      const x = event.clientX - previous.x;
      const y = event.clientY - previous.y;
      const peer = Array.from(this.pointers.values()).find(item => item !== previous);
      if (peer) {
        const before = Math.hypot(previous.x - peer.x, previous.y - peer.y);
        const after = Math.hypot(event.clientX - peer.x, event.clientY - peer.y);
        if (before > 5 && after > 5) this.zoom(after / before);
        this.pan(x / 2, y / 2);
      } else if (previous.pan || event.shiftKey) this.pan(x, y);
      else this.rotate(x, y);
      previous.x = event.clientX;
      previous.y = event.clientY;
    });
    canvas.addEventListener("lostpointercapture", event => this.pointers.delete(event.pointerId));
    canvas.addEventListener("contextmenu", event => event.preventDefault());
    canvas.addEventListener("wheel", event => {
      event.preventDefault();
      const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1);
      this.zoom(Math.exp(-pixels * 0.001));
    }, { passive: false });
    canvas.addEventListener("keydown", event => {
      const n = 12;
      const directions = { ArrowLeft: [-n, 0], ArrowRight: [n, 0], ArrowUp: [0, -n], ArrowDown: [0, n] };
      if (directions[event.key]) {
        if (event.shiftKey) this.pan(...directions[event.key]);
        else this.rotate(...directions[event.key]);
      } else if (event.key === "+" || event.key === "=") this.zoom(1.15);
      else if (event.key === "-") this.zoom(1 / 1.15);
      else if (event.key === "Home") this.resetView();
      else return;
      event.preventDefault();
    });
  }

  scheduleDraw() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = null;
      const { clientWidth: width, clientHeight: height } = this.canvas;
      if (!width || !height) return;
      const pixelRatio = window.devicePixelRatio || 1;
      if (this.canvas.width !== Math.round(width * pixelRatio)) this.canvas.width = Math.round(width * pixelRatio);
      if (this.canvas.height !== Math.round(height * pixelRatio)) this.canvas.height = Math.round(height * pixelRatio);
      const boxes = this.draw(this.canvas.getContext("2d"), width, height, pixelRatio);
      this.updateLabelButtons(boxes);
    });
  }

  draw(ctx, width, height, pixelRatio) {
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, height);
    if (!this.scene) return [];

    const { zone, reciprocal, sections } = this.scene;
    const style = this.style;
    const camera = this.camera;
    const axes = camera;
    const showBasis = style.showBasis;
    const radius = Math.max(this.zoneRadius, showBasis ? Math.max(...reciprocal.map(norm)) : 0);
    const pixelsPerUnit = Math.min(width, height) * 0.41 * camera.zoom / radius;
    const distance = radius * 3.5;
    const center = { x: width / 2 + camera.x, y: height / 2 + camera.y };
    const project = point => {
      const z = dot(point, axes.forward);
      const perspective = style.projection === "perspective" ? distance / (distance - z) : 1;
      return { x: center.x + dot(point, axes.right) * pixelsPerUnit * perspective,
        y: center.y - dot(point, axes.up) * pixelsPerUnit * perspective, z };
    };
    const vertices = zone.vertices.map(project);
    const facing = zone.faces.map(({ indices, normal }) => dot(
      style.projection === "perspective" ? subtract(scale(axes.forward, distance), zone.vertices[indices[0]]) : axes.forward,
      normal) > 0);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";

    // Back edges and far-side faces are softened so the path stays legible.
    outlineEdges(ctx, zone, vertices, facing, style, false);
    const faces = zone.faces.map((face, i) => {
      const points = face.indices.map(index => vertices[index]);
      return { points, facing: facing[i], depth: points.reduce((sum, p) => sum + p.z, 0) / points.length };
    }).sort((a, b) => a.depth - b.depth);
    for (const face of faces) {
      ctx.globalAlpha = style.faceOpacity * (face.facing ? 1 : 0.42);
      ctx.fillStyle = style.faceColor;
      ctx.beginPath();
      face.points.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    outlineEdges(ctx, zone, vertices, facing, style, true);

    const labels = [];
    const markerPositions = [];
    if (showBasis) {
      const origin = project(ZERO);
      reciprocal.forEach((axis, i) => {
        const color = style.basisColorMode === "rgb" ? AXIS_COLORS[i] : style.basisColor;
        const stop = project(axis);
        const surface = project(scale(axis, zone.surfaceFractions[i]));
        const thickness = Math.max(0.4, 2 * style.basisThickness * pixelsPerUnit);
        if (style.basisInside !== "hidden") {
          line(ctx, origin, surface, color, thickness, style.basisInside === "dashed" ? [5, 4] : []);
        }
        arrow(ctx, surface, stop, color, thickness);
        labels.push({ id: `basis:${i}`, text: BASIS_LABELS[i], anchor: stop, color });
        markerPositions.push(stop);
      });
    }

    if (style.showPath) {
      for (const section of sections) {
        const projected = section.map(node => project(node.point));
        for (let i = 1; i < projected.length; i += 1) {
          line(ctx, projected[i - 1], projected[i], style.pathColor, style.pathWidth);
        }
      }
    }
    const pathMarkers = this.points.map(node => ({ ...node, anchor: project(node.point) }));
    pathMarkers.sort((a, b) => a.anchor.z - b.anchor.z);
    for (const { anchor, labels: names } of pathMarkers) {
      if (style.showPath && style.pointSize > 0) {
        ctx.fillStyle = style.pathColor;
        ctx.beginPath();
        ctx.arc(anchor.x, anchor.y, style.pointSize / 2, 0, 2 * Math.PI);
        ctx.fill();
      }
      if (style.showPath || style.showLabels) markerPositions.push(anchor);
      if (style.showLabels) {
        const text = names.join("|");
        labels.push({ id: `path:${text}`, text, anchor, color: style.pathColor });
      }
    }
    if (style.showCompass) compass(ctx, width, height, axes, style.compassSize);

    const visible = labels.filter(({ anchor, id }) => this.offsets.has(id)
      || (anchor.x >= 0 && anchor.x <= width && anchor.y >= 0 && anchor.y <= height));
    return renderLabels(ctx, visible, markerPositions, width, height, center, style, this.offsets);
  }

  updateLabelButtons(boxes) {
    const visible = new Set();
    for (const box of boxes) {
      visible.add(box.id);
      let button = this.buttons.get(box.id);
      if (!button) {
        button = document.createElement("button");
        button.type = "button";
        button.setAttribute("aria-label", `Move label ${box.text}`);
        this.installLabelControls(button, box.id);
        this.labelLayer.append(button);
        this.buttons.set(box.id, button);
      }
      button.box = box;
      button.style.left = `${box.x - box.halfW}px`;
      button.style.top = `${box.y - box.halfH}px`;
      button.style.width = `${box.halfW * 2}px`;
      button.style.height = `${box.halfH * 2}px`;
    }
    for (const [id, button] of this.buttons) {
      if (!visible.has(id)) {
        button.remove();
        this.buttons.delete(id);
      }
    }
  }

  installLabelControls(button, id) {
    let drag;
    const move = (x, y, anchor) => {
      this.offsets.set(id, { x: x - anchor.x, y: y - anchor.y });
      this.offsetsChanged(true);
      this.scheduleDraw();
    };
    button.addEventListener("pointerdown", event => {
      if (event.button !== 0) return;
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, box: button.box };
      button.setPointerCapture(event.pointerId);
    });
    button.addEventListener("pointermove", event => {
      if (drag?.id !== event.pointerId) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 2) return;
      drag.moved = true;
      move(drag.box.x + dx, drag.box.y + dy, drag.box.anchor);
    });
    button.addEventListener("lostpointercapture", () => { drag = null; });
    button.addEventListener("keydown", event => {
      const step = event.shiftKey ? 12 : 3;
      const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
      if (!delta) return;
      event.preventDefault();
      const { anchor, x, y } = button.box;
      const stored = this.offsets.get(id);
      move((stored ? anchor.x + stored.x : x) + delta[0],
        (stored ? anchor.y + stored.y : y) + delta[1], anchor);
    });
  }

  capture(format = "png") {
    const { clientWidth: width, clientHeight: height } = this.canvas;
    const pixelRatio = Math.max(2, window.devicePixelRatio || 1);
    const output = document.createElement("canvas");
    output.width = Math.round(width * pixelRatio);
    output.height = Math.round(height * pixelRatio);
    this.draw(output.getContext("2d"), width, height, pixelRatio);
    return new Promise((resolve, reject) => output.toBlob(blob => {
      if (blob) resolve(blob);
      else reject(new Error("The browser could not create the figure."));
    }, `image/${format}`, 0.96));
  }
}
