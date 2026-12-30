import { useState } from 'react';
import { FileUp, Plus, Trash2, X } from 'lucide-react';
import { api } from '../api';
import type { Exam, ExamQuestion, PaperScanMode } from '../types';

interface Props {
  onClose: () => void;
  onCreated: (exam: Exam) => void;
}

const LETTERS = ['A', 'B', 'C', 'D', 'E'];

function makeBlankQuestion(num: number, optionsCount: number): ExamQuestion {
  return {
    number: num,
    prompt: `Question ${num}`,
    options: Array.from({ length: optionsCount }, (_, i) => `Option ${LETTERS[i]}`),
    correctOption: 'A',
  };
}

export function CreateExamModal({ onClose, onCreated }: Props) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(30);
  const [positiveMark, setPositiveMark] = useState(1);
  const [negativeMark, setNegativeMark] = useState(0);
  const [optionsCount, setOptionsCount] = useState(4);
  const [paperScanMode, setPaperScanMode] = useState<PaperScanMode>('BOTH');
  const [allowInApp, setAllowInApp] = useState(true);
  const [paperFile, setPaperFile] = useState<File | null>(null);
  const [importedPaperPath, setImportedPaperPath] = useState<string | null>(null);
  const [parsingPdf, setParsingPdf] = useState(false);
  const [pdfNotice, setPdfNotice] = useState<string | null>(null);
  const [pdfWarnings, setPdfWarnings] = useState<string[]>([]);
  const [quickCount, setQuickCount] = useState(10);
  const [questions, setQuestions] = useState<ExamQuestion[]>([
    makeBlankQuestion(1, 4),
    makeBlankQuestion(2, 4),
    makeBlankQuestion(3, 4),
  ]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleOptionsCountChange = (nextCount: number) => {
    setOptionsCount(nextCount);
    setQuestions((prev) =>
      prev.map((q) => ({
        ...q,
        options: Array.from({ length: nextCount }, (_, i) => q.options[i] ?? `Option ${LETTERS[i]}`),
        correctOption: LETTERS.slice(0, nextCount).includes(q.correctOption ?? 'A')
          ? q.correctOption
          : 'A',
      })),
    );
  };

  const generateAnswerKeyRows = () => {
    const count = Math.max(1, Math.min(100, quickCount));
    setQuestions(Array.from({ length: count }, (_, idx) => makeBlankQuestion(idx + 1, optionsCount)));
  };

  const handleImportPdf = async (file: File | null) => {
    if (!file) return;
    setError(null);
    setPdfNotice(null);
    setPdfWarnings([]);
    setParsingPdf(true);
    try {
      const res = await api.parseExamPdf(file);
      if (!title.trim() && res.titleSuggestion) {
        setTitle(res.titleSuggestion);
      }
      setOptionsCount(res.optionsCount);
      if (res.questions.length > 0) {
        setQuestions(res.questions);
      }
      setImportedPaperPath(res.questionPaperPath);
      setPaperFile(null);
      setPdfWarnings(res.warnings);
      setPdfNotice(
        `Imported ${res.questions.length} question(s) from ${res.totalPages} page(s) using ${
          res.parserUsed === 'gemini_pdf' ? 'Gemini AI PDF' : 'Local PDF text parser'
        }. Review below before creating.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse PDF');
    } finally {
      setParsingPdf(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const created = await api.createExam({
        title,
        description,
        durationMinutes,
        positiveMark,
        negativeMark,
        optionsCount,
        paperScanMode,
        allowInApp,
        questionPaperPath: importedPaperPath,
        questions,
      });
      if (paperFile) {
        await api.uploadQuestionPaper(created.id, paperFile);
      }
      const refreshed = await api.getExam(created.id);
      onCreated(refreshed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create exam');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="modal">
        <div className="header-row" style={{ marginBottom: 14 }}>
          <div>
            <h2 style={{ margin: 0 }}>Create Exam & Paper Setup</h2>
            <div className="muted">Configure in-app taking, OMR sheet / custom paper scanning, and answer key.</div>
          </div>
          <button className="btn btn-sm" onClick={onClose} type="button">
            <X size={16} />
          </button>
        </div>

        {error && <div className="alert alert-error">{error}</div>}
        {pdfNotice && <div className="alert alert-info">{pdfNotice}</div>}
        {pdfWarnings.map((w, i) => (
          <div
            key={i}
            className="alert"
            style={{ background: 'var(--warning-soft)', border: '1px solid #fcd34d' }}
          >
            {w}
          </div>
        ))}

        <div className="card" style={{ background: '#eef2ff', borderColor: '#c7d2fe', marginBottom: 14 }}>
          <div className="header-row" style={{ marginBottom: 0 }}>
            <div>
              <strong>Import Questions & Answer Key from PDF</strong>
              <div className="muted">
                Upload an MCQ PDF (with inline answers or an Answer Key section) to auto-populate this exam.
              </div>
            </div>
            <label className="btn btn-primary btn-sm" style={{ cursor: 'pointer' }}>
              <FileUp size={15} /> {parsingPdf ? 'Parsing PDF...' : 'Upload PDF'}
              <input
                type="file"
                accept=".pdf,application/pdf"
                style={{ display: 'none' }}
                disabled={parsingPdf}
                onChange={(e) => {
                  const chosen = e.target.files?.[0] ?? null;
                  e.target.value = '';
                  void handleImportPdf(chosen);
                }}
              />
            </label>
          </div>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="field">
            <label>Exam Title</label>
            <input
              className="input"
              required
              placeholder="e.g., Physics Midterm — Unit 1"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div className="field">
            <label>Description (optional)</label>
            <input
              className="input"
              placeholder="Instructions or syllabus scope"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="form-row">
            <div className="field">
              <label>Paper Evaluation Mode</label>
              <select
                className="select"
                value={paperScanMode}
                onChange={(e) => setPaperScanMode(e.target.value as PaperScanMode)}
              >
                <option value="BOTH">Both (Standard OMR + Custom Paper)</option>
                <option value="STANDARD_OMR">Standard OMR Bubble Sheet Only</option>
                <option value="CUSTOM_PAPER">Custom Printed Paper Only</option>
              </select>
            </div>

            <div className="field">
              <label>Options per Question</label>
              <select
                className="select"
                value={optionsCount}
                onChange={(e) => handleOptionsCountChange(Number(e.target.value))}
              >
                <option value={4}>4 Options (A–D)</option>
                <option value={5}>5 Options (A–E)</option>
              </select>
            </div>

            <div className="field">
              <label>Duration (mins)</label>
              <input
                type="number"
                className="input"
                min={1}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
              />
            </div>
          </div>

          <div className="form-row">
            <div className="field">
              <label>Marks per Correct</label>
              <input
                type="number"
                step="0.25"
                className="input"
                value={positiveMark}
                onChange={(e) => setPositiveMark(Number(e.target.value))}
              />
            </div>
            <div className="field">
              <label>Negative Mark per Wrong</label>
              <input
                type="number"
                step="0.25"
                min={0}
                className="input"
                value={negativeMark}
                onChange={(e) => setNegativeMark(Number(e.target.value))}
              />
            </div>
            <div className="field">
              <label>In-App Mode</label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8, fontWeight: 500 }}>
                <input
                  type="checkbox"
                  checked={allowInApp}
                  onChange={(e) => setAllowInApp(e.target.checked)}
                />
                Allow taking in app
              </label>
            </div>
          </div>

          <div className="field">
            <label>Upload Question Paper PDF / Image (optional, for printed paper reference)</label>
            <input
              type="file"
              accept=".pdf,image/*"
              className="input"
              onChange={(e) => setPaperFile(e.target.files?.[0] ?? null)}
            />
          </div>

          <div className="card" style={{ background: '#f8fafc', marginBottom: 14 }}>
            <div className="header-row" style={{ marginBottom: 10 }}>
              <div>
                <strong>Questions & Answer Key ({questions.length})</strong>
                <div className="muted">Enter full MCQs for In-App mode, or quick-generate answer keys for Paper Scan mode.</div>
              </div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input
                  type="number"
                  min={1}
                  max={100}
                  className="input"
                  style={{ width: 72, padding: '5px 8px' }}
                  value={quickCount}
                  onChange={(e) => setQuickCount(Number(e.target.value))}
                />
                <button type="button" className="btn btn-sm" onClick={generateAnswerKeyRows}>
                  Generate Key Rows
                </button>
              </div>
            </div>

            {questions.map((q, idx) => (
              <div key={q.number} className="card" style={{ padding: 12, marginBottom: 10 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
                  <strong>Q{q.number}</strong>
                  <input
                    className="input"
                    value={q.prompt}
                    onChange={(e) => {
                      const next = [...questions];
                      next[idx] = { ...q, prompt: e.target.value };
                      setQuestions(next);
                    }}
                  />
                  <select
                    className="select"
                    style={{ width: 110 }}
                    value={q.correctOption}
                    onChange={(e) => {
                      const next = [...questions];
                      next[idx] = { ...q, correctOption: e.target.value };
                      setQuestions(next);
                    }}
                  >
                    {LETTERS.slice(0, optionsCount).map((l) => (
                      <option key={l} value={l}>
                        Key: {l}
                      </option>
                    ))}
                  </select>
                  {questions.length > 1 && (
                    <button
                      type="button"
                      className="btn btn-sm btn-danger"
                      onClick={() =>
                        setQuestions(
                          questions
                            .filter((_, i) => i !== idx)
                            .map((item, i) => ({ ...item, number: i + 1 })),
                        )
                      }
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>

                <div className="form-row">
                  {q.options.map((opt, optIdx) => (
                    <input
                      key={optIdx}
                      className="input"
                      style={{ padding: '6px 9px', fontSize: '0.84rem' }}
                      value={opt}
                      placeholder={`Option ${LETTERS[optIdx]}`}
                      onChange={(e) => {
                        const next = [...questions];
                        const nextOpts = [...q.options];
                        nextOpts[optIdx] = e.target.value;
                        next[idx] = { ...q, options: nextOpts };
                        setQuestions(next);
                      }}
                    />
                  ))}
                </div>
              </div>
            ))}

            <button
              type="button"
              className="btn btn-sm"
              onClick={() =>
                setQuestions((prev) => [...prev, makeBlankQuestion(prev.length + 1, optionsCount)])
              }
            >
              <Plus size={14} /> Add Question
            </button>
          </div>

          <div className="actions-row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving...' : 'Create Exam'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
