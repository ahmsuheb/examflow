import sharp from 'sharp';
import jsQRImport from 'jsqr';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { DetectionItem } from '../types.js';
import {
  OPTION_LABELS,
  WARP_HEIGHT,
  WARP_WIDTH,
  computeOmrLayout,
} from './layout.js';

type JsQrFn = (data: Uint8ClampedArray, width: number, height: number) => { data: string } | null;
const jsQR: JsQrFn =
  (jsQRImport as unknown as { default?: JsQrFn }).default ?? (jsQRImport as unknown as JsQrFn);

export interface Point2D {
  x: number;
  y: number;
}

export interface OmrScanResult {
  qrPayload: string | null;
  parsedExamId: string | null;
  detectedRoll: string | null;
  detections: DetectionItem[];
  answers: Record<string, string | null>;
  needsReview: boolean;
  cornersFound: { tl: Point2D; tr: Point2D; br: Point2D; bl: Point2D };
  annotatedImageBuffer: Buffer;
}

function computeHomography(
  src: [Point2D, Point2D, Point2D, Point2D],
  dst: [Point2D, Point2D, Point2D, Point2D],
): number[] {
  const A: number[][] = [];
  const b: number[] = [];

  for (let i = 0; i < 4; i++) {
    const x = dst[i].x;
    const y = dst[i].y;
    const u = src[i].x;
    const v = src[i].y;
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }

  const n = 8;
  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(A[r][col]) > Math.abs(A[pivotRow][col])) {
        pivotRow = r;
      }
    }
    [A[col], A[pivotRow]] = [A[pivotRow], A[col]];
    [b[col], b[pivotRow]] = [b[pivotRow], b[col]];

    const div = A[col][col];
    if (Math.abs(div) < 1e-9) {
      throw new Error('Degenerate corner points: cannot compute perspective transform');
    }
    for (let j = col; j < n; j++) A[col][j] /= div;
    b[col] /= div;

    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = A[r][col];
      for (let j = col; j < n; j++) A[r][j] -= factor * A[col][j];
      b[r] -= factor * b[col];
    }
  }

  return [b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], 1];
}

function isRatioPattern(counts: [number, number, number, number, number]): boolean {
  const total = counts[0] + counts[1] + counts[2] + counts[3] + counts[4];
  if (total < 10 || total > 190) return false;
  const unit = total / 5;
  for (let i = 0; i < 5; i++) {
    if (counts[i] < unit * 0.32 || counts[i] > unit * 2.2) return false;
  }
  return true;
}

function checkVerticalPattern(
  gray: Uint8Array,
  w: number,
  h: number,
  cx: number,
  cy: number,
  expectedSpan: number,
  threshold: number,
): boolean {
  const half = Math.ceil(expectedSpan * 0.9);
  const yStart = Math.max(0, Math.round(cy - half));
  const yEnd = Math.min(h - 1, Math.round(cy + half));
  const x = Math.max(0, Math.min(w - 1, Math.round(cx)));

  const runs: Array<{ dark: boolean; len: number }> = [];
  let currentDark = gray[yStart * w + x] < threshold;
  let currentLen = 0;

  for (let y = yStart; y <= yEnd; y++) {
    const dark = gray[y * w + x] < threshold;
    if (dark === currentDark) {
      currentLen++;
    } else {
      runs.push({ dark: currentDark, len: currentLen });
      currentDark = dark;
      currentLen = 1;
    }
  }
  runs.push({ dark: currentDark, len: currentLen });

  for (let i = 0; i <= runs.length - 5; i++) {
    if (
      runs[i].dark &&
      !runs[i + 1].dark &&
      runs[i + 2].dark &&
      !runs[i + 3].dark &&
      runs[i + 4].dark
    ) {
      const counts: [number, number, number, number, number] = [
        runs[i].len,
        runs[i + 1].len,
        runs[i + 2].len,
        runs[i + 3].len,
        runs[i + 4].len,
      ];
      if (isRatioPattern(counts)) return true;
    }
  }
  return false;
}

