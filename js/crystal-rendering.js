(function () {
  "use strict";

  const cartoonStrokeWidth = 1.15;
  const cartoonInk = 0x19141c;

  function addCartoonOutline(THREE, mesh, atom) {
    const material = new THREE.MeshBasicMaterial({
      color: cartoonInk,
      side: THREE.BackSide,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1
    });
    const outline = new THREE.Mesh(mesh.geometry, material);
    const viewport = new THREE.Vector4();
    const outlineScale = { value: new THREE.Vector2() };
    outline.onBeforeRender = (renderer) => {
      renderer.getCurrentViewport(viewport);
      const pixels = cartoonStrokeWidth * renderer.getPixelRatio();
      outlineScale.value.set(2 * pixels / viewport.z, 2 * pixels / viewport.w);
    };
    material.customProgramCacheKey = () => atom ? "cartoon-atom-outline" : "cartoon-bond-outline";
    material.onBeforeCompile = (shader) => {
      shader.uniforms.cartoonOutlineScale = outlineScale;
      // Use the same radial direction for a cylinder's side and cap vertices.
      const direction = atom ? "normal" : "vec3(position.x, 0.0, position.z)";
      shader.vertexShader = "uniform vec2 cartoonOutlineScale;\n" + shader.vertexShader.replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        vec4 ray = projectionMatrix * vec4(normalMatrix * ${direction}, 0.0);
        vec2 pixelDirection = (ray.xy * gl_Position.w - gl_Position.xy * ray.w) / cartoonOutlineScale;
        gl_Position.xy += gl_Position.w * cartoonOutlineScale *
          (pixelDirection / max(length(pixelDirection), 1e-6));`
      );
    };
    mesh.add(outline);
  }

  function cartoonAtom(THREE, radius, color) {
    const geometry = new THREE.SphereGeometry(radius, 48, 32);
    const material = new THREE.MeshBasicMaterial({ color, toneMapped: false });
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = "varying vec3 cartoonNormal;\n" + shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\ncartoonNormal = normalize(normalMatrix * normal);"
      );
      shader.fragmentShader = "varying vec3 cartoonNormal;\n" + shader.fragmentShader.replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec3 n = normalize(cartoonNormal);
        float light = dot(n, normalize(vec3(-0.50, 0.59, 0.63)));
        float glint = dot(n, normalize(vec3(-0.34, 0.35, 0.87)));
        float shadowWidth = max(fwidth(light) * 0.5, 0.001);
        float glintWidth = max(fwidth(glint) * 0.5, 0.001);
        diffuseColor.rgb *= mix(0.32, 1.0, smoothstep(0.16 - shadowWidth, 0.16 + shadowWidth, light));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), smoothstep(0.987 - glintWidth, 0.987 + glintWidth, glint));`
      );
    };
    const mesh = new THREE.Mesh(geometry, material);
    addCartoonOutline(THREE, mesh, true);
    return mesh;
  }

  function addCartoonBond(THREE, parent, start, end, radius, appearance) {
    const axis = end.clone().sub(start);
    const length = axis.length();
    if (length < 1e-5) return;
    const geometry = new THREE.CylinderGeometry(radius, radius, length, 24);
    const material = new THREE.MeshBasicMaterial({ color: appearance.colorA, toneMapped: false });
    const mesh = new THREE.Mesh(geometry, material);
    const stroke = { value: cartoonStrokeWidth };
    mesh.onBeforeRender = (renderer) => {
      stroke.value = cartoonStrokeWidth * renderer.getPixelRatio();
    };
    material.onBeforeCompile = (shader) => {
      shader.uniforms.cartoonBondColor = { value: new THREE.Color(appearance.colorB ?? appearance.colorA) };
      shader.uniforms.cartoonBondInk = { value: new THREE.Color(cartoonInk) };
      shader.uniforms.cartoonBondStroke = stroke;
      shader.uniforms.cartoonEndA = { value: new THREE.Vector2(-length / 2, appearance.radiusA ?? 0) };
      shader.uniforms.cartoonEndB = { value: new THREE.Vector2(length / 2, appearance.radiusB ?? 0) };
      shader.vertexShader = "varying vec3 cartoonBondPoint;\n" + shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\ncartoonBondPoint = position;"
      );
      // Outline the visible intersection with each atom sphere on the bond surface.
      shader.fragmentShader = `
        varying vec3 cartoonBondPoint;
        uniform vec3 cartoonBondColor;
        uniform vec3 cartoonBondInk;
        uniform vec2 cartoonEndA;
        uniform vec2 cartoonEndB;
        uniform float cartoonBondStroke;

        float cartoonContact(vec2 sphere) {
          float clearance = length(cartoonBondPoint - vec3(0.0, sphere.x, 0.0)) - sphere.y;
          vec2 gradient = vec2(dFdx(clearance), dFdy(clearance));
          float pixels = clearance / max(length(gradient), 1e-6);
          return sphere.y > 0.0 ?
            1.0 - smoothstep(cartoonBondStroke - 0.5, cartoonBondStroke + 0.5, pixels) : 0.0;
        }
      ` + shader.fragmentShader.replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, cartoonBondColor, step(0.0, cartoonBondPoint.y));
        float contact = max(cartoonContact(cartoonEndA), cartoonContact(cartoonEndB));
        diffuseColor.rgb = mix(diffuseColor.rgb, cartoonBondInk, contact);`
      );
    };
    mesh.position.copy(start).add(end).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize());
    addCartoonOutline(THREE, mesh, false);
    parent.add(mesh);
  }

  function addPolyhedronFaces(THREE, parent, vertices, topology, color, opacity) {
    if (opacity <= 0) return;
    const positions = topology.triangles.flatMap((triangle) => triangle.flatMap((index) => [
      vertices[index].x, vertices[index].y, vertices[index].z
    ]));
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    const material = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.9,
      side: topology.planar ? THREE.DoubleSide : THREE.FrontSide,
      forceSinglePass: true,
      transparent: opacity < 1,
      opacity,
      depthWrite: opacity === 1
    });
    const mesh = new THREE.Mesh(geometry, material);
    geometry.computeBoundingSphere();
    // Use the hull center to sort neighboring translucent polyhedra.
    mesh.position.copy(geometry.boundingSphere.center);
    geometry.translate(-mesh.position.x, -mesh.position.y, -mesh.position.z);
    parent.add(mesh);
  }

  const latticeAxes = [["a", "#dc2626"], ["b", "#16a34a"], ["c", "#2563eb"]];

  function drawCompassArrows(ctx, origin, directions, pixelRatio, settings) {
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineWidth = Math.max(1, settings.stemThickness * 28) * pixelRatio;
    ctx.font = `600 ${Math.max(6, settings.fontSize * 0.38) * pixelRatio}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    latticeAxes.map(([axis, color]) => ({ axis, color, ...directions[axis] }))
      .sort((a, b) => a.z - b.z).forEach(({ axis, color, x, y }) => {
        const size = Math.hypot(x, y);
        const tip = { x: origin.x + x, y: origin.y - y };
        ctx.fillStyle = color;
        ctx.strokeStyle = color;
        ctx.beginPath();
        if (size < pixelRatio) {
          ctx.arc(origin.x, origin.y, ctx.lineWidth, 0, 2 * Math.PI);
          ctx.fill();
          return;
        }
        const dx = x / size;
        const dy = -y / size;
        const head = Math.min(size * 0.55, Math.max(4, settings.headLength * 26) * pixelRatio);
        const halfWidth = Math.min(size * 0.4, Math.max(3, settings.headWidth * 26) * pixelRatio / 2);
        const baseX = tip.x - head * dx;
        const baseY = tip.y - head * dy;
        ctx.moveTo(origin.x, origin.y);
        ctx.lineTo(baseX, baseY);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(tip.x, tip.y);
        ctx.lineTo(baseX - halfWidth * dy, baseY + halfWidth * dx);
        ctx.lineTo(baseX + halfWidth * dy, baseY - halfWidth * dx);
        ctx.fill();
        if (settings.labels) {
          const labelOffset = Math.min(16, Math.max(8, settings.fontSize * 0.25)) * pixelRatio;
          ctx.save();
          ctx.strokeStyle = "#fff";
          ctx.lineWidth = 3 * pixelRatio;
          ctx.strokeText(axis, tip.x + labelOffset * dx, tip.y + labelOffset * dy);
          ctx.fillText(axis, tip.x + labelOffset * dx, tip.y + labelOffset * dy);
          ctx.restore();
        }
      });
    ctx.restore();
  }

  function drawCornerCompass(canvas, vectors, orient, settings) {
    canvas.hidden = !settings.visible || settings.position !== "bottom-left";
    if (canvas.hidden) return;
    const dpr = window.devicePixelRatio || 1;
    const size = canvas.clientWidth;
    if (!size) return;
    const pixels = Math.round(size * dpr);
    if (canvas.width !== pixels || canvas.height !== pixels) {
      canvas.width = pixels;
      canvas.height = pixels;
    }
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, pixels, pixels);
    const directions = Object.fromEntries(latticeAxes.map(([axis]) => {
      const { x, y, z } = orient(vectors[axis]);
      const length = Math.hypot(x, y, z) || 1;
      const scale = pixels * 0.31 / length;
      return [axis, { x: x * scale, y: y * scale, z: z * scale }];
    }));
    drawCompassArrows(ctx, { x: pixels / 2, y: pixels / 2 }, directions, dpr, settings);
  }

  function compassLabel(THREE, label, color, fontSize) {
    const dpr = window.devicePixelRatio || 1;
    const font = Math.max(6, fontSize);
    const size = Math.max(64, Math.ceil(font * 2.4));
    const canvas = document.createElement("canvas");
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    const ctx = canvas.getContext("2d");
    ctx.scale(dpr, dpr);
    ctx.font = `600 ${font}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = 5;
    ctx.strokeStyle = "rgba(255,255,255,0.9)";
    ctx.fillStyle = color;
    ctx.strokeText(label, size / 2, size / 2);
    ctx.fillText(label, size / 2, size / 2);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthWrite: false }));
    sprite.scale.setScalar(Math.max(0.06, 0.22 * font / 32));
    return sprite;
  }

  function addCellCompass(THREE, parent, vectors, origin, scale, settings, materialForColor) {
    if (!settings.visible || settings.position !== "cell") return;
    latticeAxes.forEach(([axis, color]) => {
      const vector = vectors[axis];
      const direction = new THREE.Vector3(vector.x, vector.y, vector.z);
      const length = Math.min(0.8, Math.max(0.25, direction.length() * scale * 0.35));
      direction.normalize();
      const stemRadius = Math.max(0.002, settings.stemThickness * scale / 2);
      const headRadius = Math.max(stemRadius * 1.5, settings.headWidth * scale / 2);
      const headLength = Math.min(length * 0.55, Math.max(stemRadius * 3, settings.headLength * scale));
      const stemLength = length - headLength;
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(stemRadius, stemRadius, stemLength, 24), materialForColor(color));
      const tip = new THREE.Mesh(new THREE.ConeGeometry(headRadius, headLength, 24), materialForColor(color));
      stem.position.copy(origin).addScaledVector(direction, stemLength / 2);
      stem.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction);
      tip.position.copy(origin).addScaledVector(direction, length - headLength / 2);
      tip.quaternion.copy(stem.quaternion);
      parent.add(stem, tip);
      if (settings.labels) {
        const label = compassLabel(THREE, axis, color, settings.fontSize);
        label.position.copy(origin).addScaledVector(direction, length * 1.18);
        parent.add(label);
      }
    });
  }

  function disposeCrystalMeshes(object) {
    const geometries = new Set();
    object.traverse((child) => {
      if (child.geometry) geometries.add(child.geometry);
      if (child.material) {
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        materials.forEach((material) => {
          if (material.map) material.map.dispose();
          material.dispose();
        });
      }
    });
    geometries.forEach((geometry) => geometry.dispose());
  }

  const legendIconSize = 28;
  const legendKeys = new WeakMap();

  function drawLegendSwatches(icons, renderer, createAtom, lighting) {
    const THREE = window.THREE;
    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 10);
    camera.position.z = 3;
    const light = new THREE.DirectionalLight(lighting.color, lighting.intensity);
    light.position.fromArray(window.CrystalModel.cameraRelativeLightDirection(lighting));
    scene.add(new THREE.AmbientLight(0xffffff, lighting.ambient), light);
    const viewport = renderer.getViewport(new THREE.Vector4());
    const scissor = renderer.getScissor(new THREE.Vector4());
    const scissorTest = renderer.getScissorTest();
    const clearColor = renderer.getClearColor(new THREE.Color());
    const clearAlpha = renderer.getClearAlpha();
    const { domElement } = renderer;
    try {
      renderer.setViewport(0, 0, legendIconSize, legendIconSize);
      renderer.setScissor(0, 0, legendIconSize, legendIconSize);
      renderer.setScissorTest(true);
      renderer.setClearColor(0xffffff, 1);
      icons.forEach(({ canvas, color, radius }) => {
        const mesh = createAtom(radius / (legendIconSize / 2), color);
        scene.add(mesh);
        try {
          renderer.render(scene, camera);
          const pixels = canvas.width;
          canvas.getContext("2d").drawImage(domElement, 0, domElement.height - pixels, pixels, pixels, 0, 0, pixels, pixels);
        } finally {
          scene.remove(mesh);
          disposeCrystalMeshes(mesh);
        }
      });
    } finally {
      renderer.setViewport(viewport);
      renderer.setScissor(scissor);
      renderer.setScissorTest(scissorTest);
      renderer.setClearColor(clearColor, clearAlpha);
    }
  }

  function updateAtomLegend(legend, atoms, options) {
    const unique = new Map();
    atoms.forEach(({ element, color, radius }) => {
      const size = Math.max(0.015, Number(radius) || 0);
      const fill = color || "#999999";
      const key = JSON.stringify([element, String(fill).toLowerCase(), size]);
      if (!unique.has(key)) unique.set(key, { element, color: fill, radius: size });
    });
    legend.hidden = unique.size === 0;
    if (legend.hidden) return;
    const { renderer, createAtom, appearance, lighting, drawFallback } = options;
    const dpr = renderer ? renderer.getPixelRatio() : window.devicePixelRatio || 1;
    const key = JSON.stringify([[...unique.keys()], appearance, lighting, dpr, Boolean(renderer)]);
    if (key === legendKeys.get(legend)) return;
    const maxRadius = [...unique.values()].reduce((max, atom) => Math.max(max, atom.radius), 0);
    const list = document.createElement("ul");
    const icons = [...unique.values()].map(({ element, color, radius }) => {
      const item = document.createElement("li");
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = Math.round(legendIconSize * dpr);
      canvas.setAttribute("aria-hidden", "true");
      item.append(canvas, element);
      list.appendChild(item);
      return { canvas, color, radius: Math.max(3, radius / maxRadius * 11) };
    });
    if (renderer) drawLegendSwatches(icons, renderer, createAtom, lighting);
    else icons.forEach((icon) => drawFallback(icon, dpr));
    legend.replaceChildren(list);
    legendKeys.set(legend, key);
  }

  window.CrystalRendering = {
    cartoonStrokeWidth, cartoonAtom, addCartoonBond, addPolyhedronFaces,
    drawCompassArrows, drawCornerCompass, addCellCompass, disposeCrystalMeshes, updateAtomLegend
  };
})();
