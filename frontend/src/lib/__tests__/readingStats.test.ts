import { describe, expect, it } from 'vitest';
import { parsePageJump } from '../readingStats';

// An empty or non-numeric jump box used to navigate to page NaN, which sent
// offset=NaN to the API and fell through to re-scraping the novel.
describe('parsePageJump', () => {
  it('accepts whole numbers inside the range', () => {
    expect(parsePageJump('1', 10)).toBe(1);
    expect(parsePageJump(' 10 ', 10)).toBe(10);
  });

  it('rejects empty, non-numeric, fractional and out-of-range input', () => {
    for (const raw of ['', '   ', 'abc', '2.5', '1e3', '0', '-1', '11']) {
      expect(parsePageJump(raw, 10)).toBeNull();
    }
  });
});
