/**
 * Translating and refining on the reader page: what is saved is the text on screen,
 * and a chapter that Google Translate did instead of the AI model says so.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  getMe: vi.fn(),
  listChapters: vi.fn(),
  saveTranslation: vi.fn(),
  translateAgentic: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams('novel=against-the-gods'),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  usePathname: () => '/app/reader',
}));

vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return {
    ...actual,
    default: { get: vi.fn().mockRejectedValue(new Error('offline')), post: vi.fn().mockRejectedValue(new Error('offline')) },
    authApi: { ...actual.authApi, getMe: mocks.getMe },
    novelApi: { ...actual.novelApi, getNovel: vi.fn().mockResolvedValue({ id: 'n1', title: 'นิยายทดสอบ' }) },
    chapterApi: { ...actual.chapterApi, listChapters: mocks.listChapters, saveTranslation: mocks.saveTranslation },
    translationApi: { ...actual.translationApi, getCachedTranslation: vi.fn().mockResolvedValue(null) },
    aiApi: { ...actual.aiApi, translateAgentic: mocks.translateAgentic },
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

const answer = {
  translated_text: 'คำแปลใหม่',
  model_used: 'model-a',
  provider: 'openai',
  tokens_used: 5,
  terms_applied: [],
  quality_score: 100,
  grade: 'A',
  issues: [],
  total_chunks: 1,
  fallback_chunks: 0,
  fallback_reason: null,
};

function openChapter(content: string) {
  mocks.listChapters.mockResolvedValue({
    chapters: [
      {
        id: 'c1',
        chapter_number: 1,
        title: 'บทที่ 1',
        original_title: '第一章',
        source_url: 'https://example.test/1',
        original_content: '少年走进山门。',
        content,
        is_translated: Boolean(content),
      },
    ],
    total: 1,
  });
  render(<ReaderPage />);
}

async function refine() {
  fireEvent.click(await screen.findByLabelText('ดูคำแปลไทย'));
  fireEvent.click(await screen.findByRole('button', { name: /ปรับปรุงการแปล/ }));
  fireEvent.click(await screen.findByRole('button', { name: /เริ่มปรับปรุง/ }));
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.setItem('appSettings', JSON.stringify({ openaiApiKey: 'test-value' }));
  mocks.getMe.mockResolvedValue({ id: 'u1', role: 'admin' });
  mocks.saveTranslation.mockResolvedValue({});
  mocks.translateAgentic.mockResolvedValue(answer);
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('reader translation', () => {
  it('saves the refined text, not the old one', async () => {
    openChapter('คำแปลเดิม');
    await refine();

    await waitFor(() => expect(mocks.saveTranslation).toHaveBeenCalledWith('c1', 'คำแปลใหม่', 'model-a'));
    expect(await screen.findByText('คำแปลใหม่')).toBeTruthy();
    expect(screen.getByText(/เกรด A/)).toBeTruthy();
  });

  it('shows a refined text to a reader without saving it for everyone', async () => {
    mocks.getMe.mockResolvedValue({ id: 'u2', role: 'user' });
    openChapter('คำแปลเดิม');
    await refine();

    expect(await screen.findByText('คำแปลใหม่')).toBeTruthy();
    expect(mocks.saveTranslation).not.toHaveBeenCalled();
  });

  it('keeps the old text when Google Translate answered instead of the AI model', async () => {
    mocks.translateAgentic.mockResolvedValue({ ...answer, fallback_chunks: 1, fallback_reason: 'RATE_LIMITED' });
    openChapter('คำแปลเดิม');
    await refine();

    expect(await screen.findByText(/เก็บคำแปลเดิมไว้/)).toBeTruthy();
    expect(screen.getByText('คำแปลเดิม')).toBeTruthy();
    expect(mocks.saveTranslation).not.toHaveBeenCalled();
  });

  it('says when a first translation came from Google Translate', async () => {
    mocks.translateAgentic.mockResolvedValue({
      ...answer,
      model_used: 'google-translate',
      grade: 'C',
      quality_score: 70,
      fallback_chunks: 1,
      fallback_reason: 'API_KEY_INVALID',
    });
    openChapter('');
    fireEvent.click(await screen.findByLabelText('ดูคำแปลไทย'));

    expect((await screen.findByRole('status')).textContent).toContain('ใช้ Google Translate แทนทั้งบท');
    expect(screen.getByText(/ใช้: google-translate/)).toBeTruthy();
  });

  it('says when the save failed', async () => {
    mocks.saveTranslation.mockRejectedValue(new Error('offline'));
    openChapter('คำแปลเดิม');
    await refine();

    expect(await screen.findByText(/บันทึกไม่สำเร็จ/)).toBeTruthy();
  });
});
