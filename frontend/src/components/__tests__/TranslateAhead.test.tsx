import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ get: vi.fn(), start: vi.fn(), pause: vi.fn(), account: vi.fn() }));
vi.mock('@/lib/api', async () => ({
  ...(await vi.importActual<typeof import('@/lib/api')>('@/lib/api')),
  translationQueueApi: { get: mocks.get, start: mocks.start, pause: mocks.pause },
}));
vi.mock('@/lib/aiKeys', () => ({ accountKeysApi: { list: mocks.account } }));

import TranslateAhead from '../TranslateAhead';
import type { Novel } from '@/lib/api';

const novel = { id: 'n1', title: 'เรื่องทดสอบ', original_title: '测试', author: 'ผู้แต่ง' } as Novel;
const idle = { queue: null, next_chapter: 1959, remaining: 242, allowance: 31_460_000 };
const queue = { from_chapter: 1959, status: 'running', reason: '', translated: 3, tokens_used: 1, max_tokens: 2 };
const at = (change: object) => ({ queue: { ...queue, ...change }, next_chapter: 1962, remaining: 239, allowance: 1 });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.account.mockResolvedValue({ openai: 'example' });
  mocks.start.mockResolvedValue(undefined);
  mocks.pause.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('starts from the first chapter without a translation, with what the reading room would send', async () => {
  mocks.get.mockResolvedValue(idle);
  render(<TranslateAhead novel={novel} readAt={1958} />);
  expect(await screen.findByRole('status')).toHaveTextContent('บทที่ 1959 เป็นต้นไป 242 บท');
  expect(screen.getByRole('status')).toHaveTextContent('ไม่เกิน 31.5 ล้านโทเคน');
  expect(mocks.get).toHaveBeenCalledWith('n1', 1958);
  mocks.get.mockResolvedValue(at({}));
  fireEvent.click(screen.getByRole('button', { name: 'เริ่มแปล' }));
  await screen.findByRole('button', { name: 'หยุดแปล' });
  expect(mocks.start).toHaveBeenCalledWith('n1', 1959, {
    novel_title: '测试', novel_title_th: 'เรื่องทดสอบ', author: 'ผู้แต่ง',
    genre: 'fantasy', tone: 'dark', pronoun_style: 'traditional', provider: 'openai',
  });
  expect(screen.getByRole('status')).toHaveTextContent('กำลังแปลบทที่ 1962 • แปลแล้ว 3 บท เหลือ 239 บท');
});

it('counts again from the chapter that was typed', async () => {
  mocks.get.mockResolvedValue(idle);
  render(<TranslateAhead novel={novel} readAt={1} />);
  fireEvent.change(await screen.findByLabelText('เริ่มตั้งแต่บทที่'), { target: { value: '2000' } });
  await waitFor(() => expect(mocks.get).toHaveBeenLastCalledWith('n1', 2000));
  fireEvent.change(screen.getByLabelText('เริ่มตั้งแต่บทที่'), { target: { value: '' } });
  expect(screen.getByRole('button', { name: 'เริ่มแปล' })).toBeDisabled();
});

it('looks again by itself while the queue runs, and can stop it', async () => {
  vi.useFakeTimers();
  mocks.get.mockResolvedValue(at({ reason: 'TIMEOUT' }));
  render(<TranslateAhead novel={novel} readAt={1} />);
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(screen.getByText(/ระบบจะลองใหม่เอง/)).toBeTruthy();
  const calls = mocks.get.mock.calls.length;
  await act(() => vi.advanceTimersByTimeAsync(30_000));
  expect(mocks.get.mock.calls.length).toBe(calls + 1);
  mocks.get.mockResolvedValue(at({ status: 'paused', reason: 'ASKED' }));
  fireEvent.click(screen.getByRole('button', { name: 'หยุดแปล' }));
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(mocks.pause).toHaveBeenCalledWith('n1');
  expect(screen.getByText(/หยุดไว้ตามที่สั่ง/)).toBeTruthy();
});

it('says why it stopped, and goes on with the same range', async () => {
  mocks.get.mockResolvedValue(at({ status: 'paused', reason: 'QUOTA_EXCEEDED' }));
  render(<TranslateAhead novel={novel} readAt={1} />);
  await screen.findByText(/เครดิตของ API Key หมด/);
  mocks.start.mockRejectedValue({ code: 'ERR_BAD_REQUEST', response: { status: 400, data: { error: 'API_KEY_MISSING' } } });
  await waitFor(() => expect(screen.getByRole('button', { name: 'แปลต่อ' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'แปลต่อ' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('ยังไม่ได้ตั้งค่า API Key');
  expect(mocks.start).toHaveBeenCalledWith('n1', 1959, expect.anything());
});

it('can go on after a chapter that never works', async () => {
  mocks.get.mockResolvedValue(at({ status: 'paused', reason: 'CONTENT_EMPTY' }));
  render(<TranslateAhead novel={novel} readAt={1} />);
  fireEvent.change(await screen.findByLabelText('แปลต่อตั้งแต่บทที่'), { target: { value: '1963' } });
  expect(screen.getByRole('button', { name: 'แปลต่อ' })).toBeDisabled(); // Until the server has counted from there
  mocks.get.mockResolvedValue({ ...at({ status: 'paused', reason: 'CONTENT_EMPTY' }), next_chapter: 1963 });
  await waitFor(() => expect(screen.getByRole('button', { name: 'แปลต่อ' })).toBeEnabled());
  mocks.get.mockResolvedValue({ ...at({ from_chapter: 1963 }), next_chapter: 1963 });
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'แปลต่อ' })));
  await waitFor(() => expect(mocks.start).toHaveBeenCalled());
  expect(mocks.get).toHaveBeenCalledWith('n1', 1963);
});

it('shows nothing when the queue cannot be read', async () => {
  mocks.get.mockRejectedValue(new Error('offline'));
  const { container } = render(<TranslateAhead novel={novel} readAt={1} />);
  await waitFor(() => expect(mocks.get).toHaveBeenCalled());
  expect(container).toBeEmptyDOMElement();
});
