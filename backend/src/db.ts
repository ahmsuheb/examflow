import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { getSupabaseAdmin, setForceLocalSqlite } from './services/supabaseClient.js';
import type {
  DetectionItem,
  Exam,
  ExamQuestion,
  PaperScanMode,
  StoredUser,
  Submission,
  SubmissionMode,
  SubmissionStatus,
  User,
  UserRole,
} from './types.js';

const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
export const GENERATED_DIR = path.join(DATA_DIR, 'generated');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(GENERATED_DIR, { recursive: true });

let dbInstance: DatabaseSync | null = null;

function ensureColumn(db: DatabaseSync, table: string, column: string, definition: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export function getDb(dbPath = path.join(DATA_DIR, 'exam_app.sqlite')): DatabaseSync {
  if (dbInstance) return dbInstance;
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      roll_number TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS exams (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      duration_minutes INTEGER NOT NULL DEFAULT 30,
      positive_mark REAL NOT NULL DEFAULT 1,
      negative_mark REAL NOT NULL DEFAULT 0,
      options_count INTEGER NOT NULL DEFAULT 4,
      paper_scan_mode TEXT NOT NULL DEFAULT 'BOTH',
      allow_in_app INTEGER NOT NULL DEFAULT 1,
      question_paper_path TEXT,
      questions_json TEXT NOT NULL,
      created_by_user_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS submissions (
      id TEXT PRIMARY KEY,
      exam_id TEXT NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
      user_id TEXT,
      student_name TEXT NOT NULL,
      student_roll TEXT NOT NULL DEFAULT '',
      mode TEXT NOT NULL,
      status TEXT NOT NULL,
      answers_json TEXT NOT NULL,
      detections_json TEXT,
      scan_image_paths_json TEXT NOT NULL DEFAULT '[]',
      annotated_image_path TEXT,
      score REAL NOT NULL DEFAULT 0,
      max_score REAL NOT NULL DEFAULT 0,
      correct_count INTEGER NOT NULL DEFAULT 0,
      wrong_count INTEGER NOT NULL DEFAULT 0,
      blank_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      finalized_at TEXT
    );
  `);

  ensureColumn(db, 'exams', 'created_by_user_id', 'TEXT');
  ensureColumn(db, 'submissions', 'user_id', 'TEXT');

  dbInstance = db;
  return db;
}

export function resetDbForTests(dbPath: string): DatabaseSync {
  setForceLocalSqlite(true);
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
  return getDb(dbPath);
}

function parseJsonField<T>(val: unknown, fallback: T): T {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'string') return JSON.parse(val) as T;
  return val as T;
}

function rowToUser(row: Record<string, unknown>): StoredUser {
  return {
    id: String(row.id),
    name: String(row.name),
    email: String(row.email),
    rollNumber: String(row.roll_number ?? ''),
    role: String(row.role) as UserRole,
    passwordHash: String(row.password_hash),
    createdAt: String(row.created_at),
  };
}

export function stripPassword(u: StoredUser): User {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    rollNumber: u.rollNumber,
    role: u.role,
    createdAt: u.createdAt,
  };
}

function rowToExam(row: Record<string, unknown>): Exam {
  return {
    id: String(row.id),
    title: String(row.title),
    description: String(row.description ?? ''),
    durationMinutes: Number(row.duration_minutes),
    positiveMark: Number(row.positive_mark),
    negativeMark: Number(row.negative_mark),
    optionsCount: Number(row.options_count),
    paperScanMode: String(row.paper_scan_mode) as PaperScanMode,
    allowInApp: Boolean(row.allow_in_app),
    questionPaperPath: row.question_paper_path ? String(row.question_paper_path) : null,
    questions: parseJsonField<ExamQuestion[]>(row.questions_json, []),
    createdByUserId: row.created_by_user_id ? String(row.created_by_user_id) : null,
    createdAt: String(row.created_at),
  };
}

function rowToSubmission(row: Record<string, unknown>): Submission {
  return {
    id: String(row.id),
    examId: String(row.exam_id),
    userId: row.user_id ? String(row.user_id) : null,
    studentName: String(row.student_name),
    studentRoll: String(row.student_roll ?? ''),
    mode: String(row.mode) as SubmissionMode,
    status: String(row.status) as SubmissionStatus,
    answers: parseJsonField<Record<string, string | null>>(row.answers_json, {}),
    detections: row.detections_json
      ? parseJsonField<DetectionItem[] | null>(row.detections_json, null)
      : null,
    scanImagePaths: parseJsonField<string[]>(row.scan_image_paths_json, []),
    annotatedImagePath: row.annotated_image_path ? String(row.annotated_image_path) : null,
    score: Number(row.score),
    maxScore: Number(row.max_score),
    correctCount: Number(row.correct_count),
    wrongCount: Number(row.wrong_count),
    blankCount: Number(row.blank_count),
    createdAt: String(row.created_at),
    finalizedAt: row.finalized_at ? String(row.finalized_at) : null,
  };
}

export async function getUserByEmail(email: string): Promise<StoredUser | null> {
  const normalized = email.trim().toLowerCase();
  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { data, error } = await supabase
      .from('app_users')
      .select('*')
      .ilike('email', normalized)
      .maybeSingle();
    if (error) throw new Error(`Supabase getUserByEmail error: ${error.message}`);
    return data ? rowToUser(data as Record<string, unknown>) : null;
  }

  const db = getDb();
  const row = db
    .prepare('SELECT * FROM users WHERE LOWER(email) = LOWER(?)')
    .get(normalized) as Record<string, unknown> | undefined;
  return row ? rowToUser(row) : null;
}

export async function getUserById(id: string): Promise<User | null> {
  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { data, error } = await supabase
      .from('app_users')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) throw new Error(`Supabase getUserById error: ${error.message}`);
    return data ? stripPassword(rowToUser(data as Record<string, unknown>)) : null;
  }

  const db = getDb();
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return row ? stripPassword(rowToUser(row)) : null;
}

export async function insertUser(user: StoredUser): Promise<User> {
  const email = user.email.trim().toLowerCase();
  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { error } = await supabase.from('app_users').insert({
      id: user.id,
      name: user.name,
      email,
      roll_number: user.rollNumber,
      role: user.role,
      password_hash: user.passwordHash,
      created_at: user.createdAt,
    });
    if (error) throw new Error(`Supabase insertUser error: ${error.message}`);
    return stripPassword({ ...user, email });
  }

  const db = getDb();
  db.prepare(`
    INSERT INTO users (id, name, email, roll_number, role, password_hash, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(user.id, user.name, email, user.rollNumber, user.role, user.passwordHash, user.createdAt);
  return stripPassword({ ...user, email });
}

export async function listExams(): Promise<Exam[]> {
  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { data, error } = await supabase
      .from('exams')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw new Error(`Supabase listExams error: ${error.message}`);
    return (data ?? []).map((r) => rowToExam(r as Record<string, unknown>));
  }

  const db = getDb();
  const rows = db.prepare('SELECT * FROM exams ORDER BY created_at DESC').all() as Record<string, unknown>[];
  return rows.map(rowToExam);
}

export async function getExamById(id: string): Promise<Exam | null> {
  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { data, error } = await supabase.from('exams').select('*').eq('id', id).maybeSingle();
    if (error) throw new Error(`Supabase getExamById error: ${error.message}`);
    return data ? rowToExam(data as Record<string, unknown>) : null;
  }

  const db = getDb();
  const row = db.prepare('SELECT * FROM exams WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return row ? rowToExam(row) : null;
}

export async function insertExam(exam: Exam): Promise<Exam> {
  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { error } = await supabase.from('exams').insert({
      id: exam.id,
      title: exam.title,
      description: exam.description,
      duration_minutes: exam.durationMinutes,
      positive_mark: exam.positiveMark,
      negative_mark: exam.negativeMark,
      options_count: exam.optionsCount,
      paper_scan_mode: exam.paperScanMode,
      allow_in_app: exam.allowInApp,
      question_paper_path: exam.questionPaperPath,
      questions_json: exam.questions,
      created_by_user_id: exam.createdByUserId,
      created_at: exam.createdAt,
    });
    if (error) throw new Error(`Supabase insertExam error: ${error.message}`);
    return exam;
  }

  const db = getDb();
  db.prepare(`
    INSERT INTO exams (
      id, title, description, duration_minutes, positive_mark, negative_mark,
      options_count, paper_scan_mode, allow_in_app, question_paper_path,
      questions_json, created_by_user_id, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    exam.id,
    exam.title,
    exam.description,
    exam.durationMinutes,
    exam.positiveMark,
    exam.negativeMark,
    exam.optionsCount,
    exam.paperScanMode,
    exam.allowInApp ? 1 : 0,
    exam.questionPaperPath,
    JSON.stringify(exam.questions),
    exam.createdByUserId,
    exam.createdAt,
  );
  return exam;
}

export async function updateExamPaperPath(examId: string, paperPath: string): Promise<void> {
  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { error } = await supabase
      .from('exams')
      .update({ question_paper_path: paperPath })
      .eq('id', examId);
    if (error) throw new Error(`Supabase updateExamPaperPath error: ${error.message}`);
    return;
  }

  const db = getDb();
  db.prepare('UPDATE exams SET question_paper_path = ? WHERE id = ?').run(paperPath, examId);
}

export async function deleteExam(examId: string): Promise<boolean> {
  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { data, error } = await supabase
      .from('exams')
      .delete()
      .eq('id', examId)
      .select('id');
    if (error) throw new Error(`Supabase deleteExam error: ${error.message}`);
    return (data ?? []).length > 0;
  }

  const db = getDb();
  const res = db.prepare('DELETE FROM exams WHERE id = ?').run(examId);
  return Number(res.changes) > 0;
}

export async function insertSubmission(sub: Submission): Promise<Submission> {
  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { error } = await supabase.from('submissions').insert({
      id: sub.id,
      exam_id: sub.examId,
      user_id: sub.userId,
      student_name: sub.studentName,
      student_roll: sub.studentRoll,
      mode: sub.mode,
      status: sub.status,
      answers_json: sub.answers,
      detections_json: sub.detections,
      scan_image_paths_json: sub.scanImagePaths,
      annotated_image_path: sub.annotatedImagePath,
      score: sub.score,
      max_score: sub.maxScore,
      correct_count: sub.correctCount,
      wrong_count: sub.wrongCount,
      blank_count: sub.blankCount,
      created_at: sub.createdAt,
      finalized_at: sub.finalizedAt,
    });
    if (error) throw new Error(`Supabase insertSubmission error: ${error.message}`);
    return sub;
  }

  const db = getDb();
  db.prepare(`
    INSERT INTO submissions (
      id, exam_id, user_id, student_name, student_roll, mode, status,
      answers_json, detections_json, scan_image_paths_json, annotated_image_path,
      score, max_score, correct_count, wrong_count, blank_count,
      created_at, finalized_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    sub.id,
    sub.examId,
    sub.userId,
    sub.studentName,
    sub.studentRoll,
    sub.mode,
    sub.status,
    JSON.stringify(sub.answers),
    sub.detections ? JSON.stringify(sub.detections) : null,
    JSON.stringify(sub.scanImagePaths),
    sub.annotatedImagePath,
    sub.score,
    sub.maxScore,
    sub.correctCount,
    sub.wrongCount,
    sub.blankCount,
    sub.createdAt,
    sub.finalizedAt,
  );
  return sub;
}

export async function listSubmissions(filter?: {
  examId?: string;
  userId?: string;
}): Promise<Submission[]> {
  const supabase = getSupabaseAdmin();
  if (supabase) {
    let query = supabase.from('submissions').select('*').order('created_at', { ascending: false });
    if (filter?.examId) query = query.eq('exam_id', filter.examId);
    if (filter?.userId) query = query.eq('user_id', filter.userId);
    const { data, error } = await query;
    if (error) throw new Error(`Supabase listSubmissions error: ${error.message}`);
    return (data ?? []).map((r) => rowToSubmission(r as Record<string, unknown>));
  }

  const db = getDb();
  const clauses: string[] = [];
  const params: string[] = [];
  if (filter?.examId) {
    clauses.push('exam_id = ?');
    params.push(filter.examId);
  }
  if (filter?.userId) {
    clauses.push('user_id = ?');
    params.push(filter.userId);
  }
  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db
    .prepare(`SELECT * FROM submissions ${where} ORDER BY created_at DESC`)
    .all(...params) as Record<string, unknown>[];
  return rows.map(rowToSubmission);
}

export async function getSubmissionById(id: string): Promise<Submission | null> {
  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { data, error } = await supabase
      .from('submissions')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) throw new Error(`Supabase getSubmissionById error: ${error.message}`);
    return data ? rowToSubmission(data as Record<string, unknown>) : null;
  }

  const db = getDb();
  const row = db.prepare('SELECT * FROM submissions WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return row ? rowToSubmission(row) : null;
}

export async function updateSubmissionGrade(
  id: string,
  updates: {
    status: SubmissionStatus;
    studentName?: string;
    studentRoll?: string;
    answers: Record<string, string | null>;
    score: number;
    maxScore: number;
    correctCount: number;
    wrongCount: number;
    blankCount: number;
    finalizedAt: string | null;
  },
): Promise<Submission | null> {
  const existing = await getSubmissionById(id);
  if (!existing) return null;

  const nextName = updates.studentName ?? existing.studentName;
  const nextRoll = updates.studentRoll ?? existing.studentRoll;

  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { error } = await supabase
      .from('submissions')
      .update({
        status: updates.status,
        student_name: nextName,
        student_roll: nextRoll,
        answers_json: updates.answers,
        score: updates.score,
        max_score: updates.maxScore,
        correct_count: updates.correctCount,
        wrong_count: updates.wrongCount,
        blank_count: updates.blankCount,
        finalized_at: updates.finalizedAt,
      })
      .eq('id', id);
    if (error) throw new Error(`Supabase updateSubmissionGrade error: ${error.message}`);
    return getSubmissionById(id);
  }

  const db = getDb();
  db.prepare(`
    UPDATE submissions
    SET status = ?, student_name = ?, student_roll = ?, answers_json = ?,
        score = ?, max_score = ?, correct_count = ?, wrong_count = ?,
        blank_count = ?, finalized_at = ?
    WHERE id = ?
  `).run(
    updates.status,
    nextName,
    nextRoll,
    JSON.stringify(updates.answers),
    updates.score,
    updates.maxScore,
    updates.correctCount,
    updates.wrongCount,
    updates.blankCount,
    updates.finalizedAt,
    id,
  );
  return getSubmissionById(id);
}
