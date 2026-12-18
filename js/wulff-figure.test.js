const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const window = {};
vm.runInNewContext(readFileSync(path.join(__dirname, "wulff-figure.js"), "utf8"), { window });
const { pdf, svg } = window.WulffFigure;

const figure = {
  width: 200,
  height: 100,
  clip: { x: 0, y: 0, width: 100, height: 100 },
  polygons: [{
    points: [[20, 20], [90, 20], [50, 80]], fill: "#4f95d0", stroke: "#3c4a52",
    fillOpacity: 0.45, strokeOpacity: 1, lineWidth: 1.2
  }],
  labels: [{ text: "(1̅10)", x: 50, y: 45, size: 14, align: "center", bold: true, color: "#18242c", halo: true }],
  key: {
    rects: [{ x: 106, y: 40, width: 9, height: 40, color: "#4f95d0" }],
    labels: [
      { text: "Surface energy γ", x: 105, y: 30, size: 15, align: "left", bold: true, color: "#22303a" },
      { text: "<0.1%", x: 190, y: 50, size: 14, align: "right", color: "#536371" }
    ]
  }
};

test("SVG export keeps facets, transparency and Unicode labels as editable elements", () => {
  const source = svg(figure);
  assert.match(source, /<clipPath id="plot">/);
  assert.match(source, /<polygon points="20,20 90,20 50,80" fill="#4f95d0" fill-opacity="0.45"/);
  assert.match(source, />\(1̅10\)<\/text>/);
  assert.match(source, /Surface energy γ<\/text>/);
  assert.match(source, /&lt;0.1%<\/text>/);
  assert.doesNotMatch(source, /<image/);
});

test("PDF export has a vector stream, searchable Miller indices and valid byte offsets", () => {
  const source = pdf(figure);
  assert.match(source, /^%PDF-1\.4/);
  assert.match(source, /\/MediaBox \[0 0 150 75\]/);
  assert.match(source, /\/ca 0\.45 \/CA 1/);
  assert.match(source, /20 80 m\n90 80 l\n50 20 l\nh B/);
  assert.match(source, /\/ActualText <FEFF002800310305003100300029>/);
  assert.match(source, /Surface energy \) Tj \/F3 15 Tf \(g\) Tj/);
  assert.doesNotMatch(source, /\/Subtype \/Image/);
  const bytes = Buffer.from(source, "ascii");
  assert.equal(Buffer.byteLength(source), bytes.length);
  const xref = Number(source.match(/startxref\n(\d+)/)[1]);
  assert.equal(bytes.subarray(xref, xref + 4).toString(), "xref");
  const rows = source.slice(xref).split("\n").slice(3);
  for (const [i, row] of rows.entries()) {
    if (row === "trailer") break;
    const offset = Number(row.slice(0, 10));
    assert.equal(bytes.subarray(offset, offset + String(i + 1).length + 6).toString(), `${i + 1} 0 obj`);
  }
  const [, length, stream] = source.match(/\/Length (\d+) >>\nstream\n([\s\S]+?)endstream/);
  assert.equal(Buffer.byteLength(stream), Number(length));
});
