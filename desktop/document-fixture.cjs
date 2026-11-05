const { createCanvas } = require("@napi-rs/canvas");
function pdfFixture({ scan = false } = {}) {
  const objects = [];
  const add = (s) => {
    objects.push(Buffer.isBuffer(s) ? s : Buffer.from(s));
    return objects.length;
  };
  add("<< /Type /Catalog /Pages 2 0 R >>");
  add("<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>");
  add(
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 300] /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >>",
  );
  add(
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 300] /Resources << /Font << /F1 5 0 R >> /XObject << /Im1 8 0 R >> >> /Contents 7 0 R >>",
  );
  add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const stream = (s) => {
    const b = Buffer.from(s);
    return Buffer.concat([
      Buffer.from(`<< /Length ${b.length} >>\nstream\n`),
      b,
      Buffer.from("\nendstream"),
    ]);
  };
  add(stream("BT /F1 24 Tf 30 200 Td (Project product specification) Tj ET"));
  add(
    stream(
      scan
        ? "q 600 0 0 300 0 0 cm /Im1 Do Q"
        : "BT /F1 24 Tf 30 200 Td (Package width 42 cm) Tj ET",
    ),
  );
  const canvas = createCanvas(1200, 600),
    ctx = canvas.getContext("2d");
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, 1200, 600);
  ctx.fillStyle = "black";
  ctx.font = '48px "Microsoft YaHei", sans-serif';
  ctx.fillText("产品规格：包装尺寸 42 cm", 60, 180);
  ctx.fillText("Product width 42 cm", 60, 280);
  const jpg = canvas.toBuffer("image/jpeg");
  add(
    Buffer.concat([
      Buffer.from(
        `<< /Type /XObject /Subtype /Image /Width 1200 /Height 600 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`,
      ),
      jpg,
      Buffer.from("\nendstream"),
    ]),
  );
  let result = Buffer.from("%PDF-1.7\n"),
    offsets = [0];
  objects.forEach((obj, i) => {
    offsets.push(result.length);
    result = Buffer.concat([
      result,
      Buffer.from(`${i + 1} 0 obj\n`),
      obj,
      Buffer.from("\nendobj\n"),
    ]);
  });
  const xref = result.length;
  return Buffer.concat([
    result,
    Buffer.from(
      `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets
        .slice(1)
        .map((o) => String(o).padStart(10, "0") + " 00000 n \n")
        .join(
          "",
        )}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`,
    ),
  ]);
}
module.exports = { pdfFixture };
