/** The chapter list shows which chapters were read and where the reader was, and opens at that place. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const mocks = vi.hoisted(() => ({ read: vi.fn(), place: vi.fn(), push: vi.fn(), listChapters: vi.fn(), getMe: vi.fn() }));

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams('novel=against-the-gods'),
  useRouter: () => ({ push: mocks.push }),
}));
vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return {
    ...actual,
    authApi: { ...actual.authApi, getMe: mocks.getMe },
    translationQueueApi: { get: vi.fn().mockResolvedValue({ queue: null, next_chapter: 60, remaining: 9, allowance: 1 }) },
    novelApi: { ...actual.novelApi, getNovel: vi.fn().mockResolvedValue({ id: 'against-the-gods', title: 'นิยายทดสอบ' }) },
    chapterApi: { ...actual.chapterApi, listChapters: mocks.listChapters },
  };
});

vi.mock('@/lib/new-api', async () => ({
  ...(await vi.importActual<typeof import('@/lib/new-api')>('@/lib/new-api')),
  getReadChapters: mocks.read,
  getNovelProgress: mocks.place,
  getUserSubscriptions: vi.fn().mockResolvedValue({ data: [] }),
}));

import ChaptersPage from '../page';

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

const card = (number: number) => screen.getByText(`บท ${number}`).closest('button')!;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getMe.mockResolvedValue({ id: 'u1', role: 'user' });
  localStorage.setItem('user', JSON.stringify({ id: 'u1' }));
  mocks.listChapters.mockResolvedValue({
    chapters: Array.from({ length: 50 }, (_, i) => ({ id: `c${i + 51}`, chapter_number: i + 51, title: '', content: '' })),
    total: 200,
    offset: 50,
  });
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});

it('marks the chapters read and the last one, and goes on from there', async () => {
  mocks.read.mockResolvedValue([51, 52, 53]);
  mocks.place.mockResolvedValue({ data: { chapter_number: 53 } });
  render(<ChaptersPage />);
  const resume = await screen.findByRole('button', { name: /อ่านต่อ บทที่ 53/ });
  expect(mocks.listChapters).toHaveBeenCalledWith('against-the-gods', 50, 0, 53); // The part of the list with chapter 53
  expect(card(51).textContent).toContain('อ่านแล้ว');
  expect(card(53).textContent).toContain('อ่านล่าสุด');
  expect(card(54).textContent).not.toContain('อ่าน');
  fireEvent.click(resume);
  expect(mocks.push).toHaveBeenCalledWith('/app/reader?novel=against-the-gods');
});

it('still lists the chapters when the marks cannot be read', async () => {
  mocks.read.mockRejectedValue(new Error('offline'));
  mocks.place.mockRejectedValue(new Error('offline'));
  render(<ChaptersPage />);
  await screen.findByRole('button', { name: /เปิดอ่าน/ });
  expect(card(51)).toBeTruthy();
  expect(screen.queryByText('อ่านแล้ว')).toBeNull();
});

it('lists the chapters while the place is still on its way', async () => {
  mocks.read.mockResolvedValue([]);
  let arrive = (_: object) => {};
  mocks.place.mockReturnValue(new Promise(done => (arrive = done)));
  render(<ChaptersPage />);
  await screen.findByRole('button', { name: /เริ่มอ่าน/ }, { timeout: 5000 });
  arrive({ data: { chapter_number: 60 } });
  await screen.findByRole('button', { name: /อ่านต่อ บทที่ 60/ });
}, 10000);

it('offers translating ahead to an admin only', async () => {
  mocks.read.mockResolvedValue([]);
  mocks.place.mockResolvedValue({ data: null });
  render(<ChaptersPage />);
  await screen.findByRole('button', { name: /เริ่มอ่าน/ });
  expect(screen.queryByText('แปลล่วงหน้า')).toBeNull();
  cleanup();
  mocks.getMe.mockResolvedValue({ id: 'u1', role: 'admin' });
  render(<ChaptersPage />);
  expect(await screen.findByText('แปลล่วงหน้า')).toBeTruthy();
});
