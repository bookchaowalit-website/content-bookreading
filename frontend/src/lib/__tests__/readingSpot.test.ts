import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chapterProgress, distanceToPlace, fromPosition, keepSpot, keptSpot, placeInText, positionLabel, toPosition } from '../readingSpot';

// A page of texts whose paragraphs are `height` tall, with the window scrolled down by `scrolled`
let scrolled = 0;
function page(...texts: { paragraphs: number; height: number; top?: number }[]): HTMLElement {
  const root = document.createElement('div');
  const box = (el: Element, top: number, height: number) => {
    el.getBoundingClientRect = () => ({ top: top - scrolled, bottom: top + height - scrolled, height }) as DOMRect;
  };
  let end = 0;
  for (const { paragraphs, height, top = 0 } of texts) {
    const text = document.createElement('div');
    text.className = 'novel-content';
    for (let i = 0; i < paragraphs; i++) {
      const p = document.createElement('p');
      box(p, top + i * height, height);
      text.append(p);
    }
    end = Math.max(end, top + paragraphs * height);
    root.append(text);
  }
  box(root, 0, end);
  return root;
}

beforeEach(() => {
  scrolled = 0;
  window.innerHeight = 800;
});
afterEach(() => localStorage.clear());

describe('the place in the text', () => {
  it('is found again after the letters became larger', () => {
    scrolled = 1250; // The line at 100 is in the middle of paragraph 13 of 100
    const spot = placeInText(page({ paragraphs: 100, height: 100 }), 100)!;
    expect(spot).toEqual({ at: 0.135, block: 0 });
    scrolled = 0;
    const larger = page({ paragraphs: 100, height: 300 });
    scrolled = distanceToPlace(larger, spot, 100)!;
    expect(scrolled).toBe(13 * 300 + 150 - 100);
    expect(placeInText(larger, 100)!.at).toBeCloseTo(0.135);
  });

  it('is 0 before the text, 1 after it, and unknown without one', () => {
    const text = page({ paragraphs: 10, height: 100 });
    scrolled = -300;
    expect(placeInText(text, 100)).toEqual({ at: 0, block: 0 });
    scrolled = 5000;
    expect(placeInText(text, 100)).toEqual({ at: 1, block: 0 });
    expect(placeInText(page({ paragraphs: 0, height: 0 }), 100)).toBeUndefined();
    expect(distanceToPlace(page(), { at: 0.5, block: 0 }, 100)).toBeUndefined();
  });

  it('knows the second text when the translation is under the original', () => {
    scrolled = 1400;
    const both = page({ paragraphs: 10, height: 100 }, { paragraphs: 10, height: 100, top: 1000 });
    const spot = placeInText(both, 100)!;
    expect(spot).toEqual({ at: 0.5, block: 1 });
    expect(distanceToPlace(both, spot, 100)).toBe(0);
    // Only one text now: the same place in that one
    expect(distanceToPlace(page({ paragraphs: 10, height: 100 }), spot, 100)).toBe(500 - 1400 - 100);
  });
});

it('goes from 0 at the first line to 100 when the last line is on the screen', () => {
  const text = page({ paragraphs: 50, height: 100 });
  scrolled = -100; // The first line is at the reading line
  expect(chapterProgress(text, 100)).toBe(0);
  scrolled = 5000 - 800;
  expect(chapterProgress(text, 100)).toBe(100);
  scrolled = (5000 - 800 - 100) / 2;
  expect(chapterProgress(text, 100)).toBeGreaterThan(45);
  scrolled = 0;
  expect(chapterProgress(page({ paragraphs: 2, height: 100 }), 100)).toBe(100); // All of it fits
  expect(chapterProgress(page(), 100)).toBe(0);
});

it('keeps one spot per novel and reader', () => {
  keepSpot('n', { chapter: 5, at: 0.4, block: 0 });
  expect(keptSpot('n')).toEqual({ chapter: 5, at: 0.4, block: 0 });
  expect(keptSpot('other')).toBeUndefined();
  localStorage.setItem('user', JSON.stringify({ id: 'u2' }));
  expect(keptSpot('n')).toBeUndefined();
  localStorage.setItem('spot_n_u2', '{broken');
  expect(keptSpot('n')).toBeUndefined();
});

it('does not fail when the browser has no room', () => {
  vi.stubGlobal('localStorage', {
    getItem: () => null,
    setItem: () => {
      throw new Error('QuotaExceededError');
    },
  });
  expect(() => keepSpot('n', { chapter: 1, at: 0, block: 0 })).not.toThrow();
  vi.unstubAllGlobals();
});

it('stores a bookmark as a whole number, finer than a paragraph', () => {
  expect(toPosition(0.12345)).toBe(1235);
  expect(fromPosition(1235)).toBeCloseTo(0.1235);
  expect(positionLabel(0)).toBe('ต้นบท');
  expect(positionLabel(4210)).toBe('ราว 42% ของบท');
});
