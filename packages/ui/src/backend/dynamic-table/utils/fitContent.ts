import type { ColumnDef } from '../types/index';

/**
 * `ColumnDef.fitContent` (0.14.63, GEPARD-1129 B8) — a column as wide as its longest text, between a floor and a cap.
 *
 * Measured from the VALUES, never from the painted cells: the answer is the same for a row scrolled out of sight, and
 * widening the column cannot change what the next pass measures (see `badgeAutoFit.ts` for what that cost once).
 */
export const FIT_CONTENT_MIN = 80;
export const FIT_CONTENT_MAX = 360;
/** A cell's sides and line around its text, and 2 px so that a text measured to the pixel is never cut. */
export const FIT_CONTENT_PADDING = 18;

export function fitContentRange(column: Pick<ColumnDef, 'fitContent'>): { min: number; max: number } | null {
  if (!column.fitContent) return null;
  const { min = FIT_CONTENT_MIN, max = FIT_CONTENT_MAX } = column.fitContent === true ? {} : column.fitContent;
  return { min, max: Math.max(min, max) };
}

/** The width for these texts; `measure` gives one line's width in px. */
export function fitContentWidth(texts: Iterable<unknown>, range: { min: number; max: number }, measure: (line: string) => number): number {
  let widest = 0;
  const seen = new Set<string>();
  for (const text of texts) {
    if (text === null || text === undefined || text === '') continue;
    for (const line of String(text).split('\n')) {
      if (seen.has(line)) continue;
      seen.add(line);
      widest = Math.max(widest, measure(line));
      if (widest + FIT_CONTENT_PADDING >= range.max) return range.max;
    }
  }
  return widest === 0 ? range.min : Math.min(range.max, Math.max(range.min, Math.ceil(widest) + FIT_CONTENT_PADDING));
}

let canvas: HTMLCanvasElement | null = null;
/** Measures a line in the font a cell of this table is drawn with. Without a canvas (tests), 7 px a character. */
export function textMeasurer(cell: Element | null): (line: string) => number {
  let context: CanvasRenderingContext2D | null = null;
  try {
    canvas ??= document.createElement('canvas');
    context = canvas.getContext('2d');
  } catch {
    context = null;
  }
  if (!context || !cell) return (line) => line.length * 7;
  const { fontStyle, fontWeight, fontSize, fontFamily, letterSpacing } = getComputedStyle(cell);
  const spacing = Number.parseFloat(letterSpacing) || 0;
  const drawn = context;
  drawn.font = `${fontStyle} ${fontWeight} ${fontSize} ${fontFamily}`;
  return (line) => drawn.measureText(line).width + spacing * line.length;
}
