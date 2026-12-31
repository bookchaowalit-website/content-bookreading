import { currentUserId } from '@/lib/session';

/**
 * Where in a chapter the reader is, measured in paragraphs and not in pixels: the same place for every font size,
 * text width and screen, and nearly the same in the original and the translation.
 */
export interface Spot {
  chapter: number;
  at: number; // 0 at the first paragraph, 1 after the last one
  block: number; // Which text, when the original and the translation are both on the page
}

const texts = (root: Element) =>
  [...root.querySelectorAll('.novel-content')].map(text => [...text.querySelectorAll('p')]).filter(p => p.length > 0);

/** The place in the text that is at this height of the window. Undefined while there is no text. */
export function placeInText(root: Element, line: number): Pick<Spot, 'at' | 'block'> | undefined {
  const blocks = texts(root);
  if (blocks.length === 0) return undefined;
  const found = blocks.findIndex(paragraphs => paragraphs[paragraphs.length - 1].getBoundingClientRect().bottom > line);
  const block = found < 0 ? blocks.length - 1 : found;
  const paragraphs = blocks[block];
  const index = paragraphs.findIndex(p => p.getBoundingClientRect().bottom > line);
  if (index < 0) return { at: 1, block };
  const { top, height } = paragraphs[index].getBoundingClientRect();
  const within = height > 0 ? Math.min(1, Math.max(0, (line - top) / height)) : 0;
  return { at: (index + within) / paragraphs.length, block };
}

/** How far the window has to scroll to bring a place to this height. Undefined while there is no text. */
export function distanceToPlace(root: Element, { at, block }: Pick<Spot, 'at' | 'block'>, line: number): number | undefined {
  const blocks = texts(root);
  if (blocks.length === 0) return undefined;
  const paragraphs = blocks[block] ?? blocks[0];
  const exact = Math.min(1, Math.max(0, at)) * paragraphs.length;
  const index = Math.min(paragraphs.length - 1, Math.floor(exact));
  const { top, height } = paragraphs[index].getBoundingClientRect();
  return top + height * (exact - index) - line;
}

/** How much of the chapter has been on the screen: 0 at its start, 100 when its last line is visible. */
export function chapterProgress(root: Element, line: number): number {
  const { top, bottom, height } = root.getBoundingClientRect();
  if (height <= 0) return 0;
  const hidden = height - (window.innerHeight - line); // What does not fit on one screen
  if (hidden <= 0) return bottom <= window.innerHeight ? 100 : 0;
  return Math.round(Math.min(1, Math.max(0, (line - top) / hidden)) * 100);
}

// One spot per novel and reader, in this browser. The chapter itself is kept by the account (readingPlace.ts).
const key = (novelId: string) => `spot_${novelId}_${currentUserId() ?? ''}`;

export function keepSpot(novelId: string, spot: Spot): void {
  try {
    localStorage.setItem(key(novelId), JSON.stringify(spot));
  } catch {
    // No room: the chapter still opens, at its start
  }
}

export function keptSpot(novelId: string): Spot | undefined {
  try {
    const spot = JSON.parse(localStorage.getItem(key(novelId)) || 'null');
    return typeof spot?.chapter === 'number' && typeof spot.at === 'number' ? { block: 0, ...spot } : undefined;
  } catch {
    return undefined;
  }
}

/** Bookmarks hold a whole number: ten-thousandths of the chapter. */
export const toPosition = (at: number) => Math.round(at * 10000);
export const fromPosition = (position: number) => position / 10000;
export const positionLabel = (position: number) => (position > 0 ? `ราว ${Math.round(position / 100)}% ของบท` : 'ต้นบท');