function findQuadrantTarget(
  gray: Uint8Array,
  w: number,
  h: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  corner: 'TL' | 'TR' | 'BR' | 'BL',
): Point2D | null {
  const samples: number[] = [];
  for (let y = y0; y < y1; y += 3) {
    for (let x = x0; x < x1; x += 3) {
      samples.push(gray[y * w + x]);
    }
  }
  samples.sort((a, b) => a - b);
  const low = samples[Math.floor(samples.length * 0.05)] ?? 40;
  const high = samples[Math.floor(samples.length * 0.90)] ?? 220;

  // Multi-bias adaptive thresholding handles uneven phone flash / corner shadows
  const thresholdBiases = [0.52, 0.38, 0.64];

  for (const bias of thresholdBiases) {
    const threshold = low + (high - low) * bias;
    const hits: Array<{ x: number; y: number; span: number }> = [];

    for (let y = y0; y < y1; y += 2) {
      const runs: Array<{ dark: boolean; start: number; len: number }> = [];
      let currentDark = gray[y * w + x0] < threshold;
      let start = x0;
      let len = 0;

      for (let x = x0; x < x1; x++) {
        const dark = gray[y * w + x] < threshold;
        if (dark === currentDark) {
          len++;
        } else {
          runs.push({ dark: currentDark, start, len });
          currentDark = dark;
          start = x;
          len = 1;
        }
      }
      runs.push({ dark: currentDark, start, len });

      for (let i = 0; i <= runs.length - 5; i++) {
        if (
          runs[i].dark &&
          !runs[i + 1].dark &&
          runs[i + 2].dark &&
          !runs[i + 3].dark &&
          runs[i + 4].dark
        ) {
          const counts: [number, number, number, number, number] = [
            runs[i].len,
            runs[i + 1].len,
            runs[i + 2].len,
            runs[i + 3].len,
            runs[i + 4].len,
          ];
          if (isRatioPattern(counts)) {
            const span = counts[0] + counts[1] + counts[2] + counts[3] + counts[4];
            const cx = runs[i].start + span * 0.5;
            if (checkVerticalPattern(gray, w, h, cx, y, span, threshold)) {
              hits.push({ x: cx, y, span });
            }
          }
        }
      }
    }

    if (hits.length === 0) continue;

    const clusters: Array<{ pts: typeof hits; cx: number; cy: number }> = [];
    for (const hSeed of hits) {
      const radius = Math.max(12, hSeed.span * 0.65);
      const existing = clusters.find(
        (c) => Math.abs(c.cx - hSeed.x) <= radius && Math.abs(c.cy - hSeed.y) <= radius,
      );
      if (existing) {
        existing.pts.push(hSeed);
        existing.cx = existing.pts.reduce((a, p) => a + p.x, 0) / existing.pts.length;
        existing.cy = existing.pts.reduce((a, p) => a + p.y, 0) / existing.pts.length;
      } else {
        clusters.push({ pts: [hSeed], cx: hSeed.x, cy: hSeed.y });
      }
    }

    const validClusters = clusters.filter((c) => c.pts.length >= 2);
    if (validClusters.length === 0 && bias !== thresholdBiases[thresholdBiases.length - 1]) {
      continue;
    }
    const pool = validClusters.length > 0 ? validClusters : clusters;

    const cornerAnchor =
      corner === 'TL'
        ? { x: 0, y: 0 }
        : corner === 'TR'
          ? { x: w, y: 0 }
          : corner === 'BR'
            ? { x: w, y: h }
            : { x: 0, y: h };

    pool.sort((a, b) => {
      const da = (a.cx - cornerAnchor.x) ** 2 + (a.cy - cornerAnchor.y) ** 2;
      const db = (b.cx - cornerAnchor.x) ** 2 + (b.cy - cornerAnchor.y) ** 2;
      return da - db;
    });

    return { x: pool[0].cx, y: pool[0].cy };
  }

  return null;
}

