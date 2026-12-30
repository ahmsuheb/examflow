import { useEffect, useState } from 'react';
import { CheckCircle2, Clock, Flag } from 'lucide-react';
import { api } from '../api';
import type { Exam, Submission, User } from '../types';

interface Props {
  exam: Exam;
  user: User;
  onFinished: (submission: Submission) => void;
  onBack: () => void;
}

const LETTERS = ['A', 'B', 'C', 'D', 'E'];

export function TakeExamView({ exam, user, onFinished, onBack }: Props) {
  const [studentName, setStudentName] = useState(user.name);
  const [studentRoll, setStudentRoll] = useState(user.rollNumber);
  const [started, setStarted] = useState(false);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string | null>>({});
  const [flagged, setFlagged] = useState<Record<number, boolean>>({});
  const [secondsLeft, setSecondsLeft] = useState(exam.durationMinutes * 60);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<Submission | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!started || result) return;
    const timer = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          void handleSubmit();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [started, result]);

  const handleSubmit = async () => {
    if (submitting || result) return;
    setSubmitting(true);
    setError(null);
    try {
      const sub = await api.submitInApp(exam.id, {
        studentName: studentName.trim() || 'Student',
        studentRoll: studentRoll.trim(),
        answers,
      });
      setResult(sub);
      onFinished(sub);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Submission failed');
    } finally {
      setSubmitting(false);
    }
  };

  if (result) {
    return (
      <div className="card" style={{ maxWidth: 640, margin: '0 auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: 'var(--success)' }}>
          <CheckCircle2 size={28} />
          <h2 style={{ margin: 0 }}>Exam Submitted & Graded</h2>
        </div>
        <p className="muted" style={{ marginTop: 6 }}>
          {result.studentName} {result.studentRoll ? `(${result.studentRoll})` : ''} — {exam.title}
        </p>

        <div className="form-row" style={{ margin: '18px 0' }}>
          <div className="card" style={{ textAlign: 'center' }}>
            <div className="muted">Score</div>
            <div style={{ fontSize: '1.8rem', fontWeight: 800 }}>
              {result.score} / {result.maxScore}
            </div>
          </div>
          <div className="card" style={{ textAlign: 'center' }}>
            <div className="muted">Correct</div>
            <div style={{ fontSize: '1.6rem', fontWeight: 700, color: 'var(--success)' }}>
              {result.correctCount}
            </div>
          </div>
          <div className="card" style={{ textAlign: 'center' }}>
            <div className="muted">Wrong / Blank</div>
            <div style={{ fontSize: '1.6rem', fontWeight: 700 }}>
              {result.wrongCount} / {result.blankCount}
            </div>
          </div>
        </div>

        <button className="btn btn-primary" onClick={onBack}>
          Back to Exams
        </button>
      </div>
    );
  }

  if (!started) {
    return (
      <div className="card" style={{ maxWidth: 560, margin: '0 auto' }}>
        <h2 style={{ marginTop: 0 }}>{exam.title}</h2>
        <p className="muted">{exam.description || 'Multiple choice in-app examination.'}</p>
        <div className="badges">
          <span className="badge badge-primary">{exam.questions.length} Questions</span>
          <span className="badge">{exam.durationMinutes} Minutes</span>
          <span className="badge">+{exam.positiveMark} / -{exam.negativeMark} Marking</span>
        </div>

        <div className="field">
          <label>Student Name</label>
          <input
            className="input"
            placeholder="Enter your full name"
            value={studentName}
            onChange={(e) => setStudentName(e.target.value)}
          />
        </div>
        <div className="field">
          <label>Roll / ID Number</label>
          <input
            className="input"
            placeholder="e.g., 2026-104"
            value={studentRoll}
            onChange={(e) => setStudentRoll(e.target.value)}
          />
        </div>

        <div className="actions-row">
          <button className="btn" onClick={onBack}>
            Back
          </button>
          <button className="btn btn-primary" onClick={() => setStarted(true)}>
            Start Exam
          </button>
        </div>
      </div>
    );
  }

  const question = exam.questions[currentIdx];
  const selectedOpt = answers[String(question.number)] ?? null;
  const mins = Math.floor(secondsLeft / 60);
  const secs = String(secondsLeft % 60).padStart(2, '0');

  return (
    <div>
      {error && <div className="alert alert-error">{error}</div>}
      <div className="review-split" style={{ gridTemplateColumns: 'minmax(320px, 1.8fr) minmax(240px, 1fr)' }}>
        <div className="card">
          <div className="header-row" style={{ marginBottom: 14 }}>
            <span className="badge badge-primary">
              Question {question.number} of {exam.questions.length}
            </span>
            <span className="badge" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Clock size={14} /> {mins}:{secs}
            </span>
          </div>

          <h3 style={{ marginTop: 0, marginBottom: 16 }}>{question.prompt}</h3>

          <div>
            {question.options.map((optText, i) => {
              const letter = LETTERS[i];
              const isSelected = selectedOpt === letter;
              return (
                <button
                  key={letter}
                  type="button"
                  className={`option-btn ${isSelected ? 'selected' : ''}`}
                  onClick={() =>
                    setAnswers((prev) => ({
                      ...prev,
                      [String(question.number)]: isSelected ? null : letter,
                    }))
                  }
                >
                  <span className="option-letter">{letter}</span>
                  <span>{optText}</span>
                </button>
              );
            })}
          </div>

          <div className="actions-row" style={{ justifyContent: 'space-between', marginTop: 18 }}>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                className="btn"
                disabled={currentIdx === 0}
                onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
              >
                Previous
              </button>
              <button
                className="btn"
                onClick={() =>
                  setFlagged((prev) => ({
                    ...prev,
                    [question.number]: !prev[question.number],
                  }))
                }
              >
                <Flag size={14} /> {flagged[question.number] ? 'Unflag' : 'Mark Review'}
              </button>
            </div>

            {currentIdx < exam.questions.length - 1 ? (
              <button
                className="btn btn-primary"
                onClick={() => setCurrentIdx((i) => Math.min(exam.questions.length - 1, i + 1))}
              >
                Next Question
              </button>
            ) : (
              <button className="btn btn-success" disabled={submitting} onClick={handleSubmit}>
                {submitting ? 'Submitting...' : 'Submit Exam'}
              </button>
            )}
          </div>
        </div>

        <div className="card">
          <h4 style={{ marginTop: 0 }}>Question Palette</h4>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
            {exam.questions.map((q, idx) => {
              const answered = Boolean(answers[String(q.number)]);
              const isFlagged = Boolean(flagged[q.number]);
              const isCurrent = idx === currentIdx;
              return (
                <button
                  key={q.number}
                  type="button"
                  onClick={() => setCurrentIdx(idx)}
                  className="pill-opt"
                  style={{
                    width: 38,
                    height: 36,
                    borderColor: isCurrent ? 'var(--primary)' : isFlagged ? 'var(--warning)' : undefined,
                    background: answered ? 'var(--primary)' : isFlagged ? 'var(--warning-soft)' : '#fff',
                    color: answered ? '#fff' : '#0f172a',
                  }}
                >
                  {q.number}
                </button>
              );
            })}
          </div>
          <button
            className="btn btn-success"
            style={{ width: '100%' }}
            disabled={submitting}
            onClick={handleSubmit}
          >
            {submitting ? 'Submitting...' : 'Finish & Submit'}
          </button>
        </div>
      </div>
    </div>
  );
}
