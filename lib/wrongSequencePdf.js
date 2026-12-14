import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

function safe(text) {
  return String(text ?? "").replace(/[^\x09\x0A\x0D\x20-\x7E]/g, " ").replace(/\s+/g, " ").trim();
}

export async function buildWrongSequencePdf({
  generatedAt,
  notifyLabel,
  paymentLabel,
  notifyStatus,
  execStatus,
  rows,
}) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.12, 0.12, 0.12);
  const muted = rgb(0.35, 0.35, 0.35);
  const rule = rgb(0.82, 0.82, 0.82);
  const pageSize = [842, 595];

  function draw(page, text, x, y, size = 8, face = font, color = ink) {
    page.drawText(safe(text).slice(0, 180), { x, y, size, font: face, color });
  }

  const cover = pdf.addPage(pageSize);
  let y = 560;
  draw(cover, "Super Bond — Wrong sequence SMS report", 36, y, 16, bold);
  y -= 20;
  draw(cover, generatedAt || "", 36, y, 9, font, muted);
  y -= 28;
  for (const line of [
    `Notification panel ${notifyLabel || ""}: ${JSON.stringify(notifyStatus || {})}`,
    `Execute panel ${paymentLabel || ""}: ${JSON.stringify(execStatus || {})}`,
    `Listed below: ${rows.length} wrong-sequence SMS / debit rows with member, loan, SMS ID and Setu status.`,
    "UI sequence is the nirmaldharam sequence. Setu API status is for the SMS that actually went.",
  ]) {
    draw(cover, line, 36, y, 9);
    y -= 16;
  }

  const cols = [
    { key: "loanNo", label: "Loan ID", w: 70 },
    { key: "member", label: "Member", w: 120 },
    { key: "smsId", label: "SMS ID", w: 132 },
    { key: "op", label: "Op", w: 54 },
    { key: "sentSeq", label: "Sent seq", w: 42 },
    { key: "correctSeq", label: "Correct", w: 40 },
    { key: "apiStatus", label: "Setu API", w: 70 },
    { key: "uiNotify", label: "Notify UI", w: 80 },
    { key: "uiExec", label: "Execute UI", w: 80 },
  ];

  let page = pdf.addPage(pageSize);
  y = 560;
  const header = () => {
    draw(page, "Wrong sequence — SMS ID, user details, Setu API vs both panels", 28, y, 11, bold);
    y -= 16;
    let x = 28;
    for (const col of cols) {
      draw(page, col.label, x, y, 7, bold, muted);
      x += col.w;
    }
    y -= 6;
    page.drawLine({ start: { x: 28, y }, end: { x: 814, y }, thickness: 0.6, color: rule });
    y -= 12;
  };
  header();
  for (const row of rows) {
    if (y < 36) {
      page = pdf.addPage(pageSize);
      y = 560;
      header();
    }
    let x = 28;
    for (const col of cols) {
      draw(page, row[col.key], x, y, 7);
      x += col.w;
    }
    y -= 12;
  }
  return pdf.save();
}
