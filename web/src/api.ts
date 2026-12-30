import type {
  BatchScanResultItem,
  Exam,
  ExamAnalytics,
  ExamQuestion,
  PaperScanMode,
  Submission,
  User,
  UserRole,
} from './types';

const TOKEN_STORAGE_KEY = 'examflow_auth_token';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

async function jsonFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init?.headers);
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const res = await fetch(url, { ...init, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  health: () => jsonFetch<{ ok: boolean; visionProvider: string | null }>('/api/health'),

  login: (email: string, password: string) =>
    jsonFetch<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    }),

  register: (payload: {
    name: string;
    email: string;
    password: string;
    role: UserRole;
    rollNumber?: string;
  }) =>
    jsonFetch<{ token: string; user: User }>('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  me: () => jsonFetch<{ user: User }>('/api/auth/me').then((r) => r.user),

  listExams: () => jsonFetch<{ exams: Exam[] }>('/api/exams').then((r) => r.exams),

  getExam: (id: string, mode?: 'take') =>
    jsonFetch<{ exam: Exam }>(`/api/exams/${id}${mode ? `?mode=${mode}` : ''}`).then((r) => r.exam),

  createExam: (payload: {
    title: string;
    description: string;
    durationMinutes: number;
    positiveMark: number;
    negativeMark: number;
    optionsCount: number;
    paperScanMode: PaperScanMode;
    allowInApp: boolean;
    questionPaperPath?: string | null;
    questions: ExamQuestion[];
  }) =>
    jsonFetch<{ exam: Exam }>('/api/exams', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }).then((r) => r.exam),

  parseExamPdf: async (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return jsonFetch<{
      titleSuggestion: string;
      optionsCount: number;
      questions: ExamQuestion[];
      parserUsed: 'local_text' | 'gemini_pdf';
      totalPages: number;
      warnings: string[];
      questionPaperPath: string;
    }>('/api/exams/parse-pdf', {
      method: 'POST',
      body: form,
    });
  },

  uploadQuestionPaper: async (examId: string, file: File) => {
    const form = new FormData();
    form.append('paper', file);
    return jsonFetch<{ questionPaperPath: string }>(`/api/exams/${examId}/question-paper`, {
      method: 'POST',
      body: form,
    });
  },

  deleteExam: (examId: string) =>
    jsonFetch<{ deleted: boolean }>(`/api/exams/${examId}`, { method: 'DELETE' }),

  omrSheetUrl: (
    examId: string,
    opts?: { questionCount?: number; optionsCount?: number; title?: string },
  ) => {
    const params = new URLSearchParams();
    if (opts?.questionCount) params.set('questionCount', String(opts.questionCount));
    if (opts?.optionsCount) params.set('optionsCount', String(opts.optionsCount));
    if (opts?.title) params.set('title', opts.title);
    const token = getStoredToken();
    if (token) params.set('token', token);
    const qs = params.toString();
    return `/api/exams/${examId}/omr-sheet${qs ? `?${qs}` : ''}`;
  },

  exportCsvUrl: (examId: string) => {
    const token = getStoredToken();
    return `/api/exams/${examId}/export.csv${token ? `?token=${encodeURIComponent(token)}` : ''}`;
  },

  getAnalytics: (examId: string) =>
    jsonFetch<{ analytics: ExamAnalytics }>(`/api/exams/${examId}/analytics`).then(
      (r) => r.analytics,
    ),

  submitInApp: (
    examId: string,
    payload: {
      studentName: string;
      studentRoll: string;
      answers: Record<string, string | null>;
    },
  ) =>
    jsonFetch<{ submission: Submission }>(`/api/exams/${examId}/submit-in-app`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }).then((r) => r.submission),

  scanPaper: (
    examId: string,
    payload: {
      studentName: string;
      studentRoll: string;
      scanMode: 'STANDARD_OMR' | 'CUSTOM_PAPER';
      files: File[];
    },
  ) => {
    const form = new FormData();
    form.append('studentName', payload.studentName);
    form.append('studentRoll', payload.studentRoll);
    form.append('scanMode', payload.scanMode);
    for (const file of payload.files) {
      form.append('files', file);
    }
    return jsonFetch<{
      submission: Submission;
      needsReview: boolean;
      qrPayload?: string | null;
      detectedRoll?: string | null;
      providerUsed?: string;
    }>(`/api/exams/${examId}/scan`, {
      method: 'POST',
      body: form,
    });
  },

  scanBatch: (examId: string, files: File[]) => {
    const form = new FormData();
    for (const file of files) {
      form.append('files', file);
    }
    return jsonFetch<{ results: BatchScanResultItem[] }>(`/api/exams/${examId}/scan-batch`, {
      method: 'POST',
      body: form,
    });
  },

  confirmSubmission: (
    submissionId: string,
    payload: {
      answers: Record<string, string | null>;
      studentName?: string;
      studentRoll?: string;
    },
  ) =>
    jsonFetch<{ submission: Submission }>(`/api/submissions/${submissionId}/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }).then((r) => r.submission),

  listSubmissions: (examId?: string) =>
    jsonFetch<{ submissions: Submission[] }>(
      `/api/submissions${examId ? `?examId=${encodeURIComponent(examId)}` : ''}`,
    ).then((r) => r.submissions),
};