function warpGrayAndRgba(
  srcRgba: Uint8Array,
  srcGray: Uint8Array,
  srcW: number,
  srcH: number,
  H: number[],
): { warpedGray: Uint8Array; warpedRgba: Uint8Array } {
  const warpedGray = new Uint8Array(WARP_WIDTH * WARP_HEIGHT);
  const warpedRgba = new Uint8Array(WARP_WIDTH * WARP_HEIGHT * 4);

  for (let dy = 0; dy < WARP_HEIGHT; dy++) {
    for (let dx = 0; dx < WARP_WIDTH; dx++) {
      const denom = H[6] * dx + H[7] * dy + H[8];
      const sx = (H[0] * dx + H[1] * dy + H[2]) / denom;
      const sy = (H[3] * dx + H[4] * dy + H[5]) / denom;

      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const dstIdx = dy * WARP_WIDTH + dx;
      const dstRgbaIdx = dstIdx * 4;

      if (x0 < 0 || y0 < 0 || x0 >= srcW - 1 || y0 >= srcH - 1) {
        warpedGray[dstIdx] = 255;
        warpedRgba[dstRgbaIdx] = 255;
        warpedRgba[dstRgbaIdx + 1] = 255;
        warpedRgba[dstRgbaIdx + 2] = 255;
        warpedRgba[dstRgbaIdx + 3] = 255;
        continue;
      }

      const fx = sx - x0;
      const fy = sy - y0;
      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;

      const i00 = y0 * srcW + x0;
      const i10 = i00 + 1;
      const i01 = i00 + srcW;
      const i11 = i01 + 1;

      warpedGray[dstIdx] = Math.round(
        srcGray[i00] * w00 + srcGray[i10] * w10 + srcGray[i01] * w01 + srcGray[i11] * w11,
      );

      for (let c = 0; c < 3; c++) {
        warpedRgba[dstRgbaIdx + c] = Math.round(
          srcRgba[i00 * 4 + c] * w00 +
            srcRgba[i10 * 4 + c] * w10 +
            srcRgba[i01 * 4 + c] * w01 +
            srcRgba[i11 * 4 + c] * w11,
        );
      }
      warpedRgba[dstRgbaIdx + 3] = 255;
    }
  }

  return { warpedGray, warpedRgba };
}

function estimateLocalPaperWhite(
  gray: Uint8Array,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): number {
  const vals: number[] = [];
  const xStart = Math.max(0, Math.floor(minX));
  const yStart = Math.max(0, Math.floor(minY));
  const xEnd = Math.min(WARP_WIDTH - 1, Math.ceil(maxX));
  const yEnd = Math.min(WARP_HEIGHT - 1, Math.ceil(maxY));

  for (let y = yStart; y <= yEnd; y += 2) {
    for (let x = xStart; x <= xEnd; x += 2) {
      vals.push(gray[y * WARP_WIDTH + x]);
    }
  }
  if (vals.length === 0) return 245;
  vals.sort((a, b) => a - b);
  return vals[Math.floor(vals.length * 0.85)];
}

/**
 * Combines dark-pixel density and mean optical darkness relative to the local paper white,
 * making bubble classification resilient to shadows, dim lighting, and light pencil marks.
 */
function sampleBubbleFillScore(
  gray: Uint8Array,
  cx: number,
  cy: number,
  r: number,
  localWhite: number,
): number {
  const innerR = r * 0.78;
  const innerR2 = innerR * innerR;
  const xMin = Math.max(0, Math.floor(cx - innerR));
  const xMax = Math.min(WARP_WIDTH - 1, Math.ceil(cx + innerR));
  const yMin = Math.max(0, Math.floor(cy - innerR));
  const yMax = Math.min(WARP_HEIGHT - 1, Math.ceil(cy + innerR));

  const darkThreshold = Math.max(38, localWhite * 0.74);
  let darkPixels = 0;
  let totalPixels = 0;
  let lumaSum = 0;

  for (let y = yMin; y <= yMax; y++) {
    for (let x = xMin; x <= xMax; x++) {
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy <= innerR2) {
        totalPixels++;
        const luma = gray[y * WARP_WIDTH + x];
        lumaSum += luma;
        if (luma < darkThreshold) {
          darkPixels++;
        }
      }
    }
  }

  if (totalPixels === 0) return 0;
  const darkRatio = darkPixels / totalPixels;
  const avgLuma = lumaSum / totalPixels;
  const meanDarkness = Math.max(0, Math.min(1, (localWhite - avgLuma) / Math.max(40, localWhite * 0.72)));
  return 0.65 * darkRatio + 0.35 * meanDarkness;
}

