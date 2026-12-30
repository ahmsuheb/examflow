import { useEffect, useState } from 'react';
import { ArrowLeft, Download } from 'lucide-react';
import { api } from '../api';
import type { Exam, ExamAnalytics } from '../types';

interface Props {
  exam: Exam;
  onBack: () => void;
}

export function AnalyticsView({ exam, onBack }: Props) {
  const [analytics, setAnalytics] = useState<ExamAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    setError(null);
    api
      .getAnalytics(exam.id)
      .then(setAnalytics)
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load analytics'))
      .finally(() => setLoading(false));
  }, [exam.id]);

  return (
    <div>
      <div className="header-row">
        <div>
          <button className="btn btn-sm" onClick={onBack} style={{ marginBottom: 8 }}>
            <ArrowLeft size={14} /> Back to Exams
          </button>
          <h1 style={{ margin: 0 }}>Analytics — {exam.title}</h1>
          <div className="muted">Score summary, submission breakdown, and per-question accuracy.</div>
        </div>
        <a href={api.exportCsvUrl(exam.id)} className="btn btn-primary" download>
          <Download size={16} /> Export CSV Gradebook
        </a>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {loading && <div className="card">Loading analytics...</div>}

      {analytics && (
        <>
          <div className="form-row" style={{ marginBottom: 18 }}>
            <div className="card">
              <div className="muted">Total Submissions</div>
              <div style={{ fontSize: '1.7rem', fontWeight: 800 }}>{analytics.totalSubmissions}</div>
              <div className="muted">
                {analytics.finalizedCount} finalized • {analytics.pendingReviewCount} pending
              </div>
            </div>
            <div className="card">
              <div className="muted">Average Score</div>
              <div style={{ fontSize: '1.7rem', fontWeight: 800 }}>
                {analytics.averageScore} ({analytics.averagePercent}%)
              </div>
              <div className="muted">Pass Rate (≥40%): {analytics.passRatePercent}%</div>
            </div>
            <div className="card">
              <div className="muted">Score Range</div>
              <div style={{ fontSize: '1.7rem', fontWeight: 800 }}>
                {analytics.lowestScore} – {analytics.highestScore}
              </div>
              <div className="muted">
                In-App: {analytics.modeCounts.IN_APP} • OMR: {analytics.modeCounts.OMR_SCAN} • Custom:{' '}
                {analytics.modeCounts.CUSTOM_PAPER_SCAN}
              </div>
            </div>
          </div>

          <div className="card">
            <h3 style={{ marginTop: 0 }}>Per-Question Accuracy</h3>
            {analytics.totalSubmissions === 0 ? (
              <div className="muted">No submissions recorded for this exam yet.</div>
            ) : (
              analytics.questionStats.map((q) => (
                <div
                  key={q.questionNumber}
                  style={{
                    padding: '12px 0',
                    borderBottom: '1px solid var(--border)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                    <div>
                      <strong>Q{q.questionNumber}.</strong> {q.prompt}{' '}
                      <span className="badge badge-success">Key: {q.correctOption}</span>
                    </div>
                    <strong>{q.accuracyPercent}% correct</strong>
                  </div>

                  <div
                    style={{
                      height: 8,
                      background: '#e2e8f0',
                      borderRadius: 999,
                      margin: '8px 0',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        width: `${q.accuracyPercent}%`,
                        height: '100%',
                        background: q.accuracyPercent >= 60 ? 'var(--success)' : q.accuracyPercent >= 35 ? 'var(--warning)' : 'var(--danger)',
                      }}
                    />
                  </div>

                  <div className="muted" style={{ fontSize: '0.82rem' }}>
                    Correct: {q.correctCount} • Wrong: {q.wrongCount} • Blank: {q.blankCount} • Options:{' '}
                    {Object.entries(q.optionCounts)
                      .map(([opt, cnt]) => `${opt}:${cnt}`)
                      .join('  ')}
                  </div>
                </div>
              ))
            )}
          </div>
        </>
      )}
    </div>
  );
}
