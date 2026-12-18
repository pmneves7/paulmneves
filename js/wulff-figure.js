(function (global) {
  "use strict";

  const fontFamily = "Arial, Helvetica, sans-serif";
  const font = (size, bold) => `${bold ? "bold " : ""}${size}px ${fontFamily}`;
  const number = value => Number(value.toFixed(4));
  const halo = "#ffffff";
  const haloOpacity = 0.67;
  const haloWidth = 2.5;

  function drawCanvas(ctx, figure) {
    const { width, height, clip, polygons, labels, key } = figure;
    if (key) {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
    }

    function drawText(entry) {
      ctx.font = font(entry.size, entry.bold);
      ctx.textAlign = entry.align;
      ctx.textBaseline = "alphabetic";
      if (entry.halo) {
        ctx.strokeStyle = halo;
        ctx.lineWidth = haloWidth;
        ctx.globalAlpha = haloOpacity;
        ctx.strokeText(entry.text, entry.x, entry.y);
        ctx.globalAlpha = 1;
      }
      ctx.fillStyle = entry.color;
      ctx.fillText(entry.text, entry.x, entry.y);
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(clip.x, clip.y, clip.width, clip.height);
    ctx.clip();
    ctx.lineJoin = "round";
    for (const polygon of polygons) {
      ctx.beginPath();
      ctx.moveTo(...polygon.points[0]);
      for (const point of polygon.points.slice(1)) ctx.lineTo(...point);
      ctx.closePath();
      if (polygon.fillOpacity) {
        ctx.fillStyle = polygon.fill;
        ctx.globalAlpha = polygon.fillOpacity;
        ctx.fill();
      }
      ctx.lineWidth = polygon.lineWidth;
      ctx.strokeStyle = polygon.stroke;
      ctx.globalAlpha = polygon.strokeOpacity;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    labels.forEach(drawText);
    ctx.restore();

    if (!key) return;
    for (const rect of key.rects) {
      ctx.fillStyle = rect.color;
      ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
    }
    key.labels.forEach(drawText);
  }

  function escapeXml(value) {
    return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  function svgRect({ x, y, width, height, color }) {
    return `<rect x="${number(x)}" y="${number(y)}" width="${number(width)}" height="${number(height)}"${color ? ` fill="${color}"` : ""}/>`;
  }

  function svgText(entry) {
    const anchor = { left: "start", center: "middle", right: "end" }[entry.align];
    const outline = entry.halo ? ` stroke="${halo}" stroke-opacity="${haloOpacity}" stroke-width="${haloWidth}" stroke-linejoin="round" paint-order="stroke"` : "";
    return `<text x="${number(entry.x)}" y="${number(entry.y)}" text-anchor="${anchor}" font-size="${entry.size}" font-weight="${entry.bold ? "bold" : "normal"}" fill="${entry.color}"${outline}>${escapeXml(entry.text)}</text>`;
  }

  function svg(figure) {
    const { width, height, clip, polygons, labels, key } = figure;
    const facets = polygons.map(polygon => {
      const points = polygon.points.map(point => point.map(number).join(",")).join(" ");
      return `<polygon points="${points}" fill="${polygon.fill || "none"}" fill-opacity="${number(polygon.fillOpacity)}" stroke="${polygon.stroke}" stroke-opacity="${number(polygon.strokeOpacity)}" stroke-width="${polygon.lineWidth}"/>`;
    });
    return [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${fontFamily}">`,
      "<title>Wulff shape</title>",
      `<defs><clipPath id="plot">${svgRect(clip)}</clipPath></defs>`,
      svgRect({ x: 0, y: 0, width, height, color: "#ffffff" }),
      '<g clip-path="url(#plot)" stroke-linejoin="round">',
      ...facets, ...labels.map(svgText), "</g>",
      ...key.rects.map(svgRect), ...key.labels.map(svgText),
      "</svg>"
    ].join("\n");
  }

  function rgb(hex) {
    return [1, 3, 5].map(i => number(Number.parseInt(hex.slice(i, i + 2), 16) / 255)).join(" ");
  }

  function pdfString(str) {
    return `(${str.replace(/[\\()]/g, "\\$&")})`;
  }

  function pdfLabelWidth(char, bold) {
    // Helvetica and Helvetica-Bold widths for the symbols used in numeric labels.
    if ("0123456789".includes(char)) return 556;
    if ("()".includes(char)) return 333;
    if ("{}".includes(char)) return bold ? 389 : 334;
    if (char === "%") return 889;
    if (" .".includes(char)) return 278;
    if (char === "-") return 333;
    if ("+<".includes(char)) return 584;
    return 556;
  }

  function pdf(figure) {
    const { width, height, clip, polygons, labels, key } = figure;
    // PDF points are 1/72 inch. Figure coordinates follow the CSS pixel at 96 dpi.
    const pointsPerPixel = 0.75;
    const command = ["q", `${pointsPerPixel} 0 0 ${pointsPerPixel} 0 0 cm`, "1 j", "1 J"];
    const position = (x, y) => `${number(x)} ${number(height - y)}`;
    const opacityStates = new Map();

    function opacity(fill, stroke = 1) {
      const pair = `${number(fill)} ${number(stroke)}`;
      if (!opacityStates.has(pair)) opacityStates.set(pair, `GS${opacityStates.size}`);
      return `/${opacityStates.get(pair)} gs`;
    }

    function rectPath(rect) {
      return `${position(rect.x, rect.y + rect.height)} ${number(rect.width)} ${number(rect.height)} re`;
    }

    function drawRect(rect) {
      command.push(opacity(1), `${rgb(rect.color)} rg`, `${rectPath(rect)} f`);
    }

    function drawText(entry) {
      const characters = entry.text.replaceAll("\u0305", "");
      const fontName = entry.bold ? "F2" : "F1";
      const textWidth = Array.from(characters).reduce((sum, char) => sum + pdfLabelWidth(char, entry.bold), 0) * entry.size / 1000;
      const x = entry.x - (entry.align === "left" ? 0 : entry.align === "center" ? textWidth / 2 : textWidth);
      const textRuns = characters.endsWith("γ")
        ? `${pdfString(characters.slice(0, -1))} Tj /F3 ${entry.size} Tf (g) Tj`
        : `${pdfString(characters)} Tj`;
      const text = `/${fontName} ${entry.size} Tf 1 0 0 1 ${position(x, entry.y)} Tm ${textRuns}`;
      const bars = [];
      let left = x;
      for (const [index, char] of entry.text.split("").entries()) {
        if (char === "\u0305") continue;
        const advance = entry.size * pdfLabelWidth(char, entry.bold) / 1000;
        if (entry.text[index + 1] === "\u0305") {
          const y = entry.y - entry.size * 0.77;
          bars.push(`${position(left + 0.55, y)} m ${position(left + advance - 0.55, y)} l`);
        }
        left += advance;
      }
      if (entry.halo) {
        command.push("q", opacity(1, haloOpacity), `${rgb(halo)} RG`, `${haloWidth} w`,
          "/Span << /ActualText <> >> BDC", `BT 1 Tr ${text} ET`, "EMC");
        for (const bar of bars) command.push(`${bar} S`);
        command.push("Q");
      }
      // Marked text preserves the crystallographic overbars when copied.
      const unicode = entry.text.split("").map(char => char.charCodeAt(0).toString(16).padStart(4, "0")).join("");
      command.push(`/Span << /ActualText <FEFF${unicode}> >> BDC`, opacity(1), `${rgb(entry.color)} rg`, `BT 0 Tr ${text} ET`, "EMC");
      if (bars.length) {
        command.push(`${rgb(entry.color)} RG`, `${number(entry.size * 0.05)} w`);
        for (const bar of bars) command.push(`${bar} S`);
      }
    }

    drawRect({ x: 0, y: 0, width, height, color: "#ffffff" });
    command.push("q", `${rectPath(clip)} W n`);
    for (const polygon of polygons) {
      command.push(opacity(polygon.fillOpacity, polygon.strokeOpacity), `${rgb(polygon.stroke)} RG`, `${polygon.lineWidth} w`);
      if (polygon.fillOpacity) command.push(`${rgb(polygon.fill)} rg`);
      for (const [i, [x, y]] of polygon.points.entries()) command.push(`${position(x, y)} ${i === 0 ? "m" : "l"}`);
      command.push(polygon.fillOpacity ? "h B" : "h S");
    }
    labels.forEach(drawText);
    command.push("Q");
    key.rects.forEach(drawRect);
    key.labels.forEach(drawText);
    command.push("Q");
    const content = command.join("\n") + "\n";

    // This single-page figure needs only a page tree, standard fonts, a
    // vector content stream and the graphics states used for translucency.
    const graphics = [...opacityStates.entries()].map(([pair, name], i) => {
      const [fill, stroke] = pair.split(" ");
      return { name, object: i + 8, value: `<< /Type /ExtGState /ca ${fill} /CA ${stroke} >>` };
    });
    const resources = `<< /Font << /F1 5 0 R /F2 6 0 R /F3 7 0 R >> /ExtGState << ${graphics.map(state => `/${state.name} ${state.object} 0 R`).join(" ")} >> >>`;
    const objects = [
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${number(width * pointsPerPixel)} ${number(height * pointsPerPixel)}] /Resources ${resources} /Contents 4 0 R /Group << /S /Transparency /CS /DeviceRGB >> >>`,
      `<< /Length ${content.length} >>\nstream\n${content}endstream`,
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
      "<< /Type /Font /Subtype /Type1 /BaseFont /Symbol >>",
      ...graphics.map(state => state.value)
    ];
    let data = "%PDF-1.4\n";
    const offsets = ["0000000000 65535 f \n"];
    for (const [i, object] of objects.entries()) {
      offsets.push(`${String(data.length).padStart(10, "0")} 00000 n \n`);
      data += `${i + 1} 0 obj\n${object}\nendobj\n`;
    }
    return data + `xref\n0 ${offsets.length}\n${offsets.join("")}trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${data.length}\n%%EOF\n`;
  }

  global.WulffFigure = { font, drawCanvas, svg, pdf };
})(window);
