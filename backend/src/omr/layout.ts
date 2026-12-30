/**
 * Shared deterministic coordinate system for both OMR PDF generation and OMR scanning.
 *
 * Canonical warp space is [0..WARP_WIDTH] x [0..WARP_HEIGHT] whose four corners
 * correspond directly to the centers of the four corner fiducial targets on A4.
 */

export const A4_WIDTH_PT = 595.28;
export const A4_HEIGHT_PT = 841.89;
export const MARGIN_X_PT = 38;
export const MARGIN_Y_PT = 38;
export const INNER_WIDTH_PT = A4_WIDTH_PT - 2 * MARGIN_X_PT; // 519.28
export const INNER_HEIGHT_PT = A4_HEIGHT_PT - 2 * MARGIN_Y_PT; // 765.89

export const WARP_WIDTH = 1000;
export const WARP_HEIGHT = 1475; // matches INNER_HEIGHT_PT / INNER_WIDTH_PT (~1.4749)

export const OPTION_LABELS = ['A', 'B', 'C', 'D', 'E'] as const;
export const ROLL_DIGITS_COUNT = 4;

export interface BubbleCoord {
  option: string;
  cx: number; // canonical [0..WARP_WIDTH]
  cy: number; // canonical [0..WARP_HEIGHT]
  r: number;  // canonical radius
}

export interface QuestionRowLayout {
  questionNumber: number;
  labelX: number;
  labelY: number;
  bubbles: BubbleCoord[];
}

export interface RollDigitRowLayout {
  digitIndex: number; // 0..3
  labelY: number;
  bubbles: BubbleCoord[]; // option '0'..'9'
}

export interface OmrSheetLayout {
  questionCount: number;
  optionsCount: number;
  columns: number;
  rowsPerCol: number;
  qrBox: { x: number; y: number; size: number };
  rollBox: { x: number; y: number; width: number; height: number };
  rollRows: RollDigitRowLayout[];
  headerDividerY: number;
  optionHeaderY: number;
  rows: QuestionRowLayout[];
}

export function toPdfX(cx: number): number {
  return MARGIN_X_PT + (cx / WARP_WIDTH) * INNER_WIDTH_PT;
}

export function toPdfY(cy: number): number {
  return MARGIN_Y_PT + (cy / WARP_HEIGHT) * INNER_HEIGHT_PT;
}

export function toPdfLen(len: number): number {
  return (len / WARP_WIDTH) * INNER_WIDTH_PT;
}

export function computeOmrLayout(questionCount: number, optionsCount = 4): OmrSheetLayout {
  const safeCount = Math.max(1, Math.min(100, questionCount));
  const safeOpts = Math.max(2, Math.min(5, optionsCount));

  const columns =
    safeCount <= 25 ? 1 :
    safeCount <= 50 ? 2 :
    safeCount <= 75 ? 3 : 4;

  const rowsPerCol = Math.ceil(safeCount / columns);

  // 4-digit Roll Number Bubble Grid (4 rows x 10 digits)
  const rollBox = { x: 40, y: 215, width: 530, height: 175 };
  const rollRows: RollDigitRowLayout[] = [];
  const rollFirstX = 148;
  const rollStepX = 42.5;
  const rollFirstY = 264;
  const rollStepY = 34;

  for (let d = 0; d < ROLL_DIGITS_COUNT; d++) {
    const cy = rollFirstY + d * rollStepY;
    const bubbles: BubbleCoord[] = [];
    for (let digit = 0; digit <= 9; digit++) {
      bubbles.push({
        option: String(digit),
        cx: rollFirstX + digit * rollStepX,
        cy,
        r: 11.5,
      });
    }
    rollRows.push({ digitIndex: d, labelY: cy, bubbles });
  }

  const headerDividerY = 406;
  const optionHeaderY = 422;

  const gridLeft = 40;
  const gridRight = 960;
  const gridTop = 448;
  const gridBottom = 1425;

  const colGap = columns > 1 ? 22 : 0;
  const totalGridW = gridRight - gridLeft;
  const colW = (totalGridW - colGap * (columns - 1)) / columns;

  const maxRowPitch = (gridBottom - gridTop) / Math.max(rowsPerCol, 1);
  const rowPitch = Math.min(42, maxRowPitch);
  const bubbleR = columns <= 2 ? 12.2 : 10.8;

  const rows: QuestionRowLayout[] = [];
  for (let i = 0; i < safeCount; i++) {
    const colIdx = Math.floor(i / rowsPerCol);
    const rowIdx = i % rowsPerCol;
    const colX = gridLeft + colIdx * (colW + colGap);
    const cy = gridTop + rowIdx * rowPitch + rowPitch * 0.5;

    const labelWidth = columns <= 2 ? 62 : 46;
    const usableBubbleW = Math.min(colW - labelWidth, safeOpts * 44);
    const bubbleStep = usableBubbleW / safeOpts;
    const firstBubbleX = colX + labelWidth + bubbleStep * 0.5;

    const bubbles: BubbleCoord[] = [];
    for (let o = 0; o < safeOpts; o++) {
      bubbles.push({
        option: OPTION_LABELS[o],
        cx: firstBubbleX + o * bubbleStep,
        cy,
        r: bubbleR,
      });
    }

    rows.push({
      questionNumber: i + 1,
      labelX: colX + 6,
      labelY: cy,
      bubbles,
    });
  }

  return {
    questionCount: safeCount,
    optionsCount: safeOpts,
    columns,
    rowsPerCol,
    qrBox: { x: 765, y: 32, size: 138 },
    rollBox,
    rollRows,
    headerDividerY,
    optionHeaderY,
    rows,
  };
}
