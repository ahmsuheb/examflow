import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import sharp from 'sharp';
import QRCode from 'qrcode';
import {
  A4_HEIGHT_PT,
  A4_WIDTH_PT,
  MARGIN_X_PT,
  MARGIN_Y_PT,
  computeOmrLayout,
  toPdfLen,
  toPdfX,
  toPdfY,
} from '../src/omr/layout.js';
import { generateOmrPdfBuffer } from '../src/omr/generator.js';
import { scanOmrImageBuffer } from '../src/omr/scanner.js';
import { gradeAnswers } from '../src/services/grading.js';
import { resetDbForTests } from '../src/db.js';
import { createApp } from '../src/app.js';
import type { Exam } from '../src/types.js';

async function renderSyntheticPhotoBuffer(
  exam: Exam,
  markedAnswers: Record<number, string[]>,
  opts?: { rotateDeg?: number; rollDigits?: string; dimPaper?: boolean },
): Promise<Buffer> {
  const rotateDeg = opts?.rotateDeg ?? 0;
  const rollDigits = opts?.rollDigits ?? '';
  const bg = opts?.dimPaper ? '#E5E7EB' : '#FFFFFF';

  const scale = 2;
  const w = Math.round(A4_WIDTH_PT * scale);
  const h = Math.round(A4_HEIGHT_PT * scale);
  const layout = computeOmrLayout(exam.questions.length, exam.optionsCount);
  const qrPayload = `OMR2:${exam.id}:${layout.questionCount}:${layout.optionsCount}`;
  const qrDataUri = await QRCode.toDataURL(qrPayload, { type: 'image/png', margin: 1, width: 240 });

  const cornerTarget = (cxPt: number, cyPt: number) => {
    const cx = cxPt * scale;
    const cy = cyPt * scale;
    const o = 24 * scale;
    const m = 14 * scale;
    const i = 6 * scale;
    return [
      `<rect x="${cx - o / 2}" y="${cy - o / 2}" width="${o}" height="${o}" fill="#000"/>`,
      `<rect x="${cx - m / 2}" y="${cy - m / 2}" width="${m}" height="${m}" fill="#FFF"/>`,
      `<rect x="${cx - i / 2}" y="${cy - i / 2}" width="${i}" height="${i}" fill="#000"/>`,
    ].join('');
  };

  const bubblesSvg: string[] = [];

  // Roll number bubbles
  for (const rRow of layout.rollRows) {
    const chosenDigit = rollDigits[rRow.digitIndex];
    for (const b of rRow.bubbles) {
      const bx = toPdfX(b.cx) * scale;
      const by = toPdfY(b.cy) * scale;
      const br = toPdfLen(b.r) * scale;
      bubblesSvg.push(
        `<circle cx="${bx}" cy="${by}" r="${br}" fill="none" stroke="#374151" stroke-width="${0.85 * scale}"/>`,
      );
      if (chosenDigit && b.option === chosenDigit) {
        bubblesSvg.push(`<circle cx="${bx}" cy="${by}" r="${br * 0.85}" fill="#111111"/>`);
      }
    }
  }

  // Answer bubbles
  for (const row of layout.rows) {
    const chosen = markedAnswers[row.questionNumber] ?? [];
    for (const b of row.bubbles) {
      const bx = toPdfX(b.cx) * scale;
      const by = toPdfY(b.cy) * scale;
      const br = toPdfLen(b.r) * scale;
      bubblesSvg.push(
        `<circle cx="${bx}" cy="${by}" r="${br}" fill="none" stroke="#374151" stroke-width="${0.9 * scale}"/>`,
      );
      if (chosen.includes(b.option)) {
        bubblesSvg.push(
          `<circle cx="${bx}" cy="${by}" r="${br * 0.85}" fill="#111111"/>`,
        );
      }
    }
  }

  const qrX = toPdfX(layout.qrBox.x) * scale;
  const qrY = toPdfY(layout.qrBox.y) * scale;
  const qrSize = toPdfLen(layout.qrBox.size) * scale;

  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
      <rect x="0" y="0" width="${w}" height="${h}" fill="${bg}"/>
      ${cornerTarget(MARGIN_X_PT, MARGIN_Y_PT)}
      ${cornerTarget(A4_WIDTH_PT - MARGIN_X_PT, MARGIN_Y_PT)}
      ${cornerTarget(A4_WIDTH_PT - MARGIN_X_PT, A4_HEIGHT_PT - MARGIN_Y_PT)}
      ${cornerTarget(MARGIN_X_PT, A4_HEIGHT_PT - MARGIN_Y_PT)}
      <image href="${qrDataUri}" x="${qrX}" y="${qrY}" width="${qrSize}" height="${qrSize}"/>
      ${bubblesSvg.join('\n')}
    </svg>
  `;

  let img = sharp(Buffer.from(svg)).png();
  if (rotateDeg !== 0) {
    img = img.rotate(rotateDeg, { background: '#D1D5DB' });
  }
  return img
    .extend({ top: 40, bottom: 40, left: 40, right: 40, background: '#9CA3AF' })
    .jpeg({ quality: 90 })
    .toBuffer();
}

const sampleExam: Exam = {
  id: 'exam_test_1',
  title: 'OMR Verification Test',
  description: '',
  durationMinutes: 15,
  positiveMark: 2,
  negativeMark: 0.5,
  optionsCount: 4,
  paperScanMode: 'BOTH',
  allowInApp: true,
  questionPaperPath: null,
  createdByUserId: 'user_teacher_demo',
  createdAt: new Date().toISOString(),
  questions: [
    { number: 1, prompt: 'Q1', options: ['A', 'B', 'C', 'D'], correctOption: 'B' },
    { number: 2, prompt: 'Q2', options: ['A', 'B', 'C', 'D'], correctOption: 'D' },
    { number: 3, prompt: 'Q3', options: ['A', 'B', 'C', 'D'], correctOption: 'A' },
    { number: 4, prompt: 'Q4', options: ['A', 'B', 'C', 'D'], correctOption: 'C' },
    { number: 5, prompt: 'Q5', options: ['A', 'B', 'C', 'D'], correctOption: 'A' },
  ],
};

test('generates a valid printable OMR PDF buffer with roll grid', async () => {
  const pdf = await generateOmrPdfBuffer(sampleExam);
  assert.ok(pdf.length > 5000, 'PDF buffer should not be empty');
  assert.equal(pdf.subarray(0, 5).toString('utf8'), '%PDF-');
});

test('scans rotated & dim OMR sheet accurately including roll number bubbles, blank, and ambiguous marks', async () => {
  const photo = await renderSyntheticPhotoBuffer(
    sampleExam,
    {
      1: ['B'],
      2: ['D'],
      3: [],
      4: ['A', 'C'],
      5: ['B'],
    },
    { rotateDeg: 3.5, rollDigits: '0427', dimPaper: true },
  );

  const scan = await scanOmrImageBuffer(photo, sampleExam.questions.length, sampleExam.optionsCount);
  assert.equal(scan.parsedExamId, sampleExam.id);
  assert.equal(scan.detectedRoll, '0427');
  assert.equal(scan.detections.length, 5);
  assert.equal(scan.answers['1'], 'B');
  assert.equal(scan.answers['2'], 'D');
  assert.equal(scan.answers['3'], null);
  assert.equal(scan.detections[2].status, 'blank');
  assert.equal(scan.detections[3].status, 'ambiguous');
  assert.equal(scan.answers['5'], 'B');
  assert.equal(scan.needsReview, true);
  assert.ok(scan.annotatedImageBuffer.length > 5000);
});

test('grading handles positive, negative, and blank marks', () => {
  const grade = gradeAnswers(sampleExam, {
    '1': 'B',
    '2': 'D',
    '3': null,
    '4': 'A',
    '5': 'A',
  });
  assert.equal(grade.correctCount, 3);
  assert.equal(grade.wrongCount, 1);
  assert.equal(grade.blankCount, 1);
  assert.equal(grade.score, 5.5);
  assert.equal(grade.maxScore, 10);
});

test('API end-to-end: role auth, create exam, OMR PDF, student in-app, batch OMR scan, analytics, CSV export', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'exam-app-test-'));
  resetDbForTests(path.join(tmpDir, 'test.sqlite'));
  const app = createApp();

  const server = app.listen(0);
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // Login teacher & student
    const teacherLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'teacher@examflow.local', password: 'teacher123' }),
    });
    assert.equal(teacherLogin.status, 200);
    const { token: teacherToken } = (await teacherLogin.json()) as { token: string };

    const studentLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'student@examflow.local', password: 'student123' }),
    });
    assert.equal(studentLogin.status, 200);
    const { token: studentToken } = (await studentLogin.json()) as { token: string };

    // Student cannot create exams
    const forbiddenRes = await fetch(`${baseUrl}/api/exams`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${studentToken}`,
      },
      body: JSON.stringify({ title: 'Unauthorized', questions: sampleExam.questions }),
    });
    assert.equal(forbiddenRes.status, 403);

    // Teacher creates exam
    const createRes = await fetch(`${baseUrl}/api/exams`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${teacherToken}`,
      },
      body: JSON.stringify({
        title: 'API Integration Quiz',
        optionsCount: 4,
        paperScanMode: 'BOTH',
        positiveMark: 1,
        negativeMark: 0,
        questions: sampleExam.questions,
      }),
    });
    assert.equal(createRes.status, 201);
    const { exam } = (await createRes.json()) as { exam: Exam };

    // Download generated OMR PDF via ?token=
    const omrRes = await fetch(
      `${baseUrl}/api/exams/${exam.id}/omr-sheet?token=${encodeURIComponent(teacherToken)}`,
    );
    assert.equal(omrRes.status, 200);
    assert.equal(omrRes.headers.get('content-type'), 'application/pdf');

    // Mode 1: Student submits in-app
    const inAppRes = await fetch(`${baseUrl}/api/exams/${exam.id}/submit-in-app`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${studentToken}`,
      },
      body: JSON.stringify({
        answers: { '1': 'B', '2': 'D', '3': 'A', '4': 'C', '5': 'A' },
      }),
    });
    assert.equal(inAppRes.status, 201);
    const inAppJson = (await inAppRes.json()) as { submission: { score: number; studentRoll: string } };
    assert.equal(inAppJson.submission.score, 5);
    assert.equal(inAppJson.submission.studentRoll, '0101');

    // Mode 2: Batch OMR scan (2 sheets with roll bubbles)
    const photo1 = await renderSyntheticPhotoBuffer(
      exam,
      { 1: ['B'], 2: ['D'], 3: ['A'], 4: ['C'], 5: ['A'] },
      { rollDigits: '0205' },
    );
    const photo2 = await renderSyntheticPhotoBuffer(
      exam,
      { 1: ['B'], 2: ['A'], 3: ['A'], 4: ['C'], 5: ['B'] },
      { rollDigits: '0206' },
    );

    const batchForm = new FormData();
    batchForm.append('files', new Blob([photo1], { type: 'image/jpeg' }), 'sheet1.jpg');
    batchForm.append('files', new Blob([photo2], { type: 'image/jpeg' }), 'sheet2.jpg');

    const batchRes = await fetch(`${baseUrl}/api/exams/${exam.id}/scan-batch`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${teacherToken}` },
      body: batchForm,
    });
    assert.equal(batchRes.status, 201);
    const batchJson = (await batchRes.json()) as {
      results: Array<{ ok: boolean; detectedRoll?: string; submission?: { id: string; score: number } }>;
    };
    assert.equal(batchJson.results.length, 2);
    assert.equal(batchJson.results[0].detectedRoll, '0205');
    assert.equal(batchJson.results[0].submission?.score, 5);
    assert.equal(batchJson.results[1].detectedRoll, '0206');
    assert.equal(batchJson.results[1].submission?.score, 3);

    // Confirm first scanned submission
    const subId = batchJson.results[0].submission!.id;
    const confirmRes = await fetch(`${baseUrl}/api/submissions/${subId}/confirm`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${teacherToken}`,
      },
      body: JSON.stringify({
        studentName: 'Bob Scan',
        answers: { '1': 'B', '2': 'D', '3': 'A', '4': 'C', '5': 'A' },
      }),
    });
    assert.equal(confirmRes.status, 200);

    // Student only sees their own 1 submission
    const stuSubsRes = await fetch(`${baseUrl}/api/submissions?examId=${exam.id}`, {
      headers: { Authorization: `Bearer ${studentToken}` },
    });
    const stuSubsJson = (await stuSubsRes.json()) as { submissions: unknown[] };
    assert.equal(stuSubsJson.submissions.length, 1);

    // Analytics & CSV Export
    const analyticsRes = await fetch(`${baseUrl}/api/exams/${exam.id}/analytics`, {
      headers: { Authorization: `Bearer ${teacherToken}` },
    });
    assert.equal(analyticsRes.status, 200);
    const analyticsJson = (await analyticsRes.json()) as {
      analytics: { totalSubmissions: number; highestScore: number; lowestScore: number };
    };
    assert.equal(analyticsJson.analytics.totalSubmissions, 3);
    assert.equal(analyticsJson.analytics.highestScore, 5);
    assert.equal(analyticsJson.analytics.lowestScore, 3);

    const csvRes = await fetch(
      `${baseUrl}/api/exams/${exam.id}/export.csv?token=${encodeURIComponent(teacherToken)}`,
    );
    assert.equal(csvRes.status, 200);
    const csvText = await csvRes.text();
    assert.ok(csvText.includes('Bob Scan'));
    assert.ok(csvText.includes('0205'));
    assert.ok(csvText.includes('0206'));
  } finally {
    server.close();
  }
});
