import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import TranslationWait from '../TranslationWait';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it('says what is being done and for how long, and never a made-up percentage', () => {
  const { container, rerender } = render(<TranslationWait stage="names" />);
  expect(container.querySelector("[aria-live]")).toHaveTextContent('ขั้นที่ 1 จาก 2');
  act(() => void vi.advanceTimersByTime(65_000));
  rerender(<TranslationWait stage="ai" />);
  expect(container.querySelector("[aria-live]")).toHaveTextContent('ขั้นที่ 2 จาก 2');
  expect(container).toHaveTextContent('ผ่านไป 1:05 นาที');
  expect(container).not.toHaveTextContent('%');
});

it('says so when it takes longer than usual', () => {
  const { container } = render(<TranslationWait stage="ai" />);
  expect(container).not.toHaveTextContent('นานกว่าปกติ');
  act(() => void vi.advanceTimersByTime(121_000));
  expect(container).toHaveTextContent('นานกว่าปกติ แต่ยังทำงานอยู่');
});
