/**
 * Opening a novel without naming a chapter goes on from the last one read, never from the first over it, and the
 * address follows the open chapter so that loading the page again stays there.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({ place: vi.fn(), save: vi.fn(), listChapters: vi.fn() }));

vi.mock('next/navigation', async () => {
  const { useSyncExternalStore } = await import('react');
  // As in Next: the address that the page writes itself comes back through this hook
  const subscribe = (changed: () => void) => {
    const timer = setInterval(changed, 5);
    return () => clearInterval(timer);
  };
  return {
    useSearchParams: () => new URLSearchParams(useSyncExternalStore(subscribe, () => window.location.search)),
    useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
    usePathname: () => '/app/reader',
  };
});
vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return {
    ...actual,
    default: { get: vi.fn().mockRejectedValue(new Error('offline')), post: vi.fn().mockRejectedValue(new Error('offline')) },
    novelApi: { ...actual.novelApi, getNovel: vi.fn().mockResolvedValue({ id: 'against-the-gods', title: 'นิยายทดสอบ' }) },
    chapterApi: {
      ...actual.chapterApi,
      listChapters: mocks.listChapters,
      getChapterByNumber: vi.fn(async (_: string, number: number) => row(number)),
    },
    aiApi: {
      ...actual.aiApi,
      scrapeNovel: vi.fn().mockRejectedValue(new Error('offline')),
      fetchChapterContent: vi.fn().mockRejectedValue(new Error('offline')),
    },
    libraryApi: { ...actual.libraryApi, add: vi.fn().mockResolvedValue(undefined) },
    myTranslationApi: { get: vi.fn().mockResolvedValue(null), save: vi.fn() },
  };
});

vi.mock('@/lib/new-api', async () => ({
  ...(await vi.importActual<typeof import('@/lib/new-api')>('@/lib/new-api')),
  getNovelProgress: mocks.place,
  saveReadingProgress: mocks.save,
  getUserBookmarks: vi.fn().mockResolvedValue({ data: [] }),
}));

import ReaderPage from '../page';
import { keepPlace, placeSaved } from '@/lib/readingPlace';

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
const savedChapters = () => mocks.save.mock.calls.map(([body]) => body.chapter_number);
const signIn = () => localStorage.setItem('user', JSON.stringify({ id: 'u1' }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.save.mockResolvedValue({ data: null });
  mocks.listChapters.mockResolvedValue({ chapters: Array.from({ length: 20 }, (_, i) => row(i + 1)), total: 20, offset: 0 });
  window.history.replaceState(null, '', '/app/reader?novel=against-the-gods');
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});

it('goes on from the last chapter read, and never saves the first one over it', async () => {
  signIn();
  mocks.place.mockResolvedValue({ data: { chapter_number: 7 } });
  render(<ReaderPage />);
  await screen.findByText('正文7。');
  await waitFor(() => expect(savedChapters()).toContain(7), { timeout: 10000 }); // The tracker loads on its own
  expect(savedChapters()).not.toContain(1);
}, 15000);

it('puts the open chapter into the address without loading the novel again', async () => {
  signIn();
  mocks.place.mockResolvedValue({ data: { chapter_number: 7 } });
  render(<ReaderPage />);
  await screen.findByText('正文7。');
  fireEvent.click(screen.getAllByRole('button', { name: /บทถัดไป/ })[0]);
  await screen.findByText('正文8。');
  await waitFor(() => expect(window.location.search).toContain('chapter=8'));
  await new Promise(done => setTimeout(done, 50));
  expect(screen.getByText('正文8。')).toBeTruthy();
  expect(mocks.listChapters).toHaveBeenCalledTimes(1);
});

it('opens another chapter when the address names one', async () => {
  signIn();
  mocks.place.mockResolvedValue({ data: { chapter_number: 7 } });
  render(<ReaderPage />);
  await screen.findByText('正文7。');
  await waitFor(() => expect(window.location.search).toContain('chapter=7'));
  window.history.pushState(null, '', '/app/reader?novel=against-the-gods&chapter=3');
  await screen.findByText('正文3。');
});

it('starts a new novel at its first chapter', async () => {
  signIn();
  mocks.place.mockResolvedValue({ data: null });
  render(<ReaderPage />);
  await screen.findByText('正文1。');
});

it('does not open the first chapter when the place could not be read', async () => {
  signIn();
  mocks.place.mockRejectedValue(new Error('offline'));
  render(<ReaderPage />);
  await screen.findByText(/โหลดนิยายไม่สำเร็จ/);
  expect(savedChapters()).toEqual([]);
});

it.each([
  ['when the account has none', null, '正文9。'],
  ['not over a kept place', { chapter_number: 7 }, '正文7。'],
])("uses the library's chapter %s", async (_, data, text) => {
  signIn();
  window.history.replaceState(null, '', '/app/reader?novel=against-the-gods&from=9');
  mocks.place.mockResolvedValue({ data });
  render(<ReaderPage />);
  await screen.findByText(text);
  await waitFor(() => expect(window.location.search).toContain('chapter='));
  expect(window.location.search).not.toContain('from=');
});

it('asks to sign in again when the session ended, and keeps no first chapter', async () => {
  signIn();
  mocks.place.mockRejectedValue({ response: { status: 401 } });
  render(<ReaderPage />);
  await screen.findByText(/การเข้าสู่ระบบหมดอายุ/);
  expect(localStorage.getItem('progress_against-the-gods_u1')).toBeNull();
});

it('keeps the place in the browser for a reader who is not signed in', async () => {
  localStorage.setItem('progress_against-the-gods', JSON.stringify({ chapterNumber: 5 }));
  mocks.place.mockResolvedValue({ data: null });
  render(<ReaderPage />);
  await screen.findByText('正文5。');
});

it.each([
  ['their own', '_u1', '正文5。'],
  ["not another reader's", '_u2', '正文1。'],
  ['not one without a name', '', '正文1。'],
])('takes the place in this browser when the account has none: %s', async (_, owner, text) => {
  signIn();
  localStorage.setItem(`progress_against-the-gods${owner}`, JSON.stringify({ chapterNumber: 5 }));
  mocks.place.mockResolvedValue({ data: null });
  render(<ReaderPage />);
  await screen.findByText(text);
});

it.each([
  ['newer than the account has', '2026-01-02T00:00:00Z', '正文8。'],
  ['older than the account has', '2026-01-04T00:00:00Z', '正文7。'],
])('uses a place whose save did not get through only when it is %s', async (_, savedAt, text) => {
  signIn();
  localStorage.setItem('progress_against-the-gods_u1', JSON.stringify({ chapterNumber: 8, lastRead: Date.parse('2026-01-03T00:00:00Z') }));
  mocks.place.mockResolvedValue({ data: { chapter_number: 7, last_read_at: savedAt } });
  render(<ReaderPage />);
  await screen.findByText(text);
});

it('drops the place in this browser once the account has it', async () => {
  signIn();
  mocks.place.mockResolvedValue({ data: { chapter_number: 7 } });
  render(<ReaderPage />);
  await screen.findByText('正文7。');
  await waitFor(() => expect(savedChapters()).toContain(7), { timeout: 10000 });
  await waitFor(() => expect(localStorage.getItem('progress_against-the-gods_u1')).toBeNull());
}, 15000);

it("drops the library's chapter of one reader for the next one", () => {
  signIn();
  window.history.replaceState(null, '', '/app/reader?novel=against-the-gods&from=9');
  mocks.place.mockReturnValue(new Promise(() => {}));
  render(<ReaderPage />);
  localStorage.setItem('user', JSON.stringify({ id: 'u2' }));
  window.dispatchEvent(new Event('storage'));
  expect(window.location.search).toBe('?novel=against-the-gods');
});

it("does not open or save one reader's chapter for the next one", async () => {
  signIn();
  mocks.place.mockResolvedValue({ data: { chapter_number: 7 } });
  render(<ReaderPage />);
  await screen.findByText('正文7。');
  await waitFor(() => expect(savedChapters()).toContain(7), { timeout: 10000 });
  mocks.save.mockClear();
  localStorage.setItem('user', JSON.stringify({ id: 'u2' }));
  window.dispatchEvent(new Event('storage'));
  expect(window.location.search).not.toContain('chapter=');
  cleanup(); // Leaving a chapter saves it
  await new Promise(done => setTimeout(done, 50));
  expect(mocks.save).not.toHaveBeenCalled();
}, 15000);

it('tries the next chapter again when that one failed', async () => {
  signIn();
  mocks.place.mockResolvedValue({ data: { chapter_number: 7 } });
  const chapters = Array.from({ length: 20 }, (_, i) => (i === 7 ? { ...row(8), original_content: '' } : row(i + 1)));
  mocks.listChapters.mockResolvedValueOnce({ chapters, total: 20, offset: 0 });
  render(<ReaderPage />);
  await screen.findByText('正文7。');
  fireEvent.click(screen.getAllByRole('button', { name: /บทถัดไป/ })[0]);
  await screen.findByText(/โหลดบทนี้ไม่สำเร็จ/);
  fireEvent.click(screen.getByRole('button', { name: 'ลองอีกครั้ง' }));
  await screen.findByText('正文8。');
});

it.each([
  ["another reader's", 'u2', { chapter_number: 7 }, '正文7。'],
  ["another reader's, new to this one", 'u2', null, '正文1。'],
  ['their own', 'u1', { chapter_number: 7 }, '正文3。'],
  ['from before signing in, new to the account', '', null, '正文3。'],
])('goes back to an address that is %s', async (_, placeOf, data, text) => {
  signIn();
  window.history.replaceState({ placeOf }, '', '/app/reader?novel=against-the-gods&chapter=3');
  mocks.place.mockResolvedValue({ data });
  render(<ReaderPage />);
  await screen.findByText(text);
});

it('keeps the newer place in this browser when an older save arrives late', () => {
  signIn();
  keepPlace('n', 8);
  localStorage.setItem('progress_n_u1', JSON.stringify({ chapterNumber: 8, lastRead: 1 }));
  placeSaved('u1', 'n', 7);
  const kept = JSON.parse(localStorage.getItem('progress_n_u1')!);
  expect(kept.chapterNumber).toBe(8);
  expect(kept.lastRead).toBeGreaterThan(1);
  placeSaved('u1', 'n', 8);
  expect(localStorage.getItem('progress_n_u1')).toBeNull();
});

it('does not fail when the browser has no room', () => {
  const full = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
    throw new Error('QuotaExceededError');
  });
  expect(() => keepPlace('n', 8)).not.toThrow();
  full.mockRestore();
});

it('tries the turn again when the list before did not load', async () => {
  signIn();
  mocks.place.mockResolvedValue({ data: { chapter_number: 105 } });
  mocks.listChapters
    .mockResolvedValueOnce({ chapters: [row(105)], total: 101, offset: 100 })
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ chapters: [row(101), row(102)], total: 101, offset: 98 });
  render(<ReaderPage />);
  await screen.findByText('正文105。');
  fireEvent.click(screen.getAllByRole('button', { name: /บทก่อน/ })[0]);
  await screen.findByText(/โหลดบทนี้ไม่สำเร็จ/);
  fireEvent.click(screen.getByRole('button', { name: 'ลองอีกครั้ง' }));
  await screen.findByText('正文102。');
  expect(screen.queryByText(/โหลดบทนี้ไม่สำเร็จ/)).toBeNull();
});

it('tries the same chapter again after a failed load', async () => {
  signIn();
  mocks.place.mockResolvedValue({ data: { chapter_number: 7 } });
  mocks.listChapters.mockRejectedValueOnce(new Error('offline'));
  render(<ReaderPage />);
  await screen.findByText(/ดึงนิยายจากเว็บต้นทางไม่สำเร็จ/);
  expect(localStorage.getItem('progress_against-the-gods_u1')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /ลองใหม่|ลองอีกครั้ง/ }));
  await screen.findByText('正文7。');
});

it('opens a prologue numbered 0', async () => {
  signIn();
  mocks.place.mockResolvedValue({ data: { chapter_number: 0 } });
  mocks.listChapters.mockResolvedValue({ chapters: [row(0), row(1)], total: 2, offset: 0 });
  render(<ReaderPage />);
  await screen.findByText('正文0。');
  await waitFor(() => expect(window.location.search).toContain('chapter=0'));
});

it('does not let a slow chapter replace the one asked for after it', async () => {
  signIn();
  mocks.place.mockResolvedValue({ data: { chapter_number: 7 } });
  const page = await mocks.listChapters();
  mocks.listChapters.mockClear();
  let arrive = (_: object) => {};
  mocks.listChapters.mockReturnValueOnce(new Promise(done => (arrive = done)));
  render(<ReaderPage />);
  await waitFor(() => expect(mocks.listChapters).toHaveBeenCalledTimes(1));
  window.history.pushState(null, '', '/app/reader?novel=against-the-gods&chapter=3');
  await screen.findByText('正文3。');
  arrive(page);
  await new Promise(done => setTimeout(done, 50));
  expect(screen.getByText('正文3。')).toBeTruthy();
  expect(window.location.search).toContain('chapter=3');
});