function decodeQrWithRetry(
  warpedRgba: Uint8Array,
  qrBox: { x: number; y: number; size: number },
): string | null {
  const qrPad = 28;
  const qx0 = Math.max(0, Math.floor(qrBox.x - qrPad));
  const qy0 = Math.max(0, Math.floor(qrBox.y - qrPad));
  const qx1 = Math.min(WARP_WIDTH, Math.ceil(qrBox.x + qrBox.size + qrPad));
  const qy1 = Math.min(WARP_HEIGHT, Math.ceil(qrBox.y + qrBox.size + qrPad));
  const cropW = qx1 - qx0;
  const cropH = qy1 - qy0;

  const qrSlice = new Uint8ClampedArray(cropW * cropH * 4);
  for (let y = 0; y < cropH; y++) {
    const srcStart = ((qy0 + y) * WARP_WIDTH + qx0) * 4;
    qrSlice.set(warpedRgba.subarray(srcStart, srcStart + cropW * 4), y * cropW * 4);
  }

  const first = jsQR(qrSlice, cropW, cropH);
  if (first?.data) return first.data;

  // Retry with contrast-stretched binarization for low-light photos
  let minL = 255;
  let maxL = 0;
  for (let i = 0; i < cropW * cropH; i++) {
    const l = Math.round(0.299 * qrSlice[i * 4] + 0.587 * qrSlice[i * 4 + 1] + 0.114 * qrSlice[i * 4 + 2]);
    if (l < minL) minL = l;
    if (l > maxL) maxL = l;
  }
  const mid = (minL + maxL) * 0.5;
  const enhanced = new Uint8ClampedArray(qrSlice.length);
  for (let i = 0; i < cropW * cropH; i++) {
    const l = 0.299 * qrSlice[i * 4] + 0.587 * qrSlice[i * 4 + 1] + 0.114 * qrSlice[i * 4 + 2];
    const v = l < mid ? 0 : 255;
    enhanced[i * 4] = v;
    enhanced[i * 4 + 1] = v;
    enhanced[i * 4 + 2] = v;
    enhanced[i * 4 + 3] = 255;
  }
  return jsQR(enhanced, cropW, cropH)?.data ?? null;
}

