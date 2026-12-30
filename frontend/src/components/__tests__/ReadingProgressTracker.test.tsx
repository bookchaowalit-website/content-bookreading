import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const save = vi.fn();
vi.mock('@/hooks/useReadingProgress', () => ({
  // A new function on every render, as the real hook gives
  useCurrentReadingSession: () => ({ currentProgress: null, saveCurrentProgress: async (...args: unknown[]) => save(...args) }),
}));

import ReadingProgressTracker from '../ReadingProgressTracker';

const at = (chapter: number, scroll: number) => (
  <ReadingProgressTracker novelId="n" chapterNumber={chapter} place={chapter} totalChapters={2} scrollProgress={scroll} />
);

describe('ReadingProgressTracker', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    save.mockReset().mockResolvedValue(true);
  });
  afterEach(() => vi.useRealTimers());

  it('saves on opening, then every 30 seconds only when the place changed, not on every scroll', async () => {
    const { rerender, unmount } = render(at(1, 0));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(save.mock.calls).toEqual([[1, 0]]);
    for (let scroll = 1; scroll <= 50; scroll++) rerender(at(1, scroll));
    expect(save).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(save.mock.calls[1]).toEqual([1, 25]);
    await act(() => vi.advanceTimersByTimeAsync(90_000));
    expect(save).toHaveBeenCalledTimes(2);
    rerender(at(2, 0));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(save.mock.calls[2]).toEqual([2, 50]);
    unmount();
    expect(save).toHaveBeenCalledTimes(3);
  });

  it('waits until the chapter has text, and never sends more than 100%', async () => {
    const chapter = (hasText: boolean) => <ReadingProgressTracker novelId="n" chapterNumber={102} place={102} totalChapters={100} hasText={hasText} />;
    const { rerender } = render(chapter(false));
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(save).not.toHaveBeenCalled();
    rerender(chapter(true));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(save.mock.calls).toEqual([[102, 100]]);
  });

  it('counts the place of the chapter, not its number, when numbers are missing', async () => {
    const { getByText } = render(<ReadingProgressTracker novelId="n" chapterNumber={120} place={71} totalChapters={100} />);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(save.mock.calls).toEqual([[120, 70]]);
    expect(getByText('บทที่ 120 (ลำดับ 71 / 100)')).toBeTruthy();
  });

  it('tries again when a save failed, and never says it was saved', async () => {
    save.mockResolvedValue(false);
    const { queryByText } = render(at(1, 10));
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(save).toHaveBeenCalledTimes(3);
    expect(queryByText('บันทึกแล้ว')).toBeNull();
    save.mockResolvedValue(true);
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(queryByText('บันทึกแล้ว')).not.toBeNull();
  });

  it('goes on when a save never answers', async () => {
    save.mockImplementationOnce(() => new Promise(() => {}));
    const { rerender } = render(at(1, 0));
    rerender(at(2, 0));
    await act(() => vi.advanceTimersByTimeAsync(16_000));
    expect(save.mock.calls.at(-1)).toEqual([2, 50]);
  });

  it('sends the end of a chapter before the start of the next', async () => {
    let release = (_: boolean) => {};
    const { rerender } = render(at(1, 0));
    await act(() => vi.advanceTimersByTimeAsync(0));
    rerender(at(1, 80));
    save.mockImplementationOnce(() => new Promise(resolve => (release = resolve)));
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    rerender(at(2, 0));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(save).toHaveBeenCalledTimes(2); // chapter 2 waits for chapter 1
    release(true);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(save.mock.calls.at(-1)).toEqual([2, 50]);
  });
});
