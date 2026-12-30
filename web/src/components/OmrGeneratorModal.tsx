import { useState } from 'react';
import { Download, X } from 'lucide-react';
import { api } from '../api';
import type { Exam } from '../types';

interface Props {
  exam: Exam;
  onClose: () => void;
}

export function OmrGeneratorModal({ exam, onClose }: Props) {
  const [questionCount, setQuestionCount] = useState(exam.questions.length || 20);
  const [optionsCount, setOptionsCount] = useState(exam.optionsCount || 4);
  const [sheetTitle, setSheetTitle] = useState(exam.title);

  const downloadUrl = api.omrSheetUrl(exam.id, {
    questionCount,
    optionsCount,
    title: sheetTitle,
  });

  return (
    <div className="modal-backdrop">
      <div className="modal" style={{ maxWidth: 520 }}>
        <div className="header-row" style={{ marginBottom: 14 }}>
          <div>
            <h2 style={{ margin: 0 }}>Generate Printable OMR Sheet</h2>
            <div className="muted">
              Generates an A4 PDF with 4 alignment corner targets and an embedded exam QR code.
            </div>
          </div>
          <button className="btn btn-sm" onClick={onClose} type="button">
            <X size={16} />
          </button>
        </div>

        <div className="field">
          <label>Sheet Header Title</label>
          <input
            className="input"
            value={sheetTitle}
            onChange={(e) => setSheetTitle(e.target.value)}
          />
        </div>

        <div className="form-row">
          <div className="field">
            <label>Number of Questions (1–100)</label>
            <input
              type="number"
              className="input"
              min={1}
              max={100}
              value={questionCount}
              onChange={(e) => setQuestionCount(Math.max(1, Math.min(100, Number(e.target.value))))}
            />
          </div>
          <div className="field">
            <label>Options per Question</label>
            <select
              className="select"
              value={optionsCount}
              onChange={(e) => setOptionsCount(Number(e.target.value))}
            >
              <option value={4}>4 Options (A–D)</option>
              <option value={5}>5 Options (A–E)</option>
            </select>
          </div>
        </div>

        <div className="alert alert-info">
          Print at 100% scale on A4 paper. When photographing filled sheets, ensure all 4 corner
          targets remain visible inside the frame.
        </div>

        <div className="actions-row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
          <a href={downloadUrl} className="btn btn-primary" download>
            <Download size={16} /> Download OMR PDF
          </a>
        </div>
      </div>
    </div>
  );
}
