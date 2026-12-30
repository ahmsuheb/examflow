import fs from 'node:fs/promises';
import type { DetectionItem, Exam } from '../types.js';
import { OPTION_LABELS } from '../omr/layout.js';

export interface CustomPaperScanResult {
  detections: DetectionItem[];
  answers: Record<string, string | null>;
  needsReview: boolean;
  providerUsed: string;
}

function buildPrompt(exam: Exam): string {
  const validOpts = OPTION_LABELS.slice(0, exam.optionsCount).join(', ');
  return [
    `You are an accurate exam paper grading assistant.`,
    `The attached image(s) show a student's marked multiple-choice question paper for "${exam.title}".`,
    `There are ${exam.questions.length} questions numbered 1 to ${exam.questions.length}. Valid options are: ${validOpts}.`,
    `Students may mark answers by circling an option letter, ticking/checking an option, underlining, or writing the chosen letter.`,
    `Return ONLY valid JSON matching this exact shape (no markdown fences):`,
    `{"detections":[{"questionNumber":1,"detectedOption":"A","status":"selected","confidence":0.95,"note":""}]}`,
    `Rules:`,
    `- status must be one of: "selected", "blank", "ambiguous", "low_confidence".`,
    `- If no answer is marked on the page(s) for a question, set detectedOption to null and status to "blank".`,
    `- If multiple marks or crossed-out marks make it unclear, set status to "ambiguous" and explain in note.`,
    `- Include an entry for every question from 1 to ${exam.questions.length}.`,
  ].join('\n');
}

function extractJsonBlock(text: string): unknown {
  const cleaned = text.replace(/```json\s*/gi, '').replace(/```/g, '').trim();
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1) {
    throw new Error('Vision provider did not return JSON');
  }
  return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
}

async function callGeminiVision(exam: Exam, imagePaths: string[]): Promise<DetectionItem[]> {
  const apiKey = process.env.GEMINI_API_KEY!;
  const model = process.env.GEMINI_VISION_MODEL || 'gemini-2.5-flash';

  const parts: Array<Record<string, unknown>> = [{ text: buildPrompt(exam) }];
  for (const imgPath of imagePaths) {
    const bytes = await fs.readFile(imgPath);
    const ext = imgPath.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg';
    parts.push({
      inline_data: {
        mime_type: ext,
        data: bytes.toString('base64'),
      },
    });
  }

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: { temperature: 0.1, responseMimeType: 'application/json' },
      }),
    },
  );

  if (!res.ok) {
    throw new Error(`Gemini API failed (${res.status}): ${await res.text()}`);
  }

  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
  const parsed = extractJsonBlock(rawText) as { detections?: DetectionItem[] };
  return parsed.detections ?? [];
}

async function callOpenAiVision(exam: Exam, imagePaths: string[]): Promise<DetectionItem[]> {
  const apiKey = process.env.OPENAI_API_KEY!;
  const model = process.env.OPENAI_VISION_MODEL || 'gpt-4o-mini';

  const content: Array<Record<string, unknown>> = [{ type: 'text', text: buildPrompt(exam) }];
  for (const imgPath of imagePaths) {
    const bytes = await fs.readFile(imgPath);
    const ext = imgPath.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg';
    content.push({
      type: 'image_url',
      image_url: { url: `data:${ext};base64,${bytes.toString('base64')}` },
    });
  }

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.1,
      response_format: { type: 'json_object' },
      messages: [{ role: 'user', content }],
    }),
  });

  if (!res.ok) {
    throw new Error(`OpenAI API failed (${res.status}): ${await res.text()}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const rawText = data.choices?.[0]?.message?.content ?? '';
  const parsed = extractJsonBlock(rawText) as { detections?: DetectionItem[] };
  return parsed.detections ?? [];
}

export async function scanCustomPaperImages(
  exam: Exam,
  imagePaths: string[],
): Promise<CustomPaperScanResult> {
  let rawDetections: DetectionItem[] | null = null;
  let providerUsed = 'manual_review_fallback';

  if (process.env.GEMINI_API_KEY) {
    rawDetections = await callGeminiVision(exam, imagePaths);
    providerUsed = 'gemini';
  } else if (process.env.OPENAI_API_KEY) {
    rawDetections = await callOpenAiVision(exam, imagePaths);
    providerUsed = 'openai';
  }

  const detectionMap = new Map<number, DetectionItem>();
  for (const item of rawDetections ?? []) {
    detectionMap.set(Number(item.questionNumber), item);
  }

  const validOpts = new Set(OPTION_LABELS.slice(0, exam.optionsCount));
  const detections: DetectionItem[] = [];
  const answers: Record<string, string | null> = {};
  let needsReview = providerUsed === 'manual_review_fallback';

  for (const q of exam.questions) {
    const found = detectionMap.get(q.number);
    if (!found) {
      detections.push({
        questionNumber: q.number,
        detectedOption: null,
        status: providerUsed === 'manual_review_fallback' ? 'low_confidence' : 'blank',
        confidence: providerUsed === 'manual_review_fallback' ? 0 : 0.7,
        note:
          providerUsed === 'manual_review_fallback'
            ? 'No Vision API key configured (set GEMINI_API_KEY or OPENAI_API_KEY). Enter or verify answer manually alongside the uploaded paper.'
            : 'Not detected on uploaded page(s)',
      });
      answers[String(q.number)] = null;
      if (providerUsed === 'manual_review_fallback') needsReview = true;
      continue;
    }

    const opt = found.detectedOption ? found.detectedOption.trim().toUpperCase() : null;
    const validOpt = opt && validOpts.has(opt as typeof OPTION_LABELS[number]) ? opt : null;
    const status = found.status ?? (validOpt ? 'selected' : 'blank');
    const confidence = typeof found.confidence === 'number' ? found.confidence : 0.75;

    if (status === 'ambiguous' || status === 'low_confidence' || confidence < 0.75) {
      needsReview = true;
    }

    detections.push({
      questionNumber: q.number,
      detectedOption: validOpt,
      status,
      confidence,
      note: found.note,
    });
    answers[String(q.number)] = validOpt;
  }

  return {
    detections,
    answers,
    needsReview,
    providerUsed,
  };
}
