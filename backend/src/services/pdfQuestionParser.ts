import { extractText, extractTextItems } from 'unpdf';
import type { ExamQuestion } from '../types.js';
import { OPTION_LABELS } from '../omr/layout.js';

export interface ParsedPdfResult {
  titleSuggestion: string;
  optionsCount: number;
  questions: ExamQuestion[];
  parserUsed: 'local_text' | 'gemini_pdf';
  totalPages: number;
  warnings: string[];
  rawTextPreview: string;
}

const VALID_LETTERS = new Set<string>(OPTION_LABELS);

/**
 * Reconstructs clean reading-order lines from PDF text items so side-by-side
 * columns or inline options preserve natural spacing and line breaks.
 */
async function extractCleanLinesFromPdf(
  pdfBytes: Uint8Array,
): Promise<{ totalPages: number; lines: string[]; fullText: string }> {
  const { totalPages, items } = await extractTextItems(pdfBytes);
  const allLines: string[] = [];

  for (const pageItems of items) {
    // Group items that share roughly the same baseline Y coordinate
    const rowBuckets: Array<{ y: number; entries: Array<{ x: number; str: string }> }> = [];
    const sorted = [...pageItems].sort((a, b) => {
      if (Math.abs(b.y - a.y) > 3.5) return b.y - a.y;
      return a.x - b.x;
    });

    for (const item of sorted) {
      const text = item.str;
      if (!text || !text.trim()) continue;
      const bucket = rowBuckets.find((b) => Math.abs(b.y - item.y) <= 3.5);
      if (bucket) {
        bucket.entries.push({ x: item.x, str: text });
      } else {
        rowBuckets.push({ y: item.y, entries: [{ x: item.x, str: text }] });
      }
    }

    for (const bucket of rowBuckets) {
      bucket.entries.sort((a, b) => a.x - b.x);
      const line = bucket.entries
        .map((e) => e.str.trim())
        .filter(Boolean)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (line) allLines.push(line);
    }
  }

  // Fallback to extractText if item grouping came back empty
  if (allLines.length === 0) {
    const plain = await extractText(pdfBytes, { mergePages: true });
    const rawLines = String(plain.text ?? '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    return {
      totalPages: plain.totalPages,
      lines: rawLines,
      fullText: rawLines.join('\n'),
    };
  }

  return {
    totalPages,
    lines: allLines,
    fullText: allLines.join('\n'),
  };
}

/**
 * Splits a line containing multiple inline options like:
 * "(A) Mercury  (B) Venus  (C) Earth  (D) Mars" or "A. 10  B. 20  C. 30  D. 40"
 */
function extractInlineOptions(line: string): Array<{ letter: string; text: string }> {
  const markerRegex = /(?:^|\s)(?:\(([A-Ea-e])\)|([A-Ea-e])[).:])\s+/g;
  const matches: Array<{ letter: string; index: number; end: number }> = [];

  let m: RegExpExecArray | null;
  while ((m = markerRegex.exec(line)) !== null) {
    const letter = (m[1] || m[2]).toUpperCase();
    matches.push({ letter, index: m.index, end: markerRegex.lastIndex });
  }

  if (matches.length === 0) return [];
  // Require the first match to start near the beginning of the line
  if (matches[0].index > 2) return [];

  const results: Array<{ letter: string; text: string }> = [];
  for (let i = 0; i < matches.length; i++) {
    const start = matches[i].end;
    const end = i + 1 < matches.length ? matches[i + 1].index : line.length;
    results.push({
      letter: matches[i].letter,
      text: line.slice(start, end).trim(),
    });
  }
  return results;
}

function parseAnswerKeyBlock(lines: string[]): Map<number, string> {
  const keyMap = new Map<number, string>();
  const joined = lines.join(' ');
  const pairRegex = /(?:Q\.?\s*)?(\d{1,3})\s*(?:[.):\-]+|\s)\s*\(?([A-Ea-e])\)?(?=\s|$|[,;])/g;
  let m: RegExpExecArray | null;
  while ((m = pairRegex.exec(joined)) !== null) {
    const qNum = Number(m[1]);
    const ans = m[2].toUpperCase();
    if (qNum >= 1 && qNum <= 200 && VALID_LETTERS.has(ans)) {
      keyMap.set(qNum, ans);
    }
  }
  return keyMap;
}

