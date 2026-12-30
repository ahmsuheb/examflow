import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import type { Exam } from '../types.js';
import {
  A4_HEIGHT_PT,
  A4_WIDTH_PT,
  MARGIN_X_PT,
  MARGIN_Y_PT,
  OPTION_LABELS,
  computeOmrLayout,
  toPdfLen,
  toPdfX,
  toPdfY,
} from './layout.js';

export interface GenerateOmrOptions {
  questionCount?: number;
  optionsCount?: number;
  sheetTitle?: string;
}

function drawCornerTarget(doc: PDFKit.PDFDocument, cx: number, cy: number): void {
  const outer = 24;
  const mid = 14;
  const inner = 6;

  doc.save();
  doc.rect(cx - outer / 2, cy - outer / 2, outer, outer).fill('#000000');
  doc.rect(cx - mid / 2, cy - mid / 2, mid, mid).fill('#FFFFFF');
  doc.rect(cx - inner / 2, cy - inner / 2, inner, inner).fill('#000000');
  doc.restore();
}

export async function generateOmrPdfBuffer(
  exam: Exam,
  opts: GenerateOmrOptions = {},
): Promise<Buffer> {
  const questionCount = opts.questionCount ?? (exam.questions.length || 20);
  const optionsCount = opts.optionsCount ?? (exam.optionsCount || 4);
  const title = opts.sheetTitle ?? exam.title;
  const layout = computeOmrLayout(questionCount, optionsCount);

  const qrPayload = `OMR2:${exam.id}:${layout.questionCount}:${layout.optionsCount}`;
  const qrBuffer = await QRCode.toBuffer(qrPayload, {
    type: 'png',
    margin: 1,
    width: 240,
    errorCorrectionLevel: 'M',
  });

  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: [A4_WIDTH_PT, A4_HEIGHT_PT],
      margin: 0,
      info: {
        Title: `${title} - OMR Answer Sheet`,
        Author: 'Exam App',
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    // Pure white background
    doc.rect(0, 0, A4_WIDTH_PT, A4_HEIGHT_PT).fill('#FFFFFF');

    // Four corner fiducial targets
    drawCornerTarget(doc, MARGIN_X_PT, MARGIN_Y_PT);
    drawCornerTarget(doc, A4_WIDTH_PT - MARGIN_X_PT, MARGIN_Y_PT);
    drawCornerTarget(doc, A4_WIDTH_PT - MARGIN_X_PT, A4_HEIGHT_PT - MARGIN_Y_PT);
    drawCornerTarget(doc, MARGIN_X_PT, A4_HEIGHT_PT - MARGIN_Y_PT);

    // Header text block
    const headerLeft = toPdfX(45);
    const headerTop = toPdfY(24);
    doc
      .fillColor('#111827')
      .font('Helvetica-Bold')
      .fontSize(14.5)
      .text(title, headerLeft, headerTop, { width: toPdfLen(700), ellipsis: true });

    doc
      .fillColor('#4B5563')
      .font('Helvetica')
      .fontSize(8.2)
      .text(
        `Exam ID: ${exam.id}   |   Questions: ${layout.questionCount}   |   Options: A-${OPTION_LABELS[layout.optionsCount - 1]}`,
        headerLeft,
        toPdfY(62),
      );

    // Student Name & Written Roll boxes
    doc
      .strokeColor('#9CA3AF')
      .lineWidth(0.8)
      .roundedRect(headerLeft, toPdfY(92), toPdfLen(450), toPdfLen(44), 3)
      .stroke()
      .roundedRect(toPdfX(510), toPdfY(92), toPdfLen(235), toPdfLen(44), 3)
      .stroke();

    doc
      .fillColor('#6B7280')
      .font('Helvetica')
      .fontSize(7.5)
      .text('STUDENT NAME', headerLeft + 6, toPdfY(99))
      .text('ROLL NO. (4 DIGITS)', toPdfX(510) + 6, toPdfY(99));

    doc
      .fillColor('#374151')
      .font('Helvetica')
      .fontSize(7.4)
      .text(
        'INSTRUCTIONS: Shade bubbles completely with dark blue/black pen. Shade your 4-digit Roll No. below. Keep all 4 corner squares visible.',
        headerLeft,
        toPdfY(156),
        { width: toPdfLen(705) },
      );

    // QR Code
    const qrX = toPdfX(layout.qrBox.x);
    const qrY = toPdfY(layout.qrBox.y);
    const qrSize = toPdfLen(layout.qrBox.size);
    doc.image(qrBuffer, qrX, qrY, { width: qrSize, height: qrSize });

    // Roll Number Bubble Grid Box (left) + Marking Guide Box (right)
    const rb = layout.rollBox;
    doc
      .strokeColor('#9CA3AF')
      .lineWidth(0.8)
      .roundedRect(toPdfX(rb.x), toPdfY(rb.y), toPdfLen(rb.width), toPdfLen(rb.height), 4)
      .stroke();

    doc
      .fillColor('#111827')
      .font('Helvetica-Bold')
      .fontSize(7.8)
      .text('ROLL NUMBER BUBBLES', toPdfX(rb.x + 12), toPdfY(rb.y + 10));

    // Digit column headers 0..9
    if (layout.rollRows.length > 0) {
      for (const b of layout.rollRows[0].bubbles) {
        doc
          .fillColor('#4B5563')
          .font('Helvetica-Bold')
          .fontSize(7.5)
          .text(b.option, toPdfX(b.cx) - 6, toPdfY(rb.y + 24), { width: 12, align: 'center' });
      }
    }

    for (const rRow of layout.rollRows) {
      const ry = toPdfY(rRow.labelY);
      doc
        .fillColor('#374151')
        .font('Helvetica-Bold')
        .fontSize(7.5)
        .text(`Digit ${rRow.digitIndex + 1}`, toPdfX(rb.x + 12), ry - 3.5, { width: 38 });

      for (const b of rRow.bubbles) {
        const bx = toPdfX(b.cx);
        const by = toPdfY(b.cy);
        const br = toPdfLen(b.r);

        doc.strokeColor('#374151').lineWidth(0.85).circle(bx, by, br).stroke();
        doc
          .fillColor('#9CA3AF')
          .font('Helvetica')
          .fontSize(6)
          .text(b.option, bx - br, by - 2.8, { width: br * 2, align: 'center' });
      }
    }

    // Marking guide & Score box on the right of Roll Grid
    doc
      .strokeColor('#9CA3AF')
      .lineWidth(0.8)
      .roundedRect(toPdfX(590), toPdfY(rb.y), toPdfLen(370), toPdfLen(rb.height), 4)
      .stroke();

    doc
      .fillColor('#111827')
      .font('Helvetica-Bold')
      .fontSize(7.8)
      .text('SHADING GUIDE & SCORE', toPdfX(605), toPdfY(rb.y + 10));

    // Correct shading example
    doc.fillColor('#111827').circle(toPdfX(628), toPdfY(rb.y + 52), toPdfLen(11)).fill();
    doc.fillColor('#374151').font('Helvetica').fontSize(7.5).text('Correct (Full fill)', toPdfX(648), toPdfY(rb.y + 47));

    // Wrong tick example
    doc.strokeColor('#374151').lineWidth(0.85).circle(toPdfX(628), toPdfY(rb.y + 90), toPdfLen(11)).stroke();
    doc.moveTo(toPdfX(622), toPdfY(rb.y + 90)).lineTo(toPdfX(627), toPdfY(rb.y + 96)).lineTo(toPdfX(635), toPdfY(rb.y + 83)).stroke();
    doc.fillColor('#374151').font('Helvetica').fontSize(7.5).text('Avoid ticks / partial marks', toPdfX(648), toPdfY(rb.y + 85));

    // Evaluator score box
    doc
      .strokeColor('#D1D5DB')
      .lineWidth(0.8)
      .roundedRect(toPdfX(605), toPdfY(rb.y + 120), toPdfLen(340), toPdfLen(42), 3)
      .stroke();
    doc
      .fillColor('#6B7280')
      .font('Helvetica')
      .fontSize(7)
      .text('SCORE / REMARKS', toPdfX(613), toPdfY(rb.y + 127));

    // Divider line
    doc
      .strokeColor('#D1D5DB')
      .lineWidth(0.8)
      .moveTo(toPdfX(35), toPdfY(layout.headerDividerY))
      .lineTo(toPdfX(965), toPdfY(layout.headerDividerY))
      .stroke();

    // Column option headers
    for (let c = 0; c < layout.columns; c++) {
      const sampleRow = layout.rows[c * layout.rowsPerCol];
      if (!sampleRow) continue;
      for (const b of sampleRow.bubbles) {
        doc
          .fillColor('#374151')
          .font('Helvetica-Bold')
          .fontSize(8.2)
          .text(b.option, toPdfX(b.cx) - 6, toPdfY(layout.optionHeaderY), { width: 12, align: 'center' });
      }
    }

    // Question rows & bubbles
    for (const row of layout.rows) {
      const rowPdfY = toPdfY(row.labelY);

      if (row.questionNumber % 5 === 0) {
        const firstB = row.bubbles[0];
        const lastB = row.bubbles[row.bubbles.length - 1];
        const bandLeft = toPdfX(row.labelX) - 2;
        const bandRight = toPdfX(lastB.cx + lastB.r + 6);
        doc
          .save()
          .fillColor('#F3F4F6')
          .rect(bandLeft, rowPdfY - toPdfLen(firstB.r + 2.5), bandRight - bandLeft, toPdfLen((firstB.r + 2.5) * 2))
          .fill()
          .restore();
      }

      doc
        .fillColor('#111827')
        .font('Helvetica-Bold')
        .fontSize(8.2)
        .text(`${row.questionNumber}.`, toPdfX(row.labelX), rowPdfY - 4.2, {
          width: 24,
          align: 'right',
        });

      for (const b of row.bubbles) {
        const bx = toPdfX(b.cx);
        const by = toPdfY(b.cy);
        const br = toPdfLen(b.r);

        doc.strokeColor('#374151').lineWidth(0.9).circle(bx, by, br).stroke();
        doc
          .fillColor('#9CA3AF')
          .font('Helvetica')
          .fontSize(6)
          .text(b.option, bx - br, by - 2.8, {
            width: br * 2,
            align: 'center',
          });
      }
    }

    doc.end();
  });
}