export async function scanOmrImageBuffer(
  imageBuffer: Buffer,
  expectedQuestionCount: number,
  expectedOptionsCount: number,
): Promise<OmrScanResult> {
  const { data: rgbaData, info } = await sharp(imageBuffer)
    .rotate()
    .resize({ width: 1800, height: 2400, fit: 'inside', withoutEnlargement: true })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const w = info.width;
  const h = info.height;
  const srcRgba = new Uint8Array(rgbaData.buffer, rgbaData.byteOffset, rgbaData.byteLength);
  const srcGray = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const r = srcRgba[i * 4];
    const g = srcRgba[i * 4 + 1];
    const b = srcRgba[i * 4 + 2];
    srcGray[i] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
  }

  const qW = Math.floor(w * 0.36);
  const qH = Math.floor(h * 0.32);

  const tl = findQuadrantTarget(srcGray, w, h, 0, 0, qW, qH, 'TL');
  const tr = findQuadrantTarget(srcGray, w, h, w - qW, 0, w, qH, 'TR');
  const br = findQuadrantTarget(srcGray, w, h, w - qW, h - qH, w, h, 'BR');
  const bl = findQuadrantTarget(srcGray, w, h, 0, h - qH, qW, h, 'BL');

  if (!tl || !tr || !br || !bl) {
    const missing = [
      !tl && 'top-left',
      !tr && 'top-right',
      !br && 'bottom-right',
      !bl && 'bottom-left',
    ]
      .filter(Boolean)
      .join(', ');
    throw new Error(
      `Could not detect all 4 corner alignment markers (missing: ${missing}). Ensure the entire OMR sheet and all 4 corner squares are clearly visible.`,
    );
  }

  if (tl.x >= tr.x || bl.x >= br.x || tl.y >= bl.y || tr.y >= br.y) {
    throw new Error('Detected corner markers are out of alignment. Hold the camera squarely above the sheet.');
  }

  const H = computeHomography(
    [tl, tr, br, bl],
    [
      { x: 0, y: 0 },
      { x: WARP_WIDTH, y: 0 },
      { x: WARP_WIDTH, y: WARP_HEIGHT },
      { x: 0, y: WARP_HEIGHT },
    ],
  );

  const { warpedGray, warpedRgba } = warpGrayAndRgba(srcRgba, srcGray, w, h, H);

  const initialLayout = computeOmrLayout(expectedQuestionCount, expectedOptionsCount);
  const qrPayload = decodeQrWithRetry(warpedRgba, initialLayout.qrBox);

  let parsedExamId: string | null = null;
  let questionCount = expectedQuestionCount;
  let optionsCount = expectedOptionsCount;

  if (qrPayload && (qrPayload.startsWith('OMR1:') || qrPayload.startsWith('OMR2:'))) {
    const parts = qrPayload.split(':');
    if (parts.length >= 4) {
      parsedExamId = parts[1];
      const qrQ = Number(parts[2]);
      const qrO = Number(parts[3]);
      if (!Number.isNaN(qrQ) && qrQ > 0) questionCount = qrQ;
      if (!Number.isNaN(qrO) && qrO >= 2 && qrO <= 5) optionsCount = qrO;
    }
  }

  const layout = computeOmrLayout(questionCount, optionsCount);
  const svgShapes: string[] = [];

  // 1. Detect 4-digit Roll Number Bubble Grid
  const rollDigits: string[] = [];
  let anyRollDigitFound = false;

  for (const rRow of layout.rollRows) {
    const firstB = rRow.bubbles[0];
    const lastB = rRow.bubbles[rRow.bubbles.length - 1];
    const localWhite = estimateLocalPaperWhite(
      warpedGray,
      firstB.cx - firstB.r * 2,
      rRow.labelY - firstB.r * 1.6,
      lastB.cx + lastB.r * 2,
      rRow.labelY + firstB.r * 1.6,
    );

    const scored = rRow.bubbles.map((b) => ({
      digit: b.option,
      score: sampleBubbleFillScore(warpedGray, b.cx, b.cy, b.r, localWhite),
      cx: b.cx,
      cy: b.cy,
      r: b.r,
    }));
    const minScore = Math.min(...scored.map((s) => s.score));
    scored.sort((a, b) => b.score - a.score);
    const top1 = scored[0];
    const top2 = scored[1];

    if (top1.score >= 0.28 && top1.score - minScore >= 0.14 && top1.score - (top2?.score ?? 0) >= 0.08) {
      rollDigits.push(top1.digit);
      anyRollDigitFound = true;
      svgShapes.push(
        `<circle cx="${top1.cx}" cy="${top1.cy}" r="${top1.r + 3}" fill="none" stroke="#2563EB" stroke-width="3"/>`,
      );
    } else {
      rollDigits.push('');
    }
  }

  const detectedRoll = anyRollDigitFound && rollDigits.every((d) => d.length === 1)
    ? rollDigits.join('')
    : anyRollDigitFound
      ? rollDigits.map((d) => d || '?').join('')
      : null;

  // 2. Detect Answer Bubbles
  const detections: DetectionItem[] = [];
  const answers: Record<string, string | null> = {};
  let needsReview = false;

  for (const row of layout.rows) {
    const firstB = row.bubbles[0];
    const lastB = row.bubbles[row.bubbles.length - 1];
    const localWhite = estimateLocalPaperWhite(
      warpedGray,
      firstB.cx - firstB.r * 2,
      row.labelY - firstB.r * 1.6,
      lastB.cx + lastB.r * 2,
      row.labelY + firstB.r * 1.6,
    );

    const fillRatios: Record<string, number> = {};
    const scored: Array<{ option: string; ratio: number; cx: number; cy: number; r: number }> = [];

    for (const b of row.bubbles) {
      const ratio = sampleBubbleFillScore(warpedGray, b.cx, b.cy, b.r, localWhite);
      const rounded = Math.round(ratio * 1000) / 1000;
      fillRatios[b.option] = rounded;
      scored.push({ option: b.option, ratio: rounded, cx: b.cx, cy: b.cy, r: b.r });
    }

    const rowMin = Math.min(...scored.map((s) => s.ratio));
    scored.sort((a, b) => b.ratio - a.ratio);
    const top1 = scored[0];
    const top2 = scored[1];
    const deltaFromBaseline = top1.ratio - rowMin;

    let status: DetectionItem['status'];
    let detectedOption: string | null;
    let confidence: number;
    let note: string | undefined;

    if (top1.ratio < 0.22 || deltaFromBaseline < 0.10) {
      status = 'blank';
      detectedOption = null;
      confidence = Math.round((1 - Math.min(0.95, top1.ratio)) * 100) / 100;
    } else if (top2 && top2.ratio >= 0.23 && top1.ratio - top2.ratio < 0.13) {
      status = 'ambiguous';
      detectedOption = top1.option;
      confidence = 0.45;
      note = `Multiple marks detected (${top1.option}: ${Math.round(top1.ratio * 100)}%, ${top2.option}: ${Math.round(top2.ratio * 100)}%)`;
      needsReview = true;
    } else if (top1.ratio < 0.33 || deltaFromBaseline < 0.16) {
      status = 'low_confidence';
      detectedOption = top1.option;
      confidence = 0.65;
      note = `Light or partial mark (${Math.round(top1.ratio * 100)}% fill)`;
      needsReview = true;
    } else {
      status = 'selected';
      detectedOption = top1.option;
      confidence = Math.min(
        0.99,
        Math.round((0.72 + (top1.ratio - (top2?.ratio ?? 0)) * 0.45) * 100) / 100,
      );
    }

    detections.push({
      questionNumber: row.questionNumber,
      detectedOption,
      status,
      confidence,
      fillRatios,
      note,
    });
    answers[String(row.questionNumber)] = detectedOption;

    for (const s of scored) {
      if (status === 'selected' && s.option === detectedOption) {
        svgShapes.push(
          `<circle cx="${s.cx}" cy="${s.cy}" r="${s.r + 3}" fill="none" stroke="#16A34A" stroke-width="3.5"/>`,
        );
      } else if (status === 'low_confidence' && s.option === detectedOption) {
        svgShapes.push(
          `<circle cx="${s.cx}" cy="${s.cy}" r="${s.r + 3}" fill="none" stroke="#D97706" stroke-width="3.5"/>`,
        );
      } else if (status === 'ambiguous' && s.ratio >= 0.23) {
        svgShapes.push(
          `<circle cx="${s.cx}" cy="${s.cy}" r="${s.r + 3}" fill="none" stroke="#DC2626" stroke-width="3.5"/>`,
        );
      }
    }
  }

  const overlaySvg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${WARP_WIDTH}" height="${WARP_HEIGHT}" viewBox="0 0 ${WARP_WIDTH} ${WARP_HEIGHT}">${svgShapes.join('')}</svg>`,
  );

  const annotatedImageBuffer = await sharp(Buffer.from(warpedRgba), {
    raw: { width: WARP_WIDTH, height: WARP_HEIGHT, channels: 4 },
  })
    .composite([{ input: overlaySvg, top: 0, left: 0 }])
    .jpeg({ quality: 88 })
    .toBuffer();

  return {
    qrPayload,
    parsedExamId,
    detectedRoll,
    detections,
    answers,
    needsReview,
    cornersFound: { tl, tr, br, bl },
    annotatedImageBuffer,
  };
}

export async function saveAnnotatedScan(
  outputDir: string,
  submissionId: string,
  buffer: Buffer,
): Promise<string> {
  const filename = `${submissionId}_annotated.jpg`;
  const fullPath = path.join(outputDir, filename);
  await fs.writeFile(fullPath, buffer);
  return filename;
}

export function normalizeOptionList(optionsCount: number): string[] {
  return OPTION_LABELS.slice(0, Math.max(2, Math.min(5, optionsCount)));
}
