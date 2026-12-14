import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const PAGE_HEIGHT = 841.92;
const INK = rgb(0.08, 0.08, 0.08);

function fitText(text, font, size, maxWidth) {
  let value = String(text || "").replace(/\u00a0/g, " ").trim();
  if (!value) return "";
  while (value.length > 1 && font.widthOfTextAtSize(value, size) > maxWidth) {
    value = value.slice(0, -1);
  }
  return value;
}

function drawCheck(page, box) {
  const { x0, y0, x1, y1 } = box;
  const top = PAGE_HEIGHT - y0;
  const bottom = PAGE_HEIGHT - y1;
  const height = top - bottom;
  const midX = (x0 + x1) / 2;
  const midY = bottom + height * 0.45;
  page.drawLine({
    start: { x: x0 + 1.8, y: midY - height * 0.18 },
    end: { x: midX - 0.5, y: bottom + height * 0.12 },
    thickness: 1.15,
    color: INK,
  });
  page.drawLine({
    start: { x: midX - 0.5, y: bottom + height * 0.12 },
    end: { x: x1 - 1.5, y: top - height * 0.22 },
    thickness: 1.15,
    color: INK,
  });
}

/** @param {ArrayBuffer|Uint8Array} templateBytes @param {Record<string, string|boolean>} values */
export async function fillApplicationFormTemplate(templateBytes, values, { textFields = [], checkFields = [] } = {}) {
  const pdf = await PDFDocument.load(templateBytes);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const page = pdf.getPage(0);

  for (const field of textFields) {
    const raw = values[field.key];
    if (raw === undefined || raw === null || raw === false) continue;
    const text = fitText(raw, font, field.size || 9, field.w || 120);
    if (!text) continue;
    const size = field.size || 9;
    const y = PAGE_HEIGHT - field.y;
    page.drawText(text, { x: field.x, y, size, font, color: INK });
  }

  for (const field of checkFields) {
    if (!values[field.key]) continue;
    if (field.x0 != null && field.y0 != null && field.x1 != null && field.y1 != null) {
      drawCheck(page, field);
      continue;
    }
    const size = 9;
    const y = PAGE_HEIGHT - field.y;
    page.drawText("✓", { x: field.x, y, size, font, color: INK });
  }

  return pdf.save();
}