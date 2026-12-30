import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import PDFDocument from 'pdfkit';
import { parseExamFromPdfBuffer } from '../src/services/pdfQuestionParser.js';
import { resetDbForTests } from '../src/db.js';
import { createApp } from '../src/app.js';

function createPdfFromLines(lines: string[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 45 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.font('Helvetica').fontSize(11);
    for (const line of lines) {
      doc.text(line);
      doc.moveDown(0.35);
    }
    doc.end();
  });
}

test('parses PDF with inline Answer lines into MCQ questions and answer key', async () => {
  const pdfBuf = await createPdfFromLines([
    'Physics Quick Quiz',
    '1. What is the SI unit of force?',
    'A) Joule',
    'B) Newton',
    'C) Watt',
    'D) Pascal',
    'Answer: B',
    '2. Which color of light has the shortest wavelength?',
    '(A) Red  (B) Green  (C) Blue  (D) Violet',
    'Ans: D',
  ]);

  const parsed = await parseExamFromPdfBuffer(pdfBuf, 'physics_quiz.pdf');
  assert.equal(parsed.questions.length, 2);
  assert.equal(parsed.questions[0].prompt, 'What is the SI unit of force?');
  assert.deepEqual(parsed.questions[0].options, ['Joule', 'Newton', 'Watt', 'Pascal']);
  assert.equal(parsed.questions[0].correctOption, 'B');
  assert.equal(parsed.questions[1].correctOption, 'D');
  assert.deepEqual(parsed.questions[1].options, ['Red', 'Green', 'Blue', 'Violet']);
});

test('parses PDF with a separate Answer Key section at the end and creates exam via API', async () => {
  const pdfBuf = await createPdfFromLines([
    'Biology Unit Test',
    'Q1. Which blood cells carry oxygen?',
    'A. Platelets',
    'B. Red blood cells',
    'C. White blood cells',
    'D. Plasma',
    'Q2. Photosynthesis occurs in:',
    'A. Mitochondria',
    'B. Nucleus',
    'C. Chloroplast',
    'D. Ribosome',
    'Answer Key',
    '1. B   2. C',
  ]);

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'exam-pdf-test-'));
  resetDbForTests(path.join(tmpDir, 'test.sqlite'));
  const app = createApp();
  const server = app.listen(0);
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'teacher@examflow.local', password: 'teacher123' }),
    });
    const { token } = (await loginRes.json()) as { token: string };

    const form = new FormData();
    form.append('file', new Blob([pdfBuf], { type: 'application/pdf' }), 'biology.pdf');

    const parseRes = await fetch(`${baseUrl}/api/exams/parse-pdf`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    });
    assert.equal(parseRes.status, 200);
    const parsed = (await parseRes.json()) as {
      titleSuggestion: string;
      questions: Array<{ number: number; prompt: string; options: string[]; correctOption: string }>;
      questionPaperPath: string;
    };
    assert.equal(parsed.questions.length, 2);
    assert.equal(parsed.questions[0].correctOption, 'B');
    assert.equal(parsed.questions[1].correctOption, 'C');
    assert.ok(parsed.questionPaperPath.startsWith('/uploads/'));

    const createRes = await fetch(`${baseUrl}/api/exams`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        title: parsed.titleSuggestion,
        questionPaperPath: parsed.questionPaperPath,
        questions: parsed.questions,
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as {
      exam: { questionPaperPath: string | null; questions: unknown[] };
    };
    assert.equal(created.exam.questionPaperPath, parsed.questionPaperPath);
    assert.equal(created.exam.questions.length, 2);
  } finally {
    server.close();
  }
});