export function parseMcqText(
  lines: string[],
  fallbackTitle = 'Imported PDF Exam',
): { titleSuggestion: string; optionsCount: number; questions: ExamQuestion[]; warnings: string[] } {
  const warnings: string[] = [];

  // Detect optional Answer Key section near the bottom
  const answerSectionIdx = lines.findIndex((l) =>
    /^(?:answer\s*key|answers|correct\s*answers|solutions|key)\s*:?\s*$/i.test(l) ||
    /^(?:answer\s*key|answers)\s*:/i.test(l),
  );

  const questionLines = answerSectionIdx >= 0 ? lines.slice(0, answerSectionIdx) : lines;
  const answerKeyMap =
    answerSectionIdx >= 0 ? parseAnswerKeyBlock(lines.slice(answerSectionIdx)) : new Map<number, string>();

  // Pick a likely document title from lines before the first question
  const qStartRegex = /^(?:Q(?:uestion)?\s*\.?\s*)?(\d{1,3})\s*[.):]\s+(.+)$/i;
  const firstQIdx = questionLines.findIndex((l) => qStartRegex.test(l));
  const titleCandidate =
    firstQIdx > 0 ? questionLines.slice(0, Math.min(firstQIdx, 2)).join(' — ').trim() : '';
  const titleSuggestion =
    titleCandidate && titleCandidate.length <= 120 ? titleCandidate : fallbackTitle;

  interface DraftQuestion {
    number: number;
    promptParts: string[];
    optionsMap: Map<string, string>;
    correctOption: string | null;
  }

  const drafts: DraftQuestion[] = [];
  let current: DraftQuestion | null = null;
  let lastOptionLetter: string | null = null;

  const inlineAnswerRegex =
    /^(?:correct\s*)?(?:ans(?:wer)?|key|correct)\s*[:.\-]?\s*\(?([A-Ea-e])\)?(?:\s*[-–:].*)?$/i;
  const trailingBracketAnsRegex = /\s+\[([A-Ea-e])\]\s*$/i;

  for (const rawLine of questionLines) {
    const line = rawLine.trim();
    if (!line) continue;

    // Inline answer line inside a question block
    const ansMatch = line.match(inlineAnswerRegex);
    if (ansMatch && current) {
      current.correctOption = ansMatch[1].toUpperCase();
      lastOptionLetter = null;
      continue;
    }

    // New question line
    const qMatch = line.match(qStartRegex);
    if (qMatch) {
      const qNum = Number(qMatch[1]);
      let rest = qMatch[2].trim();
      let inlineAns: string | null = null;

      const bracketMatch = rest.match(trailingBracketAnsRegex);
      if (bracketMatch) {
        inlineAns = bracketMatch[1].toUpperCase();
        rest = rest.replace(trailingBracketAnsRegex, '').trim();
      }

      // Check if options are on the same line right after the question prompt
      const inlineOptionStart = rest.search(/\s+(?:\([A-Ea-e]\)|[A-Ea-e][).])\s+/);
      let promptText = rest;
      const optionsMap = new Map<string, string>();
      if (inlineOptionStart > 0) {
        promptText = rest.slice(0, inlineOptionStart).trim();
        const optPart = rest.slice(inlineOptionStart).trim();
        for (const parsedOpt of extractInlineOptions(optPart)) {
          optionsMap.set(parsedOpt.letter, parsedOpt.text);
        }
      }

      current = {
        number: qNum,
        promptParts: [promptText],
        optionsMap,
        correctOption: inlineAns,
      };
      drafts.push(current);
      lastOptionLetter = null;
      continue;
    }

    if (!current) continue;

    // Check option(s) on this line
    const inlineOpts = extractInlineOptions(line);
    if (inlineOpts.length > 0) {
      for (const opt of inlineOpts) {
        let optText = opt.text;
        // Handle inline "Ans: B" tacked onto the end of an option line
        const inlineTrailAns = optText.match(
          /\s+(?:ans(?:wer)?|key)\s*[:.\-]?\s*\(?([A-Ea-e])\)?\s*$/i,
        );
        if (inlineTrailAns) {
          current.correctOption = inlineTrailAns[1].toUpperCase();
          optText = optText.slice(0, inlineTrailAns.index).trim();
        }
        current.optionsMap.set(opt.letter, optText);
        lastOptionLetter = opt.letter;
      }
      continue;
    }

    // Continuation line for either the last option or the question prompt
    if (lastOptionLetter && current.optionsMap.has(lastOptionLetter)) {
      current.optionsMap.set(
        lastOptionLetter,
        `${current.optionsMap.get(lastOptionLetter)} ${line}`.trim(),
      );
    } else {
      current.promptParts.push(line);
    }
  }

  let maxOpts = 4;
  for (const d of drafts) {
    if (d.optionsMap.has('E')) maxOpts = 5;
  }

  let missingAnswerCount = 0;
  const questions: ExamQuestion[] = drafts.map((d, idx) => {
    const qNumber = d.number || idx + 1;
    const resolvedAns =
      d.correctOption ?? answerKeyMap.get(qNumber) ?? answerKeyMap.get(idx + 1) ?? null;
    if (!resolvedAns) missingAnswerCount++;

    const letters = OPTION_LABELS.slice(0, maxOpts);
    const options = letters.map((l) => d.optionsMap.get(l) || `Option ${l}`);

    return {
      number: idx + 1,
      prompt: d.promptParts.join(' ').trim() || `Question ${idx + 1}`,
      options,
      correctOption: resolvedAns ?? 'A',
    };
  });

  if (questions.length === 0) {
    warnings.push(
      'Could not detect numbered MCQ questions automatically. Check that questions start with "1.", "Q1.", etc., or configure GEMINI_API_KEY for AI PDF parsing.',
    );
  } else if (missingAnswerCount > 0) {
    warnings.push(
      `${missingAnswerCount} question(s) did not have a detectable answer key and defaulted to "A". Please verify below.`,
    );
  }

  return {
    titleSuggestion,
    optionsCount: maxOpts,
    questions,
    warnings,
  };
}

