import { useRef, useState } from 'react';
import { AlertTriangle, Camera, CheckCircle2, Download, Layers, Upload } from 'lucide-react';
import { api } from '../api';
import type { BatchScanResultItem, Exam, Submission } from '../types';

interface Props {
  exam: Exam;
  visionProvider: string | null;
  onFinalized: (submission: Submission) => void;
  onBack: () => void;
}

const LETTERS = ['A', 'B', 'C', 'D', 'E'];

export function ScanPaperView({ exam, visionProvider, onFinalized, onBack }: Props) {
  const defaultMode: 'STANDARD_OMR' | 'CUSTOM_PAPER' =
    exam.paperScanMode === 'CUSTOM_PAPER' ? 'CUSTOM_PAPER' : 'STANDARD_OMR';

  const [scanMode, setScanMode] = useState<'STANDARD_OMR' | 'CUSTOM_PAPER'>(defaultMode);
  const [batchMode, setBatchMode] = useState(false);
  const [studentName, setStudentName] = useState('');
  const [studentRoll, setStudentRoll] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [scanning, setScanning] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [draftSubmission, setDraftSubmission] = useState<Submission | null>(null);
  const [draftName, setDraftName] = useState('');
  const [draftRoll, setDraftRoll] = useState('');
  const [editableAnswers, setEditableAnswers] = useState<Record<string, string | null>>({});
  const [scanMeta, setScanMeta] = useState<{
    needsReview?: boolean;
    qrPayload?: string | null;
    detectedRoll?: string | null;
    providerUsed?: string;
  }>({});
  const [finalizedSub, setFinalizedSub] = useState<Submission | null>(null);
  const [batchResults, setBatchResults] = useState<BatchScanResultItem[] | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const startCamera = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1600 }, height: { ideal: 1200 } },
      });
      streamRef.current = stream;
      setCameraActive(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      }, 50);
    } catch {
      setError('Camera access unavailable or denied. Use "Choose Photo / Upload" instead.');
    }
  };

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCameraActive(false);
  };

  const capturePhoto = () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 960;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const captured = new File([blob], `camera_${Date.now()}.jpg`, { type: 'image/jpeg' });
        setFiles((prev) => [...prev, captured]);
        if (!batchMode) stopCamera();
      },
      'image/jpeg',
      0.92,
    );
  };

  const openDraftForReview = (sub: Submission, meta?: typeof scanMeta) => {
    setDraftSubmission(sub);
    setDraftName(sub.studentName);
    setDraftRoll(sub.studentRoll);
    setEditableAnswers(sub.answers);
    if (meta) setScanMeta(meta);
  };

  const handleScan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (files.length === 0) {
      setError('Please select or capture at least one sheet image.');
      return;
    }
    setError(null);
    setScanning(true);
    try {
      if (batchMode && scanMode === 'STANDARD_OMR') {
        const res = await api.scanBatch(exam.id, files);
        setBatchResults(res.results);
      } else {
        const res = await api.scanPaper(exam.id, {
          studentName: studentName.trim(),
          studentRoll: studentRoll.trim(),
          scanMode,
          files,
        });
        openDraftForReview(res.submission, {
          needsReview: res.needsReview,
          qrPayload: res.qrPayload,
          detectedRoll: res.detectedRoll,
          providerUsed: res.providerUsed,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Scan evaluation failed');
    } finally {
      setScanning(false);
    }
  };

  const handleConfirm = async () => {
    if (!draftSubmission) return;
    setConfirming(true);
    setError(null);
    try {
      const finalized = await api.confirmSubmission(draftSubmission.id, {
        studentName: draftName,
        studentRoll: draftRoll,
        answers: editableAnswers,
      });
      onFinalized(finalized);
      if (batchResults) {
        setBatchResults((prev) =>
          prev
            ? prev.map((item) =>
                item.submission?.id === finalized.id
                  ? { ...item, submission: finalized, needsReview: false }
                  : item,
              )
            : null,
        );
        setDraftSubmission(null);
      } else {
        setFinalizedSub(finalized);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to finalize grade');
    } finally {
      setConfirming(false);
    }
  };

  const confirmAllCleanBatch = async () => {
    if (!batchResults) return;
    setConfirming(true);
    setError(null);
    try {
      const updated: BatchScanResultItem[] = [];
      for (const item of batchResults) {
        if (item.ok && item.submission && item.submission.status !== 'finalized' && !item.needsReview) {
          const fin = await api.confirmSubmission(item.submission.id, {
            answers: item.submission.answers,
          });
          onFinalized(fin);
          updated.push({ ...item, submission: fin });
        } else {
          updated.push(item);
        }
      }
      setBatchResults(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Batch confirmation failed');
    } finally {
      setConfirming(false);
    }
  };

  if (finalizedSub) {
    return (
      <div className="card" style={{ maxWidth: 640, margin: '0 auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: 'var(--success)' }}>
          <CheckCircle2 size={28} />
          <h2 style={{ margin: 0 }}>Paper Evaluation Finalized</h2>
        </div>
        <p className="muted">
          {finalizedSub.studentName} {finalizedSub.studentRoll ? `(Roll: ${finalizedSub.studentRoll})` : ''}
        </p>

        <div className="form-row" style={{ margin: '18px 0' }}>
          <div className="card" style={{ textAlign: 'center' }}>
            <div className="muted">Final Score</div>
            <div style={{ fontSize: '1.8rem', fontWeight: 800 }}>
              {finalizedSub.score} / {finalizedSub.maxScore}
            </div>
          </div>
          <div className="card" style={{ textAlign: 'center' }}>
            <div className="muted">Correct</div>
            <div style={{ fontSize: '1.6rem', fontWeight: 700, color: 'var(--success)' }}>
              {finalizedSub.correctCount}
            </div>
          </div>
          <div className="card" style={{ textAlign: 'center' }}>
            <div className="muted">Wrong / Blank</div>
            <div style={{ fontSize: '1.6rem', fontWeight: 700 }}>
              {finalizedSub.wrongCount} / {finalizedSub.blankCount}
            </div>
          </div>
        </div>

        <div className="actions-row">
          <button
            className="btn btn-primary"
            onClick={() => {
              setDraftSubmission(null);
              setFinalizedSub(null);
              setFiles([]);
              setStudentName('');
              setStudentRoll('');
            }}
          >
            Scan Another Sheet
          </button>
          <button className="btn" onClick={onBack}>
            Back to Exams
          </button>
        </div>
      </div>
    );
  }

  if (draftSubmission) {
    const validOpts = LETTERS.slice(0, exam.optionsCount);
    const previewImg = draftSubmission.annotatedImagePath || draftSubmission.scanImagePaths[0];

    return (
      <div>
        <div className="header-row">
          <div>
            <h2 style={{ margin: 0 }}>Verify Detected Answers — {exam.title}</h2>
            <div className="muted">
              Review student identity (auto-read from Roll Number bubbles if shaded) and flagged marks.
            </div>
          </div>
          <button className="btn" onClick={() => setDraftSubmission(null)}>
            {batchResults ? 'Back to Batch List' : 'Re-upload Scan'}
          </button>
        </div>

        {error && <div className="alert alert-error">{error}</div>}

        {scanMeta.needsReview && (
          <div className="alert" style={{ background: 'var(--warning-soft)', border: '1px solid #fcd34d' }}>
            <AlertTriangle size={16} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />
            Some questions were flagged as ambiguous, low-confidence, or need manual entry. Please verify below.
          </div>
        )}

        <div className="review-split">
          <div className="card">
            <h4 style={{ marginTop: 0 }}>
              {draftSubmission.mode === 'OMR_SCAN' ? 'Annotated OMR Detection' : 'Uploaded Paper Page(s)'}
            </h4>
            {previewImg && <img src={previewImg} alt="Scanned sheet" className="scan-preview-img" />}
            {draftSubmission.scanImagePaths.slice(1).map((p, i) => (
              <img key={i} src={p} alt={`Page ${i + 2}`} className="scan-preview-img" style={{ marginTop: 10 }} />
            ))}
          </div>

          <div className="card">
            <div className="form-row" style={{ marginBottom: 10 }}>
              <div className="field" style={{ marginBottom: 6 }}>
                <label>Student Name</label>
                <input
                  className="input"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                />
              </div>
              <div className="field" style={{ marginBottom: 6 }}>
                <label>
                  Roll No. {scanMeta.detectedRoll ? `(Detected: ${scanMeta.detectedRoll})` : ''}
                </label>
                <input
                  className="input"
                  value={draftRoll}
                  onChange={(e) => setDraftRoll(e.target.value)}
                />
              </div>
            </div>

            <div className="header-row" style={{ marginBottom: 12 }}>
              <div>
                <strong>Detected Responses ({exam.questions.length})</strong>
                <div className="muted">Tentative Score: {draftSubmission.score} / {draftSubmission.maxScore}</div>
              </div>
              <button className="btn btn-success" disabled={confirming} onClick={handleConfirm}>
                {confirming ? 'Saving...' : 'Confirm & Finalize Grade'}
              </button>
            </div>

            {(draftSubmission.detections ?? []).map((det) => {
              const current = editableAnswers[String(det.questionNumber)] ?? null;
              const isFlagged = det.status === 'ambiguous' || det.status === 'low_confidence';
              return (
                <div key={det.questionNumber} className={`detection-row ${isFlagged ? 'flagged' : ''}`}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <strong>Q{det.questionNumber}</strong>
                      <span
                        className={`badge ${
                          det.status === 'selected'
                            ? 'badge-success'
                            : det.status === 'ambiguous'
                              ? 'badge-danger'
                              : det.status === 'low_confidence'
                                ? 'badge-warning'
                                : ''
                        }`}
                      >
                        {det.status} ({Math.round(det.confidence * 100)}%)
                      </span>
                    </div>
                    {det.note && <div className="muted" style={{ fontSize: '0.78rem' }}>{det.note}</div>}
                  </div>

                  <div className="pill-group">
                    {validOpts.map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        className={`pill-opt ${current === opt ? 'active' : ''}`}
                        onClick={() =>
                          setEditableAnswers((prev) => ({
                            ...prev,
                            [String(det.questionNumber)]: opt,
                          }))
                        }
                      >
                        {opt}
                      </button>
                    ))}
                    <button
                      type="button"
                      className={`pill-opt ${current === null ? 'active' : ''}`}
                      onClick={() =>
                        setEditableAnswers((prev) => ({
                          ...prev,
                          [String(det.questionNumber)]: null,
                        }))
                      }
                    >
                      —
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  if (batchResults) {
    return (
      <div className="card">
        <div className="header-row">
          <div>
            <h2 style={{ margin: 0 }}>Batch OMR Results ({batchResults.length} sheets)</h2>
            <div className="muted">
              Review flagged sheets individually or confirm all clean sheets in one click.
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              className="btn btn-success btn-sm"
              disabled={confirming}
              onClick={() => void confirmAllCleanBatch()}
            >
              {confirming ? 'Confirming...' : 'Confirm All Clean'}
            </button>
            <button
              className="btn btn-sm"
              onClick={() => {
                setBatchResults(null);
                setFiles([]);
              }}
            >
              New Batch
            </button>
          </div>
        </div>

        {error && <div className="alert alert-error">{error}</div>}

        {batchResults.map((item, idx) => (
          <div
            key={idx}
            className={`detection-row ${item.needsReview || !item.ok ? 'flagged' : ''}`}
          >
            <div>
              <strong>{item.filename}</strong>
              {item.ok && item.submission ? (
                <div className="muted">
                  Roll: <strong>{item.submission.studentRoll || 'Not shaded'}</strong> • Score:{' '}
                  <strong>
                    {item.submission.score} / {item.submission.maxScore}
                  </strong>{' '}
                  • Status: {item.submission.status}
                  {item.needsReview ? ' (Needs Review)' : ''}
                </div>
              ) : (
                <div style={{ color: 'var(--danger)', fontSize: '0.85rem' }}>{item.error}</div>
              )}
            </div>

            {item.ok && item.submission && (
              <button
                className="btn btn-sm btn-primary"
                onClick={() =>
                  openDraftForReview(item.submission!, {
                    needsReview: item.needsReview,
                    detectedRoll: item.detectedRoll,
                  })
                }
              >
                {item.submission.status === 'finalized' ? 'Edit' : 'Review & Confirm'}
              </button>
            )}
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="card" style={{ maxWidth: 680, margin: '0 auto' }}>
      <div className="header-row" style={{ marginBottom: 14 }}>
        <div>
          <h2 style={{ margin: 0 }}>Scan Paper Answer Sheet</h2>
          <div className="muted">{exam.title}</div>
        </div>
        <a href={api.omrSheetUrl(exam.id)} className="btn btn-sm" download>
          <Download size={14} /> Download OMR PDF
        </a>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <form onSubmit={handleScan}>
        <div className="field">
          <label>Paper Evaluation Mode</label>
          <select
            className="select"
            value={scanMode}
            disabled={exam.paperScanMode !== 'BOTH'}
            onChange={(e) => {
              const next = e.target.value as 'STANDARD_OMR' | 'CUSTOM_PAPER';
              setScanMode(next);
              if (next === 'CUSTOM_PAPER') setBatchMode(false);
            }}
          >
            {(exam.paperScanMode === 'BOTH' || exam.paperScanMode === 'STANDARD_OMR') && (
              <option value="STANDARD_OMR">Standard OMR Bubble Sheet (Auto Corner + Roll + Bubbles)</option>
            )}
            {(exam.paperScanMode === 'BOTH' || exam.paperScanMode === 'CUSTOM_PAPER') && (
              <option value="CUSTOM_PAPER">
                Custom Printed Paper (Ticked/Circled — {visionProvider ? `Vision AI: ${visionProvider}` : 'Manual / Optional Vision AI'})
              </option>
            )}
          </select>
        </div>

        {scanMode === 'STANDARD_OMR' && (
          <div className="field">
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={batchMode}
                onChange={(e) => {
                  setBatchMode(e.target.checked);
                  setFiles([]);
                }}
              />
              <Layers size={15} /> Batch Scan Multiple OMR Sheets (auto-reads Roll Number bubbles)
            </label>
          </div>
        )}

        {!batchMode && (
          <div className="form-row">
            <div className="field">
              <label>Student Name (optional if Roll shaded)</label>
              <input
                className="input"
                placeholder="e.g., Riya Sharma"
                value={studentName}
                onChange={(e) => setStudentName(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Roll / ID Number (optional if shaded)</label>
              <input
                className="input"
                placeholder="Auto-read from OMR bubbles"
                value={studentRoll}
                onChange={(e) => setStudentRoll(e.target.value)}
              />
            </div>
          </div>
        )}

        <div className="field">
          <label>Capture or Upload Sheet Image(s)</label>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
            <label className="btn" style={{ cursor: 'pointer' }}>
              <Upload size={16} /> {batchMode ? 'Select Multiple OMR Sheets' : 'Choose Photo / Upload'}
              <input
                type="file"
                accept="image/*"
                capture={batchMode ? undefined : 'environment'}
                multiple={batchMode || scanMode === 'CUSTOM_PAPER'}
                style={{ display: 'none' }}
                onChange={(e) => {
                  const chosen = Array.from(e.target.files ?? []);
                  setFiles(chosen);
                }}
              />
            </label>

            {!cameraActive ? (
              <button type="button" className="btn" onClick={startCamera}>
                <Camera size={16} /> Use Live Camera (with Alignment Guide)
              </button>
            ) : (
              <button type="button" className="btn btn-danger" onClick={stopCamera}>
                Close Camera
              </button>
            )}
          </div>

          {cameraActive && (
            <div className="card" style={{ padding: 10, marginBottom: 10 }}>
              <div style={{ position: 'relative', overflow: 'hidden', borderRadius: 8 }}>
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  style={{ width: '100%', display: 'block', background: '#000' }}
                />
                {/* Corner alignment guide overlay */}
                <div
                  style={{
                    position: 'absolute',
                    inset: '6%',
                    border: '2px dashed rgba(255,255,255,0.65)',
                    borderRadius: 6,
                    pointerEvents: 'none',
                  }}
                >
                  <div style={{ position: 'absolute', top: -2, left: -2, width: 22, height: 22, borderTop: '4px solid #22c55e', borderLeft: '4px solid #22c55e' }} />
                  <div style={{ position: 'absolute', top: -2, right: -2, width: 22, height: 22, borderTop: '4px solid #22c55e', borderRight: '4px solid #22c55e' }} />
                  <div style={{ position: 'absolute', bottom: -2, left: -2, width: 22, height: 22, borderBottom: '4px solid #22c55e', borderLeft: '4px solid #22c55e' }} />
                  <div style={{ position: 'absolute', bottom: -2, right: -2, width: 22, height: 22, borderBottom: '4px solid #22c55e', borderRight: '4px solid #22c55e' }} />
                </div>
              </div>
              <div className="muted" style={{ fontSize: '0.8rem', marginTop: 6 }}>
                Align all 4 black corner squares inside the green corner brackets before snapping.
              </div>
              <button
                type="button"
                className="btn btn-primary"
                style={{ width: '100%', marginTop: 8 }}
                onClick={capturePhoto}
              >
                {batchMode ? `Snap Sheet (${files.length} captured)` : 'Snap Photo'}
              </button>
            </div>
          )}

          {files.length > 0 && (
            <div className="muted">
              Selected ({files.length}): {files.map((f) => f.name).join(', ')}
            </div>
          )}
        </div>

        <div className="actions-row">
          <button type="button" className="btn" onClick={onBack}>
            Back
          </button>
          <button type="submit" className="btn btn-primary" disabled={scanning}>
            {scanning
              ? 'Evaluating...'
              : batchMode
                ? `Evaluate Batch (${files.length} sheets)`
                : 'Evaluate Paper'}
          </button>
        </div>
      </form>
    </div>
  );
}
