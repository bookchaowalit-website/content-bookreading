import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ subscriptions: vi.fn(), listChapters: vi.fn(), library: vi.fn() }));
vi.mock('@/lib/api', async () => ({
  ...(await vi.importActual<typeof import('@/lib/api')>('@/lib/api')),
  chapterApi: { listChapters: mocks.listChapters },
  libraryApi: { list: mocks.library },
}));
vi.mock('@/lib/new-api', () => ({ getUserSubscriptions: mocks.subscriptions }));
vi.mock('@/lib/novels', () => ({ findNovel: vi.fn(async (id: string) => ({ titleTh: `เรื่อง ${id}` })) }));

import { newChapterNotices, readingReminder } from '../notifications';

const HOUR = 60 * 60 * 1000;
const start = Date.parse('2026-12-31T05:00:00Z');
let totals: Record<string, number>;
const app = (settings: object) => localStorage.setItem('appSettings', JSON.stringify(settings));

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  localStorage.setItem('user', JSON.stringify({ id: 'u1' }));
  totals = { a: 10, b: 20 };
  mocks.subscriptions.mockResolvedValue({ data: [{ novel_id: 'a', is_active: true }, { novel_id: 'b', is_active: true }, { novel_id: 'c', is_active: false }] });
  mocks.listChapters.mockImplementation(async (id: string) => ({ chapters: [], total: totals[id], offset: 0 }));
});
afterEach(() => localStorage.clear());

it('tells of new chapters once, and nothing on the first look', async () => {
  expect(await newChapterNotices(start)).toEqual([]);
  totals.a = 13;
  expect(await newChapterNotices(start + 5 * HOUR)).toEqual([]); // Every 6 hours when nothing was chosen
  const notices = await newChapterNotices(start + 6 * HOUR);
  expect(notices).toHaveLength(1);
  expect(notices[0]).toMatchObject({ title: 'เรื่อง a มีบทใหม่', body: 'เพิ่มมา 3 บท พร้อมอ่านแล้ว', path: '/app/chapters?novel=a' });
  expect(await newChapterNotices(start + 12 * HOUR)).toEqual([]);
});

it('looks as often as the settings say, and not at all when turned off', async () => {
  app({ updateCheckInterval: 1 });
  await newChapterNotices(start);
  totals.b = 21;
  expect(await newChapterNotices(start + HOUR)).toHaveLength(1);
  app({ updateCheckInterval: 1, autoUpdateNotifications: false });
  totals.b = 25;
  mocks.subscriptions.mockClear();
  expect(await newChapterNotices(start + 9 * HOUR)).toEqual([]);
  expect(mocks.subscriptions).not.toHaveBeenCalled();
});

it('still tells later when one novel did not answer', async () => {
  await newChapterNotices(start);
  totals.a = 12;
  mocks.listChapters.mockRejectedValueOnce(new Error('offline'));
  expect(await newChapterNotices(start + 6 * HOUR)).toEqual([]);
  expect(await newChapterNotices(start + 12 * HOUR)).toHaveLength(1);
});

it('reminds once a day, only when asked to and when nothing was read that day', async () => {
  mocks.library.mockResolvedValue([{ novel_id: 'a', title: 'เรื่อง a', last_read_at: '2026-12-30T10:00:00Z' }]);
  expect(await readingReminder(start)).toBeUndefined();
  app({ dailyReminder: true });
  expect(await readingReminder(start)).toMatchObject({ path: '/app/reader?novel=a' });
  expect(await readingReminder(start + HOUR)).toBeUndefined();
  mocks.library.mockResolvedValue([{ novel_id: 'a', title: 'เรื่อง a', last_read_at: '2027-01-01T03:00:00Z' }]);
  expect(await readingReminder(Date.parse('2027-01-01T05:00:00Z'))).toBeUndefined();
});
