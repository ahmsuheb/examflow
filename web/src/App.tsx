import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Camera,
  CheckSquare,
  Download,
  FilePlus2,
  FileText,
  LogOut,
  PieChart,
  Printer,
  Trash2,
} from 'lucide-react';
import { api, getStoredToken, setStoredToken } from './api';
import { AuthView } from './components/AuthView';
import { CreateExamModal } from './components/CreateExamModal';
import { OmrGeneratorModal } from './components/OmrGeneratorModal';
import { TakeExamView } from './components/TakeExamView';
import { ScanPaperView } from './components/ScanPaperView';
import { AnalyticsView } from './components/AnalyticsView';
import type { Exam, Submission, User } from './types';

type ActiveScreen =
  | { view: 'exams' }
  | { view: 'take'; exam: Exam }
  | { view: 'scan'; exam: Exam }
  | { view: 'analytics'; exam: Exam }
  | { view: 'results' };

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  const [screen, setScreen] = useState<ActiveScreen>({ view: 'exams' });
  const [exams, setExams] = useState<Exam[]>([]);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [visionProvider, setVisionProvider] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [omrExam, setOmrExam] = useState<Exam | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [healthRes, examList, subList] = await Promise.all([
        api.health(),
        api.listExams(),
        api.listSubmissions(),
      ]);
      setVisionProvider(healthRes.visionProvider);
      setExams(examList);
      setSubmissions(subList);
    } catch (err) {
      setError(
        err instanceof Error
          ? `${err.message} — ensure the backend server is running on port 4000.`
          : 'Failed to connect to backend',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setAuthChecked(true);
      return;
    }
    api
      .me()
      .then((u) => {
        setUser(u);
      })
      .catch(() => {
        setStoredToken(null);
      })
      .finally(() => setAuthChecked(true));
  }, []);

  useEffect(() => {
    if (user) {
      void loadData();
    }
  }, [user, loadData]);

  const handleLogout = () => {
    setStoredToken(null);
    setUser(null);
    setExams([]);
    setSubmissions([]);
    setScreen({ view: 'exams' });
  };

  const startInAppExam = async (examId: string) => {
    const cleanExam = await api.getExam(examId, 'take');
    setScreen({ view: 'take', exam: cleanExam });
  };

  const handleDeleteExam = async (examId: string) => {
    await api.deleteExam(examId);
    setExams((prev) => prev.filter((e) => e.id !== examId));
    setSubmissions((prev) => prev.filter((s) => s.examId !== examId));
  };

  if (!authChecked) {
    return (
      <div className="container">
        <div className="card">Checking session...</div>
      </div>
    );
  }

  if (!user) {
    return <AuthView onAuthenticated={(u) => setUser(u)} />;
  }

  const isTeacher = user.role === 'teacher';

  return (
    <div>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand" onClick={() => setScreen({ view: 'exams' })} style={{ cursor: 'pointer' }}>
            <div className="brand-badge">
              <CheckSquare size={20} />
            </div>
            <span>ExamFlow</span>
            <span className={`badge ${isTeacher ? 'badge-primary' : 'badge-success'}`}>
              {isTeacher ? 'Teacher' : 'Student'}
            </span>
          </div>

          <nav className="nav-tabs" style={{ alignItems: 'center' }}>
            <button
              className={`nav-tab ${screen.view === 'exams' ? 'active' : ''}`}
              onClick={() => setScreen({ view: 'exams' })}
            >
              <FileText size={16} /> Exams ({exams.length})
            </button>
            <button
              className={`nav-tab ${screen.view === 'results' ? 'active' : ''}`}
              onClick={() => setScreen({ view: 'results' })}
            >
              <BarChart3 size={16} /> {isTeacher ? 'All Results' : 'My Results'} ({submissions.length})
            </button>
            <span className="muted" style={{ marginLeft: 8 }}>
              {user.name}
            </span>
            <button className="btn btn-sm" onClick={handleLogout} title="Sign Out">
              <LogOut size={14} /> Sign Out
            </button>
          </nav>
        </div>
      </header>

      <main className="container">
        {error && <div className="alert alert-error">{error}</div>}

        {screen.view === 'exams' && (
          <div>
            <div className="header-row">
              <div>
                <h1>{isTeacher ? 'Exams & Paper Evaluation' : 'Available Exams'}</h1>
                <div className="muted">
                  {isTeacher
                    ? 'Create exams (or import from PDF), print OMR sheets, batch-scan papers, and export analytics.'
                    : 'Select an exam below to take it directly in the app.'}
                </div>
              </div>
              {isTeacher && (
                <button className="btn btn-primary" onClick={() => setShowCreateModal(true)}>
                  <FilePlus2 size={16} /> New Exam
                </button>
              )}
            </div>

            {!loading && (
              <div className="bento-kpis">
                <div className="bento-kpi">
                  <span className="muted">Available Exams</span>
                  <span className="bento-kpi-val">{exams.length}</span>
                  <span className="bento-kpi-sub">
                    {exams.filter((e) => e.allowInApp).length} In-App ready
                  </span>
                </div>
                <div className="bento-kpi">
                  <span className="muted">{isTeacher ? 'Total Submissions' : 'My Submissions'}</span>
                  <span className="bento-kpi-val">{submissions.length}</span>
                  <span className="bento-kpi-sub">
                    {submissions.filter((s) => s.mode === 'IN_APP').length} In-App •{' '}
                    {submissions.filter((s) => s.mode !== 'IN_APP').length} Paper Scans
                  </span>
                </div>
                <div className="bento-kpi">
                  <span className="muted">Average Score</span>
                  <span className="bento-kpi-val">
                    {submissions.length > 0
                      ? `${Math.round(
                          (submissions.reduce(
                            (acc, s) => acc + (s.maxScore > 0 ? (s.score / s.maxScore) * 100 : 0),
                            0,
                          ) /
                            submissions.length) *
                            10,
                        ) / 10}%`
                      : '—'}
                  </span>
                  <span className="bento-kpi-sub">Across all graded attempts</span>
                </div>
                {isTeacher && (
                  <div className="bento-kpi">
                    <span className="muted">Pending Review</span>
                    <span className="bento-kpi-val">
                      {submissions.filter((s) => s.status === 'pending_review').length}
                    </span>
                    <span className="bento-kpi-sub">Scanned sheets awaiting confirmation</span>
                  </div>
                )}
              </div>
            )}

            {loading ? (
              <div className="card">Loading exams...</div>
            ) : exams.length === 0 ? (
              <div className="card">No exams available yet.</div>
            ) : (
              <div className="grid">
                {exams.map((exam) => (
                  <div key={exam.id} className="card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                      <h3 className="card-title">{exam.title}</h3>
                      {isTeacher && (
                        <button
                          className="btn btn-sm btn-danger"
                          title="Delete exam"
                          onClick={() => void handleDeleteExam(exam.id)}
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                    <div className="muted">{exam.description || 'No description'}</div>

                    <div className="badges">
                      <span className="badge badge-primary">{exam.questions.length} MCQs</span>
                      <span className="badge">{exam.durationMinutes} min</span>
                      {isTeacher && (
                        <span className="badge">
                          Paper: {exam.paperScanMode === 'BOTH' ? 'OMR + Custom' : exam.paperScanMode}
                        </span>
                      )}
                      {exam.allowInApp && <span className="badge badge-success">In-App Ready</span>}
                    </div>

                    {exam.questionPaperPath && isTeacher && (
                      <div style={{ marginBottom: 10 }}>
                        <a
                          href={exam.questionPaperPath}
                          target="_blank"
                          rel="noreferrer"
                          className="muted"
                          style={{ textDecoration: 'underline' }}
                        >
                          View Uploaded Question Paper
                        </a>
                      </div>
                    )}

                    <div className="actions-row">
                      {exam.allowInApp && (
                        <button
                          className="btn btn-primary btn-sm"
                          onClick={() => void startInAppExam(exam.id)}
                        >
                          <CheckSquare size={14} /> Take In-App
                        </button>
                      )}
                      {isTeacher && (
                        <>
                          <button
                            className="btn btn-sm"
                            onClick={() => setScreen({ view: 'scan', exam })}
                          >
                            <Camera size={14} /> Scan Paper
                          </button>
                          <button className="btn btn-sm" onClick={() => setOmrExam(exam)}>
                            <Printer size={14} /> OMR PDF
                          </button>
                          <button
                            className="btn btn-sm"
                            onClick={() => setScreen({ view: 'analytics', exam })}
                          >
                            <PieChart size={14} /> Analytics
                          </button>
                          <a href={api.exportCsvUrl(exam.id)} className="btn btn-sm" download>
                            <Download size={14} /> CSV
                          </a>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {screen.view === 'take' && (
          <TakeExamView
            exam={screen.exam}
            user={user}
            onFinished={(sub) => setSubmissions((prev) => [sub, ...prev])}
            onBack={() => setScreen({ view: 'exams' })}
          />
        )}

        {screen.view === 'scan' && isTeacher && (
          <ScanPaperView
            exam={screen.exam}
            visionProvider={visionProvider}
            onFinalized={(sub) =>
              setSubmissions((prev) => [sub, ...prev.filter((x) => x.id !== sub.id)])
            }
            onBack={() => setScreen({ view: 'exams' })}
          />
        )}

        {screen.view === 'analytics' && isTeacher && (
          <AnalyticsView exam={screen.exam} onBack={() => setScreen({ view: 'exams' })} />
        )}

        {screen.view === 'results' && (
          <div>
            <div className="header-row">
              <div>
                <h1>{isTeacher ? 'All Submissions & Scores' : 'My Exam Results'}</h1>
                <div className="muted">
                  {isTeacher
                    ? 'Unified ledger across In-App attempts and Paper Scans.'
                    : 'Your graded exam attempts.'}
                </div>
              </div>
            </div>

            {submissions.length === 0 ? (
              <div className="card">No submissions yet.</div>
            ) : (
              <div className="grid">
                {submissions.map((sub) => {
                  const exam = exams.find((e) => e.id === sub.examId);
                  return (
                    <div key={sub.id} className="card">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <strong>{sub.studentName}</strong>
                        <span
                          className={`badge ${
                            sub.status === 'finalized' ? 'badge-success' : 'badge-warning'
                          }`}
                        >
                          {sub.status}
                        </span>
                      </div>
                      <div className="muted">
                        {exam?.title ?? sub.examId} • Roll: {sub.studentRoll || 'N/A'}
                      </div>
                      <div className="badges">
                        <span className="badge badge-primary">{sub.mode}</span>
                        <span className="badge">
                          Score: {sub.score} / {sub.maxScore}
                        </span>
                        <span className="badge">
                          ✓ {sub.correctCount} | ✗ {sub.wrongCount} | — {sub.blankCount}
                        </span>
                      </div>
                      {sub.annotatedImagePath && isTeacher && (
                        <a
                          href={sub.annotatedImagePath}
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-sm"
                        >
                          View Scan Image
                        </a>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </main>

      {showCreateModal && isTeacher && (
        <CreateExamModal
          onClose={() => setShowCreateModal(false)}
          onCreated={(created) => {
            setExams((prev) => [created, ...prev]);
            setShowCreateModal(false);
          }}
        />
      )}

      {omrExam && isTeacher && <OmrGeneratorModal exam={omrExam} onClose={() => setOmrExam(null)} />}
    </div>
  );
}
