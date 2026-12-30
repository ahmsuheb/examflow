import crypto from 'node:crypto';
import { getExamById, getUserByEmail, insertExam, insertUser, listExams } from './db.js';
import { hashPassword } from './services/auth.js';
import type { Exam } from './types.js';

export async function ensureDemoUsers(): Promise<void> {
  if (!(await getUserByEmail('teacher@examflow.local'))) {
    await insertUser({
      id: 'user_teacher_demo',
      name: 'Prof. Demo Teacher',
      email: 'teacher@examflow.local',
      rollNumber: '',
      role: 'teacher',
      passwordHash: hashPassword('teacher123'),
      createdAt: new Date().toISOString(),
    });
  }

  if (!(await getUserByEmail('student@examflow.local'))) {
    await insertUser({
      id: 'user_student_demo',
      name: 'Alex Student',
      email: 'student@examflow.local',
      rollNumber: '0101',
      role: 'student',
      passwordHash: hashPassword('student123'),
      createdAt: new Date().toISOString(),
    });
  }
}

let inFlightSeed: Promise<Exam> | null = null;

export function ensureSampleExam(): Promise<Exam> {
  if (!inFlightSeed) {
    inFlightSeed = runEnsureSampleExam().finally(() => {
      inFlightSeed = null;
    });
  }
  return inFlightSeed;
}

async function runEnsureSampleExam(): Promise<Exam> {
  await ensureDemoUsers();
  const existing = await listExams();
  if (existing.length > 0) return existing[0];

  const sample: Exam = {
    id: 'demo-mcq-10',
    title: 'General Science & Aptitude (Sample 10 MCQs)',
    description:
      'Sample exam configured for both In-App taking and Paper Scanning (Standard OMR or Custom Paper).',
    durationMinutes: 15,
    positiveMark: 1,
    negativeMark: 0.25,
    optionsCount: 4,
    paperScanMode: 'BOTH',
    allowInApp: true,
    questionPaperPath: null,
    createdByUserId: 'user_teacher_demo',
    createdAt: new Date().toISOString(),
    questions: [
      {
        number: 1,
        prompt: 'Which planet is known as the Red Planet?',
        options: ['Venus', 'Mars', 'Jupiter', 'Saturn'],
        correctOption: 'B',
      },
      {
        number: 2,
        prompt: 'What is the chemical symbol for Gold?',
        options: ['Ag', 'Gd', 'Au', 'Go'],
        correctOption: 'C',
      },
      {
        number: 3,
        prompt: 'If 3x + 7 = 22, what is the value of x?',
        options: ['3', '4', '5', '6'],
        correctOption: 'C',
      },
      {
        number: 4,
        prompt: 'Which data structure operates on FIFO (First-In, First-Out)?',
        options: ['Stack', 'Queue', 'Binary Tree', 'Graph'],
        correctOption: 'B',
      },
      {
        number: 5,
        prompt: 'What is the approximate speed of light in vacuum?',
        options: ['3 x 10^8 m/s', '3 x 10^6 m/s', '1.5 x 10^8 m/s', '3 x 10^5 m/s'],
        correctOption: 'A',
      },
      {
        number: 6,
        prompt: 'Which gas makes up ~78% of Earth’s atmosphere?',
        options: ['Oxygen', 'Carbon Dioxide', 'Argon', 'Nitrogen'],
        correctOption: 'D',
      },
      {
        number: 7,
        prompt: 'What is the square root of 144?',
        options: ['11', '12', '13', '14'],
        correctOption: 'B',
      },
      {
        number: 8,
        prompt: 'Which HTTP status code indicates a resource was successfully created?',
        options: ['200', '201', '204', '301'],
        correctOption: 'B',
      },
      {
        number: 9,
        prompt: 'Which organelle is called the powerhouse of the cell?',
        options: ['Nucleus', 'Ribosome', 'Mitochondria', 'Golgi apparatus'],
        correctOption: 'C',
      },
      {
        number: 10,
        prompt: 'What is 15% of 200?',
        options: ['25', '30', '35', '40'],
        correctOption: 'B',
      },
    ],
  };

  if (!(await getExamById(sample.id))) {
    await insertExam(sample);
  }
  return sample;
}

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(5).toString('hex')}`;
}
