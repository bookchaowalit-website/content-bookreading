import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ listChapters: vi.fn(), own: vi.fn(), fetchText: vi.fn(), save: vi.fn() }));
vi.mock('@/lib/api', async () => ({
  ...(await vi.importActual<typeof import('@/lib/api')>('@/lib/api')),
  chapterApi: { listChapters: mocks.listChapters },
  myTranslationApi: { get: mocks.own },
  aiApi: { fetchChapterContent: mocks.fetchText },
}));
vi.mock('@/lib/offline-storage', async () => {
  const actual = await vi.importActual<typeof import('@/lib/offline-storage')>('@/lib/offline-storage');
  return { ...actual, offlineStorage: { saveChapter: mocks.save } };
});

import { downloadChapters } from '../offlineDownload';
import { runAround, type OfflineChapter } from '../offline-storage';

const novel = { id: 'n', title: 'เรื่อง', author: 'คน' };
const row = (n: number) => ({ id: `c${n}`, chapter_number: n, title: '', original_title: '', source_url: `s${n}`, original_content: `正文${n}`, content: '', is_translated: false }) as Record<string, unknown>;
let rows: Record<string, unknown>[];
const run = (options: Parameters<typeof downloadChapters>[1]) => {
  const result = downloadChapters(novel, options);
  return vi.runAllTimersAsync().then(() => result);
};
const saved = () => mocks.save.mock.calls.map(([ch]) => ch);

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  rows = Array.from({ length: 120 }, (_, i) => row(i + 1));
  mocks.listChapters.mockImplementation(async (_: string, limit: number, offset: number, around?: number) => {
    const start = around === undefined ? offset : Math.floor(Math.min(rows.findIndex(r => (r.chapter_number as number) >= around), rows.length - 1) / limit) * limit;
    return { chapters: rows.slice(start, start + limit), total: rows.length, offset: start };
  });
  mocks.own.mockResolvedValue(null);
  mocks.save.mockResolvedValue(undefined);
});
afterEach(() => vi.useRealTimers());

it('goes on over the pages of the list and stops at the last chapter', async () => {
  expect(await run({ from: 95, count: 10 })).toEqual({ saved: 10, failed: 0, stopped: false });
  expect(saved().map(ch => ch.chapterNumber)).toEqual([95, 96, 97, 98, 99, 100, 101, 102, 103, 104]);
  expect(saved()[9]).toMatchObject({ place: 104, chapterCount: 120, novelTitle: 'เรื่อง' });
  mocks.save.mockClear();
  expect((await run({ from: 118, count: 30 })).saved).toBe(3);
});

it("keeps the reader's own translation, but not Google's over the AI's", async () => {
  Object.assign(rows[0], { is_translated: true, content: 'ของทุกคน', translation_report: { model_used: 'ai' } });
  Object.assign(rows[1], { is_translated: true, content: 'ของทุกคน', translation_report: { model_used: 'ai' } });
  mocks.own.mockImplementation(async (id: string) => ({ content: 'ของฉัน', translation_report: { model_used: id === 'c1' ? 'google-translate' : 'ai' } }));
  await run({ from: 1, count: 3 });
  expect(saved().map(ch => ch.translatedContent)).toEqual(['ของทุกคน', 'ของฉัน', 'ของฉัน']);
});

it('goes on after a chapter that failed, and counts it', async () => {
  rows[1].original_content = '';
  mocks.fetchText.mockRejectedValue(new Error('source is down'));
  expect(await run({ from: 1, count: 3 })).toEqual({ saved: 2, failed: 1, stopped: false });
});

it('ends when the browser has no room, and stops when asked', async () => {
  mocks.save.mockRejectedValueOnce(Object.assign(new Error('full'), { name: 'QuotaExceededError' }));
  const full = downloadChapters(novel, { from: 1, count: 3 });
  await expect(full).rejects.toThrow('full');
  const control = new AbortController();
  expect(await run({ from: 1, count: 50, signal: control.signal, onProgress: done => done === 2 && control.abort() }))
    .toEqual({ saved: 2, failed: 0, stopped: true });
});

it('waits when the server says too many, and keeps nothing as someone else', async () => {
  rows[1].original_content = '';
  mocks.fetchText.mockRejectedValueOnce({ response: { status: 429 } }).mockResolvedValue({ content: '正文' });
  expect(await run({ from: 1, count: 3 })).toEqual({ saved: 3, failed: 0, stopped: false });
  mocks.save.mockClear();
  localStorage.setItem('user', JSON.stringify({ id: 'u1' }));
  const signIn = (done: number) => done === 1 && localStorage.setItem('user', JSON.stringify({ id: 'u2' }));
  expect(await run({ from: 1, count: 3, onProgress: signIn })).toEqual({ saved: 1, failed: 0, stopped: true });
  localStorage.clear();
});

it('opens only the chapters that follow each other', () => {
  const kept = [1, 2, 3, 50, 51].map(n => ({ chapterNumber: n * 10, place: n }) as OfflineChapter);
  const numbers = (number?: number) => {
    const { run: found, index } = runAround(kept, number);
    return [found.map(ch => ch.place), index];
  };
  expect(numbers()).toEqual([[1, 2, 3], 0]);
  expect(numbers(30)).toEqual([[1, 2, 3], 2]);
  expect(numbers(510)).toEqual([[50, 51], 1]);
  expect(runAround([], 1)).toEqual({ run: [], index: -1 });
});
