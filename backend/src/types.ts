export type UserRole = 'teacher' | 'student';

export interface User {
  id: string;
  name: string;
  email: string;
  rollNumber: string;
  role: UserRole;
  createdAt: string;
}

export interface StoredUser extends User {
  passwordHash: string;
}

export type PaperScanMode = 'STANDARD_OMR' | 'CUSTOM_PAPER' | 'BOTH';

export type SubmissionMode = 'IN_APP' | 'OMR_SCAN' | 'CUSTOM_PAPER_SCAN';

export type SubmissionStatus = 'pending_review' | 'finalized';

export type DetectionStatus = 'selected' | 'blank' | 'ambiguous' | 'low_confidence';

export interface ExamQuestion {
  number: number;
  prompt: string;
  options: string[];
  correctOption: string; // 'A' | 'B' | 'C' | 'D' | 'E'
}

export interface Exam {
  id: string;
  title: string;
  description: string;
  durationMinutes: number;
  positiveMark: number;
  negativeMark: number;
  optionsCount: number; // 4 or 5
  paperScanMode: PaperScanMode;
  allowInApp: boolean;
  questionPaperPath: string | null;
  questions: ExamQuestion[];
  createdByUserId: string | null;
  createdAt: string;
}

export interface DetectionItem {
  questionNumber: number;
  detectedOption: string | null;
  status: DetectionStatus;
  confidence: number;
  fillRatios?: Record<string, number>;
  note?: string;
}

export interface Submission {
  id: string;
  examId: string;
  userId: string | null;
  studentName: string;
  studentRoll: string;
  mode: SubmissionMode;
  status: SubmissionStatus;
  answers: Record<string, string | null>;
  detections: DetectionItem[] | null;
  scanImagePaths: string[];
  annotatedImagePath: string | null;
  score: number;
  maxScore: number;
  correctCount: number;
  wrongCount: number;
  blankCount: number;
  createdAt: string;
  finalizedAt: string | null;
}

export interface GradeSummary {
  score: number;
  maxScore: number;
  correctCount: number;
  wrongCount: number;
  blankCount: number;
}

export interface QuestionAnalytics {
  questionNumber: number;
  prompt: string;
  correctOption: string;
  attempts: number;
  correctCount: number;
  wrongCount: number;
  blankCount: number;
  accuracyPercent: number;
  optionCounts: Record<string, number>;
}

export interface ExamAnalytics {
  examId: string;
  examTitle: string;
  totalSubmissions: number;
  finalizedCount: number;
  pendingReviewCount: number;
  averageScore: number;
  averagePercent: number;
  highestScore: number;
  lowestScore: number;
  passRatePercent: number;
  modeCounts: Record<SubmissionMode, number>;
  questionStats: QuestionAnalytics[];
}
