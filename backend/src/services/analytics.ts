import { OPTION_LABELS } from '../omr/layout.js';
import type { Exam, ExamAnalytics, QuestionAnalytics, Submission, SubmissionMode } from '../types.js';

export function computeExamAnalytics(exam: Exam, submissions: Submission[]): ExamAnalytics {
  const totalSubmissions = submissions.length;
  const finalizedCount = submissions.filter((s) => s.status === 'finalized').length;
  const pendingReviewCount = totalSubmissions - finalizedCount;

  const modeCounts: Record<SubmissionMode, number> = {
    IN_APP: 0,
    OMR_SCAN: 0,
    CUSTOM_PAPER_SCAN: 0,
  };
  for (const s of submissions) {
    modeCounts[s.mode] = (modeCounts[s.mode] ?? 0) + 1;
  }

  let averageScore = 0;
  let averagePercent = 0;
  let highestScore = 0;
  let lowestScore = 0;
  let passRatePercent = 0;

  if (totalSubmissions > 0) {
    const scores = submissions.map((s) => s.score);
    const totalScore = scores.reduce((a, b) => a + b, 0);
    averageScore = Math.round((totalScore / totalSubmissions) * 100) / 100;
    highestScore = Math.max(...scores);
    lowestScore = Math.min(...scores);

    const maxScore = exam.questions.length * exam.positiveMark;
    averagePercent = maxScore > 0 ? Math.round((averageScore / maxScore) * 1000) / 10 : 0;
    const passed = submissions.filter((s) => (s.maxScore > 0 ? s.score / s.maxScore >= 0.4 : true)).length;
    passRatePercent = Math.round((passed / totalSubmissions) * 1000) / 10;
  }

  const validOptions = OPTION_LABELS.slice(0, exam.optionsCount);
  const questionStats: QuestionAnalytics[] = exam.questions.map((q) => {
    const optionCounts: Record<string, number> = {};
    for (const opt of validOptions) optionCounts[opt] = 0;

    let correctCount = 0;
    let wrongCount = 0;
    let blankCount = 0;

    for (const sub of submissions) {
      const chosen = sub.answers[String(q.number)]?.trim().toUpperCase() || null;
      if (!chosen) {
        blankCount += 1;
      } else {
        if (optionCounts[chosen] !== undefined) {
          optionCounts[chosen] += 1;
        }
        if (chosen === q.correctOption.trim().toUpperCase()) {
          correctCount += 1;
        } else {
          wrongCount += 1;
        }
      }
    }

    const attempts = totalSubmissions;
    const accuracyPercent = attempts > 0 ? Math.round((correctCount / attempts) * 1000) / 10 : 0;

    return {
      questionNumber: q.number,
      prompt: q.prompt,
      correctOption: q.correctOption,
      attempts,
      correctCount,
      wrongCount,
      blankCount,
      accuracyPercent,
      optionCounts,
    };
  });

  return {
    examId: exam.id,
    examTitle: exam.title,
    totalSubmissions,
    finalizedCount,
    pendingReviewCount,
    averageScore,
    averagePercent,
    highestScore,
    lowestScore,
    passRatePercent,
    modeCounts,
    questionStats,
  };
}

function csvCell(val: unknown): string {
  const s = String(val ?? '');
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildExamCsv(exam: Exam, submissions: Submission[]): string {
  const headers = [
    'Submission ID',
    'Student Name',
    'Roll Number',
    'Mode',
    'Status',
    'Score',
    'Max Score',
    'Percentage',
    'Correct',
    'Wrong',
    'Blank',
    'Submitted At',
    'Finalized At',
    ...exam.questions.map((q) => `Q${q.number} (Key: ${q.correctOption})`),
  ];

  const rows = [headers.map(csvCell).join(',')];

  for (const s of submissions) {
    const pct = s.maxScore > 0 ? `${Math.round((s.score / s.maxScore) * 1000) / 10}%` : '0%';
    const cols = [
      s.id,
      s.studentName,
      s.studentRoll,
      s.mode,
      s.status,
      s.score,
      s.maxScore,
      pct,
      s.correctCount,
      s.wrongCount,
      s.blankCount,
      s.createdAt,
      s.finalizedAt ?? '',
      ...exam.questions.map((q) => s.answers[String(q.number)] ?? ''),
    ];
    rows.push(cols.map(csvCell).join(','));
  }

  return rows.join('\r\n');
}