async function parsePdfWithGemini(
  pdfBuffer: Buffer,
  fallbackTitle: string,
): Promise<{
  titleSuggestion: string;
  optionsCount: number;
  questions: ExamQuestion[];
  warnings: string[];
}> {
  const apiKey = process.env.GEMINI_API_KEY!;
  const model = process.env.GEMINI_VISION_MODEL || 'gemini-2.5-flash';

  const prompt = [
    `Extract all multiple-choice questions, their options, and the correct answer letter from this PDF.`,
    `The answer key may be inline after each question or in a separate Answer Key section/page.`,
    `Return ONLY valid JSON with this exact shape:`,
    `{"titleSuggestion":"...","optionsCount":4,"questions":[{"number":1,"prompt":"...","options":["...","...","...","..."],"correctOption":"B"}]}`,
    `Rules:`,
    `- optionsCount must be 4 (or 5 if questions have option E).`,
    `- options array must contain the option text without the leading "A)" / "B." prefix.`,
    `- correctOption must be a single uppercase letter (A-E). If truly absent in the PDF, use "A".`,
  ].join('\n');

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: prompt },
              {
                inline_data: {
                  mime_type: 'application/pdf',
                  data: pdfBuffer.toString('base64'),
                },
              },
            ],
          },
        ],
        generationConfig: { temperature: 0.1, responseMimeType: 'application/json' },
      }),
    },
  );

  if (!res.ok) {
    throw new Error(`Gemini PDF parse failed (${res.status}): ${await res.text()}`);
  }

  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const raw = (data.candidates?.[0]?.content?.parts?.[0]?.text ?? '')
    .replace(/```json\s*/gi, '')
    .replace(/```/g, '')
    .trim();

  const parsed = JSON.parse(raw) as {
    titleSuggestion?: string;
    optionsCount?: number;
    questions?: Array<Partial<ExamQuestion>>;
  };

  const optionsCount = Math.max(2, Math.min(5, Number(parsed.optionsCount ?? 4)));
  const questions: ExamQuestion[] = (parsed.questions ?? []).map((q, idx) => ({
    number: idx + 1,
    prompt: String(q.prompt ?? `Question ${idx + 1}`),
    options:
      Array.isArray(q.options) && q.options.length > 0
        ? q.options.map(String)
        : Array.from({ length: optionsCount }, (_, o) => `Option ${OPTION_LABELS[o]}`),
    correctOption: String(q.correctOption ?? 'A').trim().toUpperCase(),
  }));

  return {
    titleSuggestion: parsed.titleSuggestion?.trim() || fallbackTitle,
    optionsCount,
    questions,
    warnings: [],
  };
}

export async function parseExamFromPdfBuffer(
  pdfBuffer: Buffer,
  originalFilename = 'exam.pdf',
): Promise<ParsedPdfResult> {
  const fallbackTitle =
    originalFilename.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim() || 'Imported PDF Exam';

  const { totalPages, lines, fullText } = await extractCleanLinesFromPdf(new Uint8Array(pdfBuffer));
  const local = parseMcqText(lines, fallbackTitle);

  // Use Gemini natively when PDF is scanned (little text) or local parser found 0 questions and key is configured
  if (process.env.GEMINI_API_KEY && (fullText.length < 80 || local.questions.length === 0)) {
    const ai = await parsePdfWithGemini(pdfBuffer, fallbackTitle);
    return {
      ...ai,
      parserUsed: 'gemini_pdf',
      totalPages,
      rawTextPreview: fullText.slice(0, 600),
    };
  }

  if (fullText.length < 40 && local.questions.length === 0) {
    local.warnings.unshift(
      'This PDF appears to be a scanned image PDF with no embedded text. Set GEMINI_API_KEY on the backend to extract questions from scanned PDFs automatically.',
    );
  }

  return {
    ...local,
    parserUsed: 'local_text',
    totalPages,
    rawTextPreview: fullText.slice(0, 600),
  };
}
