import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const save = vi.fn();
vi.mock('@/hooks/useReadingProgress', () => ({
  // A new function on every render, as the real hook gives
  useCurrentReadingSession: () => ({ currentProgress: null, saveCurrentProgress: async (...args: unknown[]) => save(...args) }),
}));

import ReadingProgressTracker from '../ReadingProgressTracker';

const at = (chapter: number, scroll: number) => (
  <ReadingProgressTracker novelId="n" chapterNumber={chapter} totalChapters={2} scrollProgress={scroll} />
);

describe('ReadingProgressTracker', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    save.mockReset();
  });
  afterEach(() => vi.useRealTimers());

  it('saves on opening, then every 30 seconds only when the place changed, not on every scroll', async () => {
    const { rerender, unmount } = render(at(1, 0));
    expect(save.mock.calls).toEqual([[1, 0]]);
    for (let scroll = 1; scroll <= 50; scroll++) rerender(at(1, scroll));
    expect(save).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(save.mock.calls[1]).toEqual([1, 25]);
    await act(() => vi.advanceTimersByTimeAsync(90_000));
    expect(save).toHaveBeenCalledTimes(2);
    rerender(at(2, 0));
    expect(save.mock.calls[2]).toEqual([2, 50]);
    unmount();
    expect(save).toHaveBeenCalledTimes(3);
  });
});
