/**
 * Only a part of a long novel is loaded. Turning the page at the edge of that part goes on into the next one, and
 * missing chapter numbers change neither the count nor the way.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({ listChapters: vi.fn(), fetchChapterContent: vi.fn(), chapter: '100' }));

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(`novel=against-the-gods&chapter=${mocks.chapter}`),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  usePathname: () => '/app/reader',
}));
vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return {
    ...actual,
    apiClient: { get: vi.fn().mockResolvedValue({ data: { data: [] } }), post: vi.fn().mockResolvedValue({ data: {} }) },
    default: { get: vi.fn().mockRejectedValue(new Error('offline')), post: vi.fn().mockRejectedValue(new Error('offline')) },
    aiApi: { ...actual.aiApi, fetchChapterContent: mocks.fetchChapterContent },
    novelApi: { ...actual.novelApi, getNovel: vi.fn().mockResolvedValue({ id: 'n1', title: 'นิยายทดสอบ' }) },
    chapterApi: {
      ...actual.chapterApi,
      listChapters: mocks.listChapters,
      getChapterByNumber: vi.fn(async (_: string, number: number) => row(number)),
    },
  };
});

import ReaderPage from '../page';

const store = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
    clear: () => store.clear(),
  },
});

const row = (number: number) => ({ id: `c${number}`, chapter_number: number, title: '', original_title: '', source_url: `https://example.test/${number}`, original_content: `正文${number}。`, content: '', is_translated: false });

// What the server does, over these chapter numbers
function novelOf(numbers: number[]) {
  mocks.listChapters.mockImplementation(async (_: string, limit: number, offset: number, around?: number) => {
    const start = around === undefined ? offset : Math.floor(Math.min(numbers.filter(n => n < around).length, numbers.length - 1) / limit) * limit;
    return { chapters: numbers.slice(start, start + limit).map(row), total: numbers.length, offset: start };
  });
}
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const next = () => screen.getAllByRole<HTMLButtonElement>('button', { name: /บทถัดไป/ })[0];
const previous = () => screen.getAllByRole<HTMLButtonElement>('button', { name: /บทก่อน/ })[0];

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  cleanup();
  localStorage.clear();
});

it('goes on past the hundredth chapter, and back', async () => {
  mocks.chapter = '100';
  novelOf(range(1, 130));
  render(<ReaderPage />);
  await screen.findByText('正文100。');
  fireEvent.click(next());
  fireEvent.click(next()); // a second press while it loads does not skip one
  await screen.findByText('正文101。');
  expect(screen.getByText('101 / 130')).toBeTruthy();
  fireEvent.click(previous());
  await screen.findByText('正文100。');
});

it('goes back into the part before the one that was opened', async () => {
  mocks.chapter = '101';
  novelOf(range(1, 130));
  render(<ReaderPage />);
  await screen.findByText('正文101。');
  fireEvent.click(previous());
  await screen.findByText('正文100。');
  expect(screen.getByText('100 / 130')).toBeTruthy();
  fireEvent.click(next());
  await screen.findByText('正文101。');
});

it('counts places when numbers are missing, and stops at the last chapter', async () => {
  mocks.chapter = '330';
  novelOf([...range(1, 50), ...range(251, 331)]);
  render(<ReaderPage />);
  await screen.findByText('正文330。');
  expect(await screen.findByText('บทที่ 330 (ลำดับ 130 / 131)')).toBeTruthy();
  fireEvent.click(next());
  await screen.findByText('正文331。');
  await waitFor(() => expect(next().disabled).toBe(true));
  expect(previous().disabled).toBe(false);
});

it.each([250, 150])('keeps chapter %i, jumped to while the part before was still loading', async number => {
  mocks.chapter = '101';
  novelOf(range(1, 330));
  render(<ReaderPage />);
  await screen.findByText('正文101。');
  const answer = mocks.listChapters.getMockImplementation()!;
  let release = () => {};
  mocks.listChapters.mockImplementationOnce(async (...args: unknown[]) => {
    await new Promise<void>(done => (release = done));
    return answer(...args);
  });
  fireEvent.click(previous());
  fireEvent.click(screen.getByRole('button', { name: /บท 101/ }));
  const jump = screen.getByPlaceholderText('101');
  fireEvent.change(jump, { target: { value: String(number) } });
  fireEvent.keyDown(jump, { key: 'Enter' });
  await screen.findByText(`正文${number}。`);
  release();
  await new Promise(done => setTimeout(done, 50));
  expect(screen.getByText(`正文${number}。`)).toBeTruthy();
  expect(screen.getByText(`${number} / 330`)).toBeTruthy();
});

it('keeps a text that arrives late with its own chapter, and does not go back to it', async () => {
  mocks.chapter = '101';
  novelOf(range(1, 130));
  const answer = mocks.listChapters.getMockImplementation()!;
  mocks.listChapters.mockImplementation(async (...args: unknown[]) => {
    const page = await answer(...args);
    return { ...page, chapters: page.chapters.map((ch: ReturnType<typeof row>) => (ch.chapter_number === 102 ? { ...ch, original_content: '' } : ch)) };
  });
  let arrive = (_: object) => {};
  mocks.fetchChapterContent.mockReturnValue(new Promise(done => (arrive = done)));
  render(<ReaderPage />);
  await screen.findByText('正文101。');
  fireEvent.click(next()); // 102 has no text yet
  await waitFor(() => expect(mocks.fetchChapterContent).toHaveBeenCalled());
  fireEvent.click(previous()); // From 101, as 102 is not open yet
  await screen.findByText('正文100。');
  arrive({ content: '晚到的正文。' });
  await new Promise(done => setTimeout(done, 20));
  expect(screen.getByText('正文100。')).toBeTruthy();
  fireEvent.click(next());
  await screen.findByText('正文101。');
  fireEvent.click(next());
  await screen.findByText('晚到的正文。');
  expect(screen.getByText('102 / 130')).toBeTruthy();
  expect(mocks.fetchChapterContent).toHaveBeenCalledTimes(1);
});
