import express from 'express';
import cors from 'cors';
import multer from 'multer';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  UPLOAD_DIR,
  deleteExam,
  getDb,
  getExamById,
  getSubmissionById,
  getUserByEmail,
  insertExam,
  insertSubmission,
  insertUser,
  listExams,
  listSubmissions,
  updateExamPaperPath,
  updateSubmissionGrade,
} from './db.js';
import { generateOmrPdfBuffer } from './omr/generator.js';
import { scanOmrImageBuffer } from './omr/scanner.js';
import { scanCustomPaperImages } from './services/customPaperScanner.js';
import { gradeAnswers } from './services/grading.js';
import { parseExamFromPdfBuffer } from './services/pdfQuestionParser.js';
import { buildExamCsv, computeExamAnalytics } from './services/analytics.js';
import {
  loadStoredFileBuffer,
  persistLocalUploadToStorage,
  saveGeneratedBufferToStorage,
} from './services/fileStorage.js';
import { isSupabaseEnabled } from './services/supabaseClient.js';
import {
  type AuthedRequest,
  attachAuthUser,
  hashPassword,
  requireAuth,
  requireRole,
  signToken,
  verifyPassword,
} from './services/auth.js';
import { ensureSampleExam, newId } from './seed.js';
import type { Exam, ExamQuestion, PaperScanMode, Submission, UserRole } from './types.js';

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const safeExt = path.extname(file.originalname || '.jpg').replace(/[^a-zA-Z0-9.]/g, '') || '.jpg';
    cb(null, `${Date.now()}_${Math.random().toString(36).slice(2, 8)}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 15 * 1024 * 1024, files: 30 },
});

function sanitizeExamForStudent(exam: Exam) {
  return {
    ...exam,
    questions: exam.questions.map((q) => ({
      number: q.number,
      prompt: q.prompt,
      options: q.options,
    })),
  };
}

export function createApp() {
  if (!isSupabaseEnabled()) {
    getDb();
  }
  const seedReady = ensureSampleExam().catch(() => undefined);

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '5mb' }));
  app.use(async (_req, _res, next) => {
    await seedReady;
    next();
  });
  app.use(attachAuthUser);

  // Serve uploaded/annotated files from local disk cache or Supabase Storage
  app.get('/uploads/:filename', async (req, res) => {
    try {
      const found = await loadStoredFileBuffer(String(req.params.filename));
      if (!found) {
        res.status(404).json({ error: 'File not found' });
        return;
      }
      res.setHeader('Content-Type', found.contentType);
      res.send(found.buffer);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load file' });
    }
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      database: isSupabaseEnabled() ? 'supabase' : 'sqlite',
      visionProvider: process.env.GEMINI_API_KEY
        ? 'gemini'
        : process.env.OPENAI_API_KEY
          ? 'openai'
          : null,
    });
  });

  // Auth routes
  app.post('/api/auth/register', async (req, res) => {
    try {
      const body = req.body as {
        name?: string;
        email?: string;
        password?: string;
        role?: UserRole;
        rollNumber?: string;
      };

      const name = String(body.name ?? '').trim();
      const email = String(body.email ?? '').trim().toLowerCase();
      const password = String(body.password ?? '');
      const role: UserRole = body.role === 'teacher' ? 'teacher' : 'student';
      const rollNumber = String(body.rollNumber ?? '').trim();

      if (!name || !email || password.length < 4) {
        res.status(400).json({ error: 'Name, valid email, and password (min 4 chars) are required' });
        return;
      }

      if (await getUserByEmail(email)) {
        res.status(409).json({ error: 'An account with this email already exists' });
        return;
      }

      const user = await insertUser({
        id: newId('user'),
        name,
        email,
        rollNumber,
        role,
        passwordHash: hashPassword(password),
        createdAt: new Date().toISOString(),
      });

      const token = signToken(user);
      res.status(201).json({ token, user });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Registration failed' });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      const body = req.body as { email?: string; password?: string };
      const email = String(body.email ?? '').trim().toLowerCase();
      const password = String(body.password ?? '');

      const stored = await getUserByEmail(email);
      if (!stored || !verifyPassword(password, stored.passwordHash)) {
        res.status(401).json({ error: 'Invalid email or password' });
        return;
      }

      const user = {
        id: stored.id,
        name: stored.name,
        email: stored.email,
        rollNumber: stored.rollNumber,
        role: stored.role,
        createdAt: stored.createdAt,
      };
      const token = signToken(user);
      res.json({ token, user });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Login failed' });
    }
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: req.user });
  });

  // Exams
  app.get('/api/exams', requireAuth, async (req: AuthedRequest, res) => {
    const all = await listExams();
    if (req.user!.role === 'student') {
      res.json({ exams: all.filter((e) => e.allowInApp).map(sanitizeExamForStudent) });
      return;
    }
    res.json({ exams: all });
  });

  app.get('/api/exams/:id', requireAuth, async (req: AuthedRequest, res) => {
    const exam = await getExamById(String(req.params.id));
    if (!exam) {
      res.status(404).json({ error: 'Exam not found' });
      return;
    }
    if (req.query.mode === 'take' || req.user!.role === 'student') {
      res.json({ exam: sanitizeExamForStudent(exam) });
      return;
    }
    res.json({ exam });
  });

  app.post('/api/exams/parse-pdf', requireRole('teacher'), upload.single('file'), async (req, res) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'No PDF file uploaded (field: file)' });
        return;
      }
      const pdfBuf = await fs.readFile(req.file.path);
      const [parsed, storedPath] = await Promise.all([
        parseExamFromPdfBuffer(pdfBuf, req.file.originalname),
        persistLocalUploadToStorage(req.file.path, req.file.filename),
      ]);
      res.json({
        ...parsed,
        questionPaperPath: storedPath,
      });
    } catch (err) {
      res.status(422).json({
        error: err instanceof Error ? err.message : 'Failed to parse PDF',
      });
    }
  });

  app.post('/api/exams', requireRole('teacher'), async (req: AuthedRequest, res) => {
    const body = req.body as Partial<Exam> & {
      questions?: Array<Partial<ExamQuestion>>;
    };

    if (!body.title || !body.title.trim()) {
      res.status(400).json({ error: 'Exam title is required' });
      return;
    }
    if (!Array.isArray(body.questions) || body.questions.length === 0) {
      res.status(400).json({ error: 'At least one question is required' });
      return;
    }

    const optionsCount = Math.max(2, Math.min(5, Number(body.optionsCount ?? 4)));
    const paperScanMode: PaperScanMode =
      body.paperScanMode === 'STANDARD_OMR' ||
      body.paperScanMode === 'CUSTOM_PAPER' ||
      body.paperScanMode === 'BOTH'
        ? body.paperScanMode
        : 'BOTH';

    const questions: ExamQuestion[] = body.questions.map((q, idx) => ({
      number: Number(q.number ?? idx + 1),
      prompt: String(q.prompt ?? `Question ${idx + 1}`),
      options:
        Array.isArray(q.options) && q.options.length > 0
          ? q.options.map(String)
          : Array.from({ length: optionsCount }, (_, o) => `Option ${String.fromCharCode(65 + o)}`),
      correctOption: String(q.correctOption ?? 'A').trim().toUpperCase(),
    }));

    const exam: Exam = {
      id: newId('exam'),
      title: body.title.trim(),
      description: String(body.description ?? '').trim(),
      durationMinutes: Math.max(1, Number(body.durationMinutes ?? 30)),
      positiveMark: Number(body.positiveMark ?? 1),
      negativeMark: Math.max(0, Number(body.negativeMark ?? 0)),
      optionsCount,
      paperScanMode,
      allowInApp: body.allowInApp !== false,
      questionPaperPath:
        typeof body.questionPaperPath === 'string' && body.questionPaperPath.startsWith('/uploads/')
          ? body.questionPaperPath
          : null,
      questions,
      createdByUserId: req.user!.id,
      createdAt: new Date().toISOString(),
    };

    await insertExam(exam);
    res.status(201).json({ exam });
  });

  app.post(
    '/api/exams/:id/question-paper',
    requireRole('teacher'),
    upload.single('paper'),
    async (req, res) => {
      const exam = await getExamById(String(req.params.id));
      if (!exam) {
        res.status(404).json({ error: 'Exam not found' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'No paper file uploaded (field: paper)' });
        return;
      }
      const relPath = await persistLocalUploadToStorage(req.file.path, req.file.filename);
      await updateExamPaperPath(exam.id, relPath);
      res.json({ questionPaperPath: relPath });
    },
  );

  app.delete('/api/exams/:id', requireRole('teacher'), async (req, res) => {
    const ok = await deleteExam(String(req.params.id));
    if (!ok) {
      res.status(404).json({ error: 'Exam not found' });
      return;
    }
    res.json({ deleted: true });
  });

  // Printable OMR Sheet PDF Generator
  app.get('/api/exams/:id/omr-sheet', requireRole('teacher'), async (req, res) => {
    try {
      const exam = await getExamById(String(req.params.id));
      if (!exam) {
        res.status(404).json({ error: 'Exam not found' });
        return;
      }
      const qCountParam = req.query.questionCount ? Number(req.query.questionCount) : undefined;
      const optCountParam = req.query.optionsCount ? Number(req.query.optionsCount) : undefined;
      const sheetTitle = req.query.title ? String(req.query.title) : undefined;

      const pdfBuffer = await generateOmrPdfBuffer(exam, {
        questionCount: qCountParam,
        optionsCount: optCountParam,
        sheetTitle,
      });

      const safeName =
        exam.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || exam.id;
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}-omr-sheet.pdf"`);
      res.send(pdfBuffer);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to generate OMR PDF',
      });
    }
  });

  // Mode 1: In-App Exam Submission
  app.post('/api/exams/:id/submit-in-app', requireAuth, async (req: AuthedRequest, res) => {
    const exam = await getExamById(String(req.params.id));
    if (!exam) {
      res.status(404).json({ error: 'Exam not found' });
      return;
    }
    if (!exam.allowInApp) {
      res.status(400).json({ error: 'In-app exam taking is disabled for this exam' });
      return;
    }

    const body = req.body as {
      studentName?: string;
      studentRoll?: string;
      answers?: Record<string, string | null>;
    };

    const studentName = String(body.studentName ?? '').trim() || req.user!.name;
    const studentRoll = String(body.studentRoll ?? '').trim() || req.user!.rollNumber;
    const answers = body.answers ?? {};
    const grade = gradeAnswers(exam, answers);
    const now = new Date().toISOString();

    const submission: Submission = {
      id: newId('sub'),
      examId: exam.id,
      userId: req.user!.id,
      studentName,
      studentRoll,
      mode: 'IN_APP',
      status: 'finalized',
      answers,
      detections: null,
      scanImagePaths: [],
      annotatedImagePath: null,
      ...grade,
      createdAt: now,
      finalizedAt: now,
    };

    await insertSubmission(submission);
    res.status(201).json({ submission });
  });

  // Mode 2: Single Paper Scan Evaluation
  app.post('/api/exams/:id/scan', requireRole('teacher'), upload.array('files', 10), async (req, res) => {
    try {
      const exam = await getExamById(String(req.params.id));
      if (!exam) {
        res.status(404).json({ error: 'Exam not found' });
        return;
      }

      const files = (req.files as Express.Multer.File[] | undefined) ?? [];
      if (files.length === 0) {
        res.status(400).json({ error: 'Upload at least one photo or scan image (field: files)' });
        return;
      }

      const requestedMode = String(req.body.scanMode ?? '').trim();
      const effectiveMode: 'STANDARD_OMR' | 'CUSTOM_PAPER' =
        requestedMode === 'CUSTOM_PAPER'
          ? 'CUSTOM_PAPER'
          : requestedMode === 'STANDARD_OMR'
            ? 'STANDARD_OMR'
            : exam.paperScanMode === 'CUSTOM_PAPER'
              ? 'CUSTOM_PAPER'
              : 'STANDARD_OMR';

      if (exam.paperScanMode !== 'BOTH' && exam.paperScanMode !== effectiveMode) {
        res.status(400).json({
          error: `This exam is configured for ${exam.paperScanMode} paper evaluation only.`,
        });
        return;
      }

      const typedName = String(req.body.studentName ?? '').trim();
      const typedRoll = String(req.body.studentRoll ?? '').trim();
      const submissionId = newId('sub');
      const scanImagePaths = await Promise.all(
        files.map((f) => persistLocalUploadToStorage(f.path, f.filename)),
      );

      if (effectiveMode === 'STANDARD_OMR') {
        const firstBuf = await fs.readFile(files[0].path);
        const omrResult = await scanOmrImageBuffer(
          firstBuf,
          exam.questions.length,
          exam.optionsCount,
        );

        const resolvedRoll = typedRoll || omrResult.detectedRoll || '';
        const resolvedName =
          typedName || (resolvedRoll ? `Student #${resolvedRoll}` : 'Scanned Student');

        const annotatedPath = await saveGeneratedBufferToStorage(
          `${submissionId}_annotated.jpg`,
          omrResult.annotatedImageBuffer,
        );
        const grade = gradeAnswers(exam, omrResult.answers);
        const now = new Date().toISOString();

        const submission: Submission = {
          id: submissionId,
          examId: exam.id,
          userId: null,
          studentName: resolvedName,
          studentRoll: resolvedRoll,
          mode: 'OMR_SCAN',
          status: 'pending_review',
          answers: omrResult.answers,
          detections: omrResult.detections,
          scanImagePaths,
          annotatedImagePath: annotatedPath,
          ...grade,
          createdAt: now,
          finalizedAt: null,
        };

        await insertSubmission(submission);
        res.status(201).json({
          submission,
          needsReview: omrResult.needsReview,
          qrPayload: omrResult.qrPayload,
          parsedExamId: omrResult.parsedExamId,
          detectedRoll: omrResult.detectedRoll,
        });
        return;
      }

      const filePaths = files.map((f) => f.path);
      const customResult = await scanCustomPaperImages(exam, filePaths);
      const grade = gradeAnswers(exam, customResult.answers);
      const now = new Date().toISOString();

      const submission: Submission = {
        id: submissionId,
        examId: exam.id,
        userId: null,
        studentName: typedName || 'Scanned Student',
        studentRoll: typedRoll,
        mode: 'CUSTOM_PAPER_SCAN',
        status: 'pending_review',
        answers: customResult.answers,
        detections: customResult.detections,
        scanImagePaths,
        annotatedImagePath: scanImagePaths[0] ?? null,
        ...grade,
        createdAt: now,
        finalizedAt: null,
      };

      await insertSubmission(submission);
      res.status(201).json({
        submission,
        needsReview: customResult.needsReview,
        providerUsed: customResult.providerUsed,
      });
    } catch (err) {
      res.status(422).json({
        error: err instanceof Error ? err.message : 'Failed to evaluate scanned sheet',
      });
    }
  });

  // Batch OMR Scan
  app.post(
    '/api/exams/:id/scan-batch',
    requireRole('teacher'),
    upload.array('files', 25),
    async (req, res) => {
      const exam = await getExamById(String(req.params.id));
      if (!exam) {
        res.status(404).json({ error: 'Exam not found' });
        return;
      }
      if (exam.paperScanMode === 'CUSTOM_PAPER') {
        res.status(400).json({ error: 'Batch OMR scan requires STANDARD_OMR or BOTH mode.' });
        return;
      }

      const files = (req.files as Express.Multer.File[] | undefined) ?? [];
      if (files.length === 0) {
        res.status(400).json({ error: 'Upload at least one OMR sheet image (field: files)' });
        return;
      }

      const results: Array<{
        filename: string;
        ok: boolean;
        submission?: Submission;
        needsReview?: boolean;
        detectedRoll?: string | null;
        error?: string;
      }> = [];

      for (const file of files) {
        try {
          const buf = await fs.readFile(file.path);
          const [omrResult, rawStoredPath] = await Promise.all([
            scanOmrImageBuffer(buf, exam.questions.length, exam.optionsCount),
            persistLocalUploadToStorage(file.path, file.filename),
          ]);
          const submissionId = newId('sub');
          const annotatedPath = await saveGeneratedBufferToStorage(
            `${submissionId}_annotated.jpg`,
            omrResult.annotatedImageBuffer,
          );
          const grade = gradeAnswers(exam, omrResult.answers);
          const detectedRoll = omrResult.detectedRoll;
          const studentRoll = detectedRoll ?? '';
          const studentName = studentRoll ? `Student #${studentRoll}` : file.originalname || 'Scanned Student';
          const now = new Date().toISOString();

          const submission: Submission = {
            id: submissionId,
            examId: exam.id,
            userId: null,
            studentName,
            studentRoll,
            mode: 'OMR_SCAN',
            status: 'pending_review',
            answers: omrResult.answers,
            detections: omrResult.detections,
            scanImagePaths: [rawStoredPath],
            annotatedImagePath: annotatedPath,
            ...grade,
            createdAt: now,
            finalizedAt: null,
          };

          await insertSubmission(submission);
          results.push({
            filename: file.originalname,
            ok: true,
            submission,
            needsReview: omrResult.needsReview,
            detectedRoll,
          });
        } catch (err) {
          results.push({
            filename: file.originalname,
            ok: false,
            error: err instanceof Error ? err.message : 'Failed to scan sheet',
          });
        }
      }

      res.status(201).json({ results });
    },
  );

  // Review & Confirm scanned submission
  app.post('/api/submissions/:id/confirm', requireRole('teacher'), async (req, res) => {
    const existing = await getSubmissionById(String(req.params.id));
    if (!existing) {
      res.status(404).json({ error: 'Submission not found' });
      return;
    }
    const exam = await getExamById(existing.examId);
    if (!exam) {
      res.status(404).json({ error: 'Parent exam not found' });
      return;
    }

    const body = req.body as {
      answers?: Record<string, string | null>;
      studentName?: string;
      studentRoll?: string;
    };
    const mergedAnswers = body.answers ?? existing.answers;
    const grade = gradeAnswers(exam, mergedAnswers);
    const updated = await updateSubmissionGrade(existing.id, {
      status: 'finalized',
      studentName: body.studentName?.trim() || existing.studentName,
      studentRoll: body.studentRoll !== undefined ? body.studentRoll.trim() : existing.studentRoll,
      answers: mergedAnswers,
      ...grade,
      finalizedAt: new Date().toISOString(),
    });

    res.json({ submission: updated });
  });

  app.get('/api/submissions', requireAuth, async (req: AuthedRequest, res) => {
    const examId = req.query.examId ? String(req.query.examId) : undefined;
    const userId = req.user!.role === 'student' ? req.user!.id : undefined;
    res.json({ submissions: await listSubmissions({ examId, userId }) });
  });

  app.get('/api/submissions/:id', requireAuth, async (req: AuthedRequest, res) => {
    const submission = await getSubmissionById(String(req.params.id));
    if (!submission) {
      res.status(404).json({ error: 'Submission not found' });
      return;
    }
    if (req.user!.role === 'student' && submission.userId !== req.user!.id) {
      res.status(403).json({ error: 'Access denied' });
      return;
    }
    res.json({ submission });
  });

  // Analytics & CSV Export
  app.get('/api/exams/:id/analytics', requireRole('teacher'), async (req, res) => {
    const exam = await getExamById(String(req.params.id));
    if (!exam) {
      res.status(404).json({ error: 'Exam not found' });
      return;
    }
    const submissions = await listSubmissions({ examId: exam.id });
    res.json({ analytics: computeExamAnalytics(exam, submissions) });
  });

  app.get('/api/exams/:id/export.csv', requireRole('teacher'), async (req, res) => {
    const exam = await getExamById(String(req.params.id));
    if (!exam) {
      res.status(404).json({ error: 'Exam not found' });
      return;
    }
    const submissions = await listSubmissions({ examId: exam.id });
    const csv = buildExamCsv(exam, submissions);
    const safeName =
      exam.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || exam.id;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}-results.csv"`);
    res.send(csv);
  });

  return app;
}
