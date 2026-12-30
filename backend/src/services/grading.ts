import type { Exam, GradeSummary } from '../types.js';

export function gradeAnswers(
  exam: Exam,
  answers: Record<string, string | null | undefined>,
): GradeSummary {
  let correctCount = 0;
  let wrongCount = 0;
  let blankCount = 0;

  for (const q of exam.questions) {
    const raw = answers[String(q.number)];
    const selected = raw ? raw.trim().toUpperCase() : null;
    if (!selected) {
      blankCount += 1;
    } else if (selected === q.correctOption.trim().toUpperCase()) {
      correctCount += 1;
    } else {
      wrongCount += 1;
    }
  }

  const rawScore = correctCount * exam.positiveMark - wrongCount * exam.negativeMark;
  const score = Math.round(rawScore * 100) / 100;
  const maxScore = Math.round(exam.questions.length * exam.positiveMark * 100) / 100;

  return {
    score,
    maxScore,
    correctCount,
    wrongCount,
    blankCount,
  };
}
