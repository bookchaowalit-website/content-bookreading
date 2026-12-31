/** The bookmarks of the reading room: every one is listed, leads to its chapter and can be removed. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const mocks = vi.hoisted(() => ({ bookmarks: vi.fn(), add: vi.fn(), remove: vi.fn(), kept: vi.fn() }));

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams('novel=against-the-gods&chapter=2'),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  usePathname: () => '/app/reader',
}));
vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return {
    ...actual,
    apiClient: { get: vi.fn().mockResolvedValue({ data: { data: [] } }), post: vi.fn().mockResolvedValue({ data: {} }) },
    default: { get: vi.fn().mockRejectedValue(new Error('offline')), post: vi.fn().mockRejectedValue(new Error('offline')) },
    novelApi: { ...actual.novelApi, getNovel: vi.fn().mockResolvedValue({ id: 'n1', title: 'นิยายทดสอบ' }) },
    myTranslationApi: { get: vi.fn().mockResolvedValue(null), save: vi.fn() },
    chapterApi: {
      ...actual.chapterApi,
      listChapters: vi.fn(async () => ({ chapters: Array.from({ length: 9 }, (_, i) => row(i + 1)), total: 9, offset: 0 })),
      getChapterByNumber: vi.fn(async (_: string, number: number) => row(number)),
    },
  };
});
vi.mock('@/lib/new-api', async () => ({
  ...(await vi.importActual<typeof import('@/lib/new-api')>('@/lib/new-api')),
  getUserBookmarks: mocks.bookmarks,
  addBookmark: mocks.add,
  removeBookmark: mocks.remove,
  saveReadingProgress: vi.fn().mockResolvedValue({ data: null }),
  getNovelProgress: vi.fn().mockResolvedValue({ data: null }),
}));
vi.mock('@/lib/offline-storage', async () => ({
  ...(await vi.importActual<typeof import('@/lib/offline-storage')>('@/lib/offline-storage')),
  offlineStorage: { getNovelChapters: mocks.kept },
}));

import ReaderPage from '../page';

const row = (number: number) => ({ id: `c${number}`, chapter_number: number, title: '', original_title: '', source_url: `https://example.test/${number}`, original_content: `正文${number}。`, content: '', is_translated: false });
const mark = (chapter: number, position = 0) => ({ id: `b${chapter}`, novel_id: 'against-the-gods', chapter_number: chapter, position, note: `จด ${chapter}` });
const online = (value: boolean) => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(value);

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.setItem('user', JSON.stringify({ id: 'u1' }));
  mocks.bookmarks.mockResolvedValue({ data: [mark(8), mark(3, 4200), mark(5), mark(1), mark(6)] });
  mocks.add.mockResolvedValue({});
  mocks.remove.mockResolvedValue({});
  mocks.kept.mockResolvedValue([]);
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  window.history.replaceState(null, '', '/'); // The page writes there whose place it is
  vi.restoreAllMocks();
});

const openList = async () => {
  await screen.findByText('正文2。');
  fireEvent.click(screen.getByRole('button', { name: 'ที่คั่นหนังสือ' }));
  return within(await screen.findByRole('list', { name: 'ที่คั่นของเรื่องนี้' }));
};

it('lists all of them in the order of the story, and opens the chapter of one', async () => {
  render(<ReaderPage />);
  const list = await openList();
  expect(list.getAllByRole('listitem').map(li => li.textContent!.match(/บทที่ \d/)![0])).toEqual(['บทที่ 1', 'บทที่ 3', 'บทที่ 5', 'บทที่ 6', 'บทที่ 8']);
  fireEvent.click(list.getByRole('button', { name: /บทที่ 3 · ราว 42% ของบท/ }));
  await screen.findByText('正文3。');
  expect(JSON.parse(localStorage.getItem('spot_against-the-gods_u1')!)).toMatchObject({ chapter: 3, at: 0.42 });
});

it('removes one after asking', async () => {
  const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
  render(<ReaderPage />);
  const list = await openList();
  fireEvent.click(list.getByRole('button', { name: 'ลบที่คั่นบทที่ 5' }));
  expect(mocks.remove).not.toHaveBeenCalled();
  ask.mockReturnValue(true);
  fireEvent.click(list.getByRole('button', { name: 'ลบที่คั่นบทที่ 5' }));
  await waitFor(() => expect(list.getAllByRole('listitem')).toHaveLength(4));
  expect(mocks.remove).toHaveBeenCalledWith('b5');
});

it('says so when a bookmark was not saved', async () => {
  mocks.add.mockRejectedValue(new Error('offline'));
  render(<ReaderPage />);
  await openList();
  fireEvent.click(screen.getByRole('button', { name: 'เพิ่มที่คั่น' }));
  fireEvent.click(screen.getByRole('button', { name: 'บันทึก' }));
  await screen.findByText(/บันทึกที่คั่นไม่สำเร็จ/);
});

it('never keeps the place under the name of who signed in meanwhile', async () => {
  render(<ReaderPage />);
  const list = await openList();
  fireEvent.click(list.getByRole('button', { name: /บทที่ 3 / }));
  await screen.findByText('正文3。');
  localStorage.setItem('user', JSON.stringify({ id: 'u2' }));
  fireEvent(window, new Event('pagehide'));
  fireEvent.click(screen.getAllByRole('button', { name: /บทถัดไป/ })[0]);
  await screen.findByText('正文4。');
  expect(localStorage.getItem('spot_against-the-gods_u2')).toBeNull();
});

it('hides everything but the text, and brings it back', async () => {
  render(<ReaderPage />);
  await screen.findByText('正文2。');
  fireEvent.click(screen.getByRole('button', { name: 'อ่านเต็มจอ' }));
  expect(document.documentElement.dataset.reading).toBe('text');
  fireEvent.keyDown(window, { key: 'Escape' });
  await waitFor(() => expect(document.documentElement.dataset.reading).toBeUndefined());
});

it('opens a chapter kept in the browser when there is no network, and says when it is not kept', async () => {
  online(false);
  const kept = (n: number) => ({ novelId: 'against-the-gods', chapterNumber: n, place: n, chapterCount: 9, novelTitle: 'นิยายทดสอบ', novelAuthor: '', title: '', originalTitle: '', content: `存${n}。`, translatedContent: `เก็บ ${n}` });
  mocks.kept.mockResolvedValue([kept(2), kept(3)]);
  render(<ReaderPage />);
  await screen.findByText('เก็บ 2');
  expect(screen.getByText('2 / 9')).toBeTruthy();
  fireEvent.click(screen.getAllByRole('button', { name: /บทถัดไป/ })[0]);
  await screen.findByText('เก็บ 3');
  cleanup();
  mocks.kept.mockResolvedValue([kept(7)]);
  render(<ReaderPage />);
  await screen.findByText(/บทนี้ไม่ได้เก็บไว้/);
});
