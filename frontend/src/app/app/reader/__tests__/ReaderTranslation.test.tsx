/**
 * Translating and refining on the reader page: what is saved is the text on screen,
 * and a chapter that Google Translate did instead of the AI model says so.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  getMe: vi.fn(),
  listChapters: vi.fn(),
  getChapter: vi.fn(),
  saveTranslation: vi.fn(),
  translateAgentic: vi.fn(),
  translateContent: vi.fn(),
  findNames: vi.fn(),
  listTerms: vi.fn(),
  saveTerms: vi.fn(),
  updateStory: vi.fn(),
  storyBefore: vi.fn(),
  saveStory: vi.fn(),
  accountKeys: vi.fn(),
  getOwn: vi.fn(),
  saveOwn: vi.fn(),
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
    apiClient: { get: mocks.accountKeys },
    default: { get: vi.fn().mockRejectedValue(new Error('offline')), post: vi.fn().mockRejectedValue(new Error('offline')) },
    authApi: { ...actual.authApi, getMe: mocks.getMe },
    novelApi: { ...actual.novelApi, getNovel: vi.fn().mockResolvedValue({ id: 'n1', title: 'นิยายทดสอบ' }) },
    chapterApi: { ...actual.chapterApi, listChapters: mocks.listChapters, getChapter: mocks.getChapter, saveTranslation: mocks.saveTranslation },
    aiApi: { ...actual.aiApi, translateAgentic: mocks.translateAgentic, translateContent: mocks.translateContent, findNames: mocks.findNames, updateStory: mocks.updateStory },
    myTranslationApi: { get: mocks.getOwn, save: mocks.saveOwn },
    storyApi: { before: mocks.storyBefore, save: mocks.saveStory },
    novelTermsApi: { ...actual.novelTermsApi, list: mocks.listTerms, save: mocks.saveTerms },
  };
});

vi.mock('@/lib/new-api', async () => ({
  ...(await vi.importActual<typeof import('@/lib/new-api')>('@/lib/new-api')),
  getNovelProgress: vi.fn().mockResolvedValue({ data: null }), // New to this novel
}));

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

const storyOf = (soFar: string, who = 'ชาย') => ({ people: [{ name: '林远', who }], so_far: soFar });

// What is saved with the text: the answer without the text itself.
const report = expect.objectContaining({ model_used: 'model-a', grade: 'A', fallback_chunks: 0 });

const second = {
  id: 'c2',
  chapter_number: 2,
  title: 'บทที่ 2',
  original_title: '第二章',
  source_url: 'https://example.test/2',
  original_content: '青云门之后。',
  content: 'บทสองเดิม',
  is_translated: true,
};

function openChapter(content: string, report?: object) {
  mocks.listChapters.mockResolvedValue({
    chapters: [
      {
        id: 'c1',
        chapter_number: 1,
        title: 'บทที่ 1',
        original_title: '第一章',
        source_url: 'https://example.test/1',
        original_content: '林\u200b远走进青云门。',
        content,
        is_translated: Boolean(content),
        translation_report: report,
      },
      second,
    ],
    total: 2,
  });
  render(<ReaderPage />);
}

// What the account answers: which keys it has, never the keys
const keysOf = (provider: string) => ({ data: { data: [{ provider, key_prefix: 'example' }] } });

async function refine() {
  fireEvent.click(await screen.findByLabelText('ดูคำแปลไทย'));
  fireEvent.click(await screen.findByRole('button', { name: /ปรับปรุงการแปล/ }));
  fireEvent.click(await screen.findByRole('button', { name: /เริ่มปรับปรุง/ }));
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.accountKeys.mockResolvedValue(keysOf('openai'));
  mocks.getMe.mockResolvedValue({ id: 'u1', role: 'admin' });
  mocks.saveTranslation.mockResolvedValue({});
  mocks.getChapter.mockResolvedValue({ is_translated: false, content: '' });
  mocks.translateAgentic.mockResolvedValue(answer);
  mocks.findNames.mockResolvedValue({ names: [], tokens_used: 0 });
  mocks.listTerms.mockResolvedValue([]);
  mocks.updateStory.mockResolvedValue({ story: storyOf('บทหนึ่ง'), tokens_used: 0 });
  mocks.storyBefore.mockResolvedValue(null);
  mocks.saveStory.mockResolvedValue(undefined);
  mocks.getOwn.mockResolvedValue(null);
  mocks.saveOwn.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('reader translation', () => {
  it('saves the refined text, not the old one', async () => {
    openChapter('คำแปลเดิม');
    await refine();

    await waitFor(() => expect(mocks.saveTranslation).toHaveBeenCalledWith('c1', 'คำแปลใหม่', report));
    expect(await screen.findByText('คำแปลใหม่')).toBeTruthy();
    expect(screen.getByText(/เกรด A/)).toBeTruthy();
  });

  it('shows a refined text to a reader without saving it for everyone', async () => {
    mocks.getMe.mockResolvedValue({ id: 'u2', role: 'user' });
    openChapter('คำแปลเดิม');
    await refine();

    expect(await screen.findByText('คำแปลใหม่')).toBeTruthy();
    expect(mocks.saveTranslation).not.toHaveBeenCalled();
    await waitFor(() => expect(mocks.saveOwn).toHaveBeenCalledWith('c1', 'คำแปลใหม่', report, undefined));
  });

  describe("a reader's own translation", () => {
    const own = { content: 'คำแปลของฉัน', translation_report: { model_used: 'model-a', tokens_used: 5 } };
    const google = { model_used: 'google-translate', tokens_used: 0 };
    beforeEach(() => void mocks.getMe.mockResolvedValue({ id: 'u2', role: 'user' }));

    it('is shown when the chapter opens, without translating again', async () => {
      mocks.getOwn.mockImplementation(async id => (id === 'c1' ? own : null));
      openChapter('');
      expect(await screen.findByText('คำแปลของฉัน')).toBeTruthy();
      fireEvent.click(screen.getAllByRole('button', { name: /บทถัดไป/ })[0]);
      expect(await screen.findByText('บทสองเดิม')).toBeTruthy();
      expect(mocks.translateAgentic).not.toHaveBeenCalled();
    });

    it('comes before the one everyone sees, but not when only it is from Google', async () => {
      mocks.getOwn.mockResolvedValue(own);
      openChapter('คำแปลเดิม', { model_used: 'model-a', tokens_used: 5 });
      expect(await screen.findByText('คำแปลของฉัน')).toBeTruthy();
      cleanup();

      mocks.getOwn.mockResolvedValue({ content: 'กูเกิลของฉัน', translation_report: google });
      openChapter('คำแปลเดิม', { model_used: 'model-a', tokens_used: 5 });
      fireEvent.click(await screen.findByLabelText('ดูคำแปลไทย'));
      expect(await screen.findByText('คำแปลเดิม')).toBeTruthy();
      expect(screen.queryByText('กูเกิลของฉัน')).toBeNull();
    });

    it('is looked for once more before paying for a new one', async () => {
      mocks.getOwn.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(own);
      openChapter('');
      fireEvent.click(await screen.findByLabelText('ดูคำแปลไทย'));
      expect(await screen.findByText('คำแปลของฉัน')).toBeTruthy();
      expect(mocks.translateAgentic).not.toHaveBeenCalled();
    });

    it('does not replace a translation made while it was on its way', async () => {
      let arrive = (_: unknown) => {};
      mocks.getOwn.mockReturnValueOnce(new Promise(resolve => { arrive = resolve; }));
      openChapter('คำแปลเดิม');
      await refine();
      expect(await screen.findByText('คำแปลใหม่')).toBeTruthy();
      await waitFor(() => expect(mocks.saveOwn).toHaveBeenCalled());
      arrive(own);
      await new Promise(resolve => setTimeout(resolve, 20));
      expect(screen.getByText('คำแปลใหม่')).toBeTruthy();
    });

    it('is not replaced while nobody knows whether there is one', async () => {
      mocks.getOwn.mockRejectedValue(new Error('offline'));
      openChapter('');
      fireEvent.click(await screen.findByLabelText('ดูคำแปลไทย'));
      await waitFor(() => expect(mocks.getOwn).toHaveBeenCalledTimes(2));
      await new Promise(resolve => setTimeout(resolve, 20));
      expect(mocks.translateAgentic).not.toHaveBeenCalled();
      expect(mocks.saveOwn).not.toHaveBeenCalled();
    });

    it('leaves the view the reader chose while it was loading', async () => {
      let arrive = (_: unknown) => {};
      mocks.getOwn.mockReturnValueOnce(new Promise(resolve => { arrive = resolve; }));
      openChapter('');
      await waitFor(() => expect(mocks.getOwn).toHaveBeenCalled());
      fireEvent.click(await screen.findByLabelText('ดูต้นฉบับ'));
      arrive(own);
      await new Promise(resolve => setTimeout(resolve, 20));
      expect(screen.queryByText('คำแปลของฉัน')).toBeNull();
      fireEvent.click(screen.getByLabelText('ดูคำแปลไทย'));
      expect(await screen.findByText('คำแปลของฉัน')).toBeTruthy();
      expect(mocks.translateAgentic).not.toHaveBeenCalled();
    });

    it('is saved for the reader whose page it is, and says so when another one signed in', async () => {
      localStorage.setItem('user', JSON.stringify({ id: 'u2' }));
      mocks.saveOwn.mockImplementation(async () => {
        throw Object.assign(new Error('conflict'), { response: { status: 409 } });
      });
      openChapter('');
      fireEvent.click(await screen.findByLabelText('ดูคำแปลไทย'));
      expect(await screen.findByText(/บัญชีอื่น/)).toBeTruthy();
      expect(mocks.saveOwn).toHaveBeenCalledWith('c1', 'คำแปลใหม่', report, 'u2');
      expect(screen.queryByText('บันทึกอีกครั้ง')).toBeNull();
      expect(screen.getByText('โหลดหน้าใหม่')).toBeTruthy();
      localStorage.removeItem('user');
    });

    it('is written last when an older save is still on its way', async () => {
      mocks.saveOwn.mockRejectedValueOnce(new Error('offline'));
      openChapter('');
      fireEvent.click(await screen.findByLabelText('ดูคำแปลไทย'));
      let finish = () => {};
      mocks.saveOwn.mockReturnValueOnce(new Promise<void>(resolve => { finish = resolve; }));
      fireEvent.click(await screen.findByText('บันทึกอีกครั้ง'));
      await waitFor(() => expect(mocks.saveOwn).toHaveBeenCalledTimes(2));
      mocks.translateAgentic.mockResolvedValue({ ...(await mocks.translateAgentic.mock.results[0].value), translated_text: 'คำแปลล่าสุด' });
      await refine();
      expect(await screen.findByText('คำแปลล่าสุด')).toBeTruthy();
      await new Promise(resolve => setTimeout(resolve, 20));
      expect(mocks.saveOwn).toHaveBeenCalledTimes(2);
      finish();
      await waitFor(() => expect(mocks.saveOwn).toHaveBeenCalledTimes(3));
      expect(mocks.saveOwn.mock.calls[2][1]).toBe('คำแปลล่าสุด');
    });

    it('is shown, not replaced, when it could not be read before improving the one everyone sees', async () => {
      mocks.getOwn.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(own);
      openChapter('คำแปลเดิม');
      await refine();
      expect(await screen.findByText('คำแปลของฉัน')).toBeTruthy();
      expect(mocks.translateAgentic).not.toHaveBeenCalled();
      expect(mocks.saveOwn).not.toHaveBeenCalled();
    });

    it('does not offer an old text again when a newer one is on its way', async () => {
      mocks.saveOwn.mockRejectedValueOnce(new Error('offline'));
      openChapter('');
      fireEvent.click(await screen.findByLabelText('ดูคำแปลไทย'));
      let fail = (_: Error) => {};
      mocks.saveOwn.mockReturnValueOnce(new Promise<void>((_, reject) => { fail = reject; }));
      fireEvent.click(await screen.findByText('บันทึกอีกครั้ง'));
      await waitFor(() => expect(mocks.saveOwn).toHaveBeenCalledTimes(2));
      let finish = () => {};
      mocks.saveOwn.mockReturnValueOnce(new Promise<void>(resolve => { finish = resolve; }));
      mocks.translateAgentic.mockResolvedValue({ ...answer, translated_text: 'คำแปลล่าสุด' });
      await refine();
      expect(await screen.findByText('คำแปลล่าสุด')).toBeTruthy();
      fail(new Error('offline'));
      await waitFor(() => expect(mocks.saveOwn).toHaveBeenCalledTimes(3));
      expect(screen.queryByText('บันทึกอีกครั้ง')).toBeNull();
      finish();
    });

    it('is shown, not replaced, when improving starts before it has arrived', async () => {
      mocks.getOwn.mockReturnValueOnce(new Promise(() => {})).mockResolvedValue(own);
      openChapter('คำแปลเดิม');
      await refine();
      expect(await screen.findByText('คำแปลของฉัน')).toBeTruthy();
      expect(mocks.translateAgentic).not.toHaveBeenCalled();
    });

    it('does not stop improving an AI translation when only their own one is from Google', async () => {
      mocks.getOwn.mockReturnValueOnce(new Promise(() => {})).mockResolvedValue({ content: 'กูเกิลของฉัน', translation_report: google });
      openChapter('คำแปลเดิม', { model_used: 'model-a', tokens_used: 5 });
      await refine();
      expect(await screen.findByText('คำแปลใหม่')).toBeTruthy();
      expect(screen.queryByText('กูเกิลของฉัน')).toBeNull();
    });

    it('leaves the page when another tab signs someone else in, not when it is the same reader', async () => {
      const reload = vi.fn();
      vi.stubGlobal('location', { ...window.location, reload });
      localStorage.setItem('user', JSON.stringify({ id: 'u2' }));
      openChapter('');
      await screen.findByLabelText('ดูคำแปลไทย');
      window.dispatchEvent(new StorageEvent('storage', { key: 'user' }));
      expect(reload).not.toHaveBeenCalled();
      localStorage.setItem('user', JSON.stringify({ id: 'u3' }));
      window.dispatchEvent(new StorageEvent('storage', { key: 'user' }));
      expect(reload).toHaveBeenCalled();
      localStorage.removeItem('user');
      vi.unstubAllGlobals();
    });

    it('keeps the save button of one chapter when another chapter is saved', async () => {
      mocks.saveOwn.mockRejectedValueOnce(new Error('offline'));
      openChapter('');
      fireEvent.click(await screen.findByLabelText('ดูคำแปลไทย'));
      let fail = (_: Error) => {};
      mocks.saveOwn.mockReturnValueOnce(new Promise<void>((_, reject) => { fail = reject; }));
      fireEvent.click(await screen.findByText('บันทึกอีกครั้ง'));
      await waitFor(() => expect(mocks.saveOwn).toHaveBeenCalledTimes(2));
      fireEvent.click(screen.getAllByRole('button', { name: /บทถัดไป/ })[0]);
      await screen.findByText('บทสองเดิม');
      await refine();
      await waitFor(() => expect(mocks.translateAgentic).toHaveBeenCalledTimes(2));
      await new Promise(resolve => setTimeout(resolve, 20));
      fail(new Error('offline'));
      await waitFor(() => expect(mocks.saveOwn).toHaveBeenCalledTimes(3));
      await new Promise(resolve => setTimeout(resolve, 20));
      expect(screen.getByText('บันทึกอีกครั้ง')).toBeTruthy();
    });

    it('says when it could not be saved', async () => {
      mocks.saveOwn.mockRejectedValue(new Error('offline'));
      openChapter('');
      fireEvent.click(await screen.findByLabelText('ดูคำแปลไทย'));
      expect(await screen.findByText(/บันทึกไม่สำเร็จ/)).toBeTruthy();
    });
  });

  it('keeps the old text when Google Translate answered instead of the AI model', async () => {
    mocks.translateAgentic.mockResolvedValue({ ...answer, fallback_chunks: 1, fallback_reason: 'RATE_LIMITED' });
    openChapter('คำแปลเดิม');
    await refine();

    expect(await screen.findByText(/เก็บคำแปลเดิมไว้/)).toBeTruthy();
    expect(screen.getByText('คำแปลเดิม')).toBeTruthy();
    expect(mocks.saveTranslation).not.toHaveBeenCalled();
  });

  it('makes a Google translation again without a key, and says it was not the AI', async () => {
    mocks.accountKeys.mockResolvedValue({ data: { data: [] } });
    mocks.translateContent.mockResolvedValue({ translated_text: 'กูเกิลใหม่' });
    openChapter('กูเกิลเดิม', { model_used: 'google-translate', tokens_used: 0 });
    await refine();

    expect(await screen.findByText('กูเกิลใหม่')).toBeTruthy();
    expect(mocks.translateAgentic).not.toHaveBeenCalled();
    expect(mocks.saveTranslation).toHaveBeenCalledWith('c1', 'กูเกิลใหม่', expect.objectContaining({ model_used: 'google-translate' }));
    expect(screen.getByRole('link', { name: 'ใส่คีย์ AI ในหน้าตั้งค่า' }).getAttribute('href')).toBe('/app/settings');
  });

  it('shows the AI text saved meanwhile instead of putting Google over it', async () => {
    mocks.accountKeys.mockResolvedValue({ data: { data: [] } });
    mocks.getChapter.mockResolvedValue({ is_translated: true, content: 'คำแปล AI', translation_report: { model_used: 'model-a', tokens_used: 5 } });
    openChapter('กูเกิลเดิม', { model_used: 'google-translate', tokens_used: 0 });
    await refine();

    expect(await screen.findByText('คำแปล AI')).toBeTruthy();
    expect(mocks.translateContent).not.toHaveBeenCalled();
    expect(mocks.saveTranslation).not.toHaveBeenCalled();
  });

  it('never puts Google in place of a text the AI made', async () => {
    mocks.accountKeys.mockResolvedValue({ data: { data: [] } });
    openChapter('คำแปล AI', { model_used: 'model-a', tokens_used: 5 });
    await refine();

    await waitFor(() => expect(mocks.translateAgentic).toHaveBeenCalled());
    expect(mocks.translateContent).not.toHaveBeenCalled();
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
    expect(screen.getByText(/ใช้: Google Translate \(ไม่ใช่ AI\)/)).toBeTruthy();
  });

  it.each(['incomplete', 'unpolished'])('keeps the old text when the new one is %s', async fault => {
    mocks.translateAgentic.mockResolvedValue({ ...answer, grade: 'B', quality_score: 80, [fault]: true, issues: ['บทพูดน้อยกว่าต้นฉบับ 1 ช่วง'] });
    openChapter('คำแปลเดิม');
    await refine();

    expect(await screen.findByText(/เก็บคำแปลเดิมไว้/)).toBeTruthy();
    expect(mocks.saveTranslation).not.toHaveBeenCalled();
  });

  it('refines one at a time, and puts the answer in the chapter it was made for', async () => {
    let finish: (value: typeof answer) => void = () => {};
    mocks.translateAgentic.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    openChapter('คำแปลเดิม');
    await refine();

    const busy = await screen.findByRole('button', { name: /กำลังปรับปรุง/ });
    expect((busy as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getAllByRole('button', { name: /บทถัดไป/ })[0]);
    expect(await screen.findByText('บทสองเดิม')).toBeTruthy();
    finish(answer);

    await waitFor(() => expect(mocks.saveTranslation).toHaveBeenCalledWith('c1', 'คำแปลใหม่', report));
    expect(screen.getByText('บทสองเดิม')).toBeTruthy();
    expect(screen.queryByText(/เกรด A/)).toBeNull();

    // The report comes back with its chapter.
    fireEvent.click(screen.getAllByRole('button', { name: /บทก่อน/ })[0]);
    expect(await screen.findByText('คำแปลใหม่')).toBeTruthy();
    expect(screen.getByText(/เกรด A/)).toBeTruthy();
  });

  it('starts with the provider that has a key, and never swaps an explicit choice', async () => {
    mocks.accountKeys.mockResolvedValue(keysOf('gemini'));
    openChapter('คำแปลเดิม');
    fireEvent.click(await screen.findByLabelText('ดูคำแปลไทย'));
    fireEvent.click(await screen.findByRole('button', { name: /ปรับปรุงการแปล/ }));
    expect(screen.getByDisplayValue('Google Gemini')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /แปลด้วย GPT/ }));

    await waitFor(() => expect(mocks.translateAgentic.mock.calls[0][1].provider).toBe('openai'));
  });

  it('translates every chapter with the glossary of the novel, new names included', async () => {
    const stored = { original_term: '林远', translation: 'หลินหย่วน', term_type: 'character', description: 'ชาย' };
    const name = { original: '青云门', translation: 'สำนักชิงอวิ๋น', type: 'organization', description: '' };
    // The second term is not in this chapter, so it is not sent.
    mocks.listTerms.mockResolvedValue([stored, { ...stored, original_term: '苏晚晴', translation: 'ซูหว่านฉิง' }]);
    mocks.findNames.mockResolvedValue({ names: [name], tokens_used: 7 });
    // Another admin stored this name first, spelled another way: that spelling counts.
    mocks.saveTerms.mockResolvedValue([stored, { original_term: '青云门', translation: 'พรรคเมฆคราม', term_type: 'organization', description: '' }]);
    openChapter('');
    fireEvent.click(await screen.findByLabelText('ดูคำแปลไทย'));

    expect(await screen.findByText('คำแปลใหม่')).toBeTruthy();
    expect(mocks.saveTerms).toHaveBeenCalledWith('against-the-gods', [name], true);
    const sent = mocks.translateAgentic.mock.calls[0][1].terminology;
    expect(Object.fromEntries(sent.map((t: { original: string; translation: string }) => [t.original, t.translation]))).toEqual({ 林远: 'หลินหย่วน', 青云门: 'พรรคเมฆคราม' });
    expect(mocks.saveTranslation).toHaveBeenCalledWith('c1', 'คำแปลใหม่', expect.objectContaining({ tokens_used: 12 }));
  });

  it('keeps the names a reader found for the next chapter, without storing them for everyone', async () => {
    const name = { original: '青云门', translation: 'สำนักชิงอวิ๋น' };
    mocks.getMe.mockResolvedValue({ id: 'u2', role: 'user' });
    mocks.findNames.mockResolvedValueOnce({ names: [name], tokens_used: 7 });
    openChapter('คำแปลเดิม');
    await refine();
    expect(await screen.findByText('คำแปลใหม่')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: /บทถัดไป/ })[0]);
    expect(await screen.findByText('บทสองเดิม')).toBeTruthy();
    await refine();

    await waitFor(() => expect(mocks.translateAgentic).toHaveBeenCalledTimes(2));
    expect(mocks.translateAgentic.mock.calls[1][1].terminology).toEqual([name]);
    expect(mocks.saveTerms).not.toHaveBeenCalled();
  });

  it('says when new names could not be found, and translates with the ones there are', async () => {
    mocks.findNames.mockResolvedValue({ names: [], tokens_used: 0, failed_reason: 'TIMEOUT' });
    openChapter('');
    fireEvent.click(await screen.findByLabelText('ดูคำแปลไทย'));

    expect((await screen.findByRole('status')).textContent).toContain('หาชื่อใหม่ในบทนี้ไม่สำเร็จ');
  });

  it.each(['listTerms', 'saveTerms'] as const)('does not translate when the glossary fails at %s', async step => {
    mocks.findNames.mockResolvedValue({ names: [{ original: '青云门', translation: 'สำนักชิงอวิ๋น' }], tokens_used: 7 });
    mocks[step].mockRejectedValue(new Error('offline'));
    openChapter('');
    fireEvent.click(await screen.findByLabelText('ดูคำแปลไทย'));

    expect(await screen.findByRole('button', { name: 'ลองอีกครั้ง' })).toBeTruthy();
    expect(mocks.translateAgentic).not.toHaveBeenCalled();
  });

  it('translates with the story up to this chapter and keeps it for the next one', async () => {
    mocks.storyBefore.mockResolvedValue({ chapter_number: 1, story: storyOf('บทหนึ่ง') });
    mocks.updateStory.mockResolvedValue({ story: storyOf('บทสอง', 'ชายชรา'), tokens_used: 3 });
    openChapter('คำแปลเดิม');
    fireEvent.click((await screen.findAllByRole('button', { name: /บทถัดไป/ }))[0]);
    expect(await screen.findByText('บทสองเดิม')).toBeTruthy();
    await refine();

    await waitFor(() => expect(mocks.saveTranslation).toHaveBeenCalledWith('c2', 'คำแปลใหม่', expect.objectContaining({ tokens_used: 8 })));
    expect(mocks.storyBefore).toHaveBeenCalledWith('against-the-gods', 2);
    expect(mocks.updateStory.mock.calls[0][2].story).toEqual(storyOf('บทหนึ่ง'));
    expect(mocks.findNames.mock.calls[0][2].story).toEqual(storyOf('บทหนึ่ง'));
    // The people as they are now, but not a retelling of the very chapter that is translated
    expect(mocks.translateAgentic.mock.calls[0][1].story).toEqual(storyOf('บทหนึ่ง', 'ชายชรา'));
    expect(mocks.saveStory).toHaveBeenCalledWith('c2', storyOf('บทสอง', 'ชายชรา'));
  });

  it('keeps the story a reader made for the next chapter, without storing it for everyone', async () => {
    mocks.getMe.mockResolvedValue({ id: 'u2', role: 'user' });
    openChapter('คำแปลเดิม');
    await refine();
    expect(await screen.findByText('คำแปลใหม่')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: /บทถัดไป/ })[0]);
    expect(await screen.findByText('บทสองเดิม')).toBeTruthy();
    await refine();

    await waitFor(() => expect(mocks.updateStory).toHaveBeenCalledTimes(2));
    expect(mocks.updateStory.mock.calls[0][2].story).toBeUndefined();
    expect(mocks.updateStory.mock.calls[1][2].story).toEqual(storyOf('บทหนึ่ง'));
    expect(mocks.saveStory).not.toHaveBeenCalled();
  });

  it('translates with the older story when this chapter could not be added, and says so', async () => {
    mocks.storyBefore.mockResolvedValue({ chapter_number: 0, story: storyOf('บทนำ') });
    mocks.updateStory.mockResolvedValue({ story: null, tokens_used: 0, failed_reason: 'TIMEOUT' });
    openChapter('');
    fireEvent.click(await screen.findByLabelText('ดูคำแปลไทย'));

    expect((await screen.findByRole('status')).textContent).toContain('จดบันทึกเรื่องของบทนี้ไม่สำเร็จ');
    expect(mocks.translateAgentic.mock.calls[0][1].story).toEqual(storyOf('บทนำ'));
    expect(mocks.saveStory).not.toHaveBeenCalled();
  });

  it('does not store a story made without the chapters before it', async () => {
    mocks.storyBefore.mockRejectedValue(new Error('offline'));
    openChapter('');
    fireEvent.click(await screen.findByLabelText('ดูคำแปลไทย'));

    expect((await screen.findByRole('status')).textContent).toContain('อ่านบันทึกเรื่องของบทก่อนไม่ได้');
    expect(mocks.translateAgentic).toHaveBeenCalled();
    expect(mocks.saveStory).not.toHaveBeenCalled();

    // Nor does the next chapter build on it
    mocks.storyBefore.mockResolvedValue({ chapter_number: 0, story: storyOf('บทนำ') });
    fireEvent.click(screen.getAllByRole('button', { name: /บทถัดไป/ })[0]);
    expect(await screen.findByText('บทสองเดิม')).toBeTruthy();
    await refine();
    await waitFor(() => expect(mocks.updateStory).toHaveBeenCalledTimes(2));
    expect(mocks.updateStory.mock.calls[1][2].story).toEqual(storyOf('บทนำ'));
  });

  it('says when the save failed', async () => {
    mocks.saveTranslation.mockRejectedValue(new Error('offline'));
    openChapter('คำแปลเดิม');
    await refine();

    expect(await screen.findByText(/บันทึกไม่สำเร็จ/)).toBeTruthy();

    // The button saves the text again; it does not load the novel again and lose it.
    mocks.saveTranslation.mockResolvedValue({});
    fireEvent.click(screen.getByRole('button', { name: 'บันทึกอีกครั้ง' }));
    await waitFor(() => expect(screen.queryByText(/บันทึกไม่สำเร็จ/)).toBeNull());
    expect(mocks.saveTranslation).toHaveBeenCalledTimes(2);
    expect(mocks.saveTranslation.mock.calls[1]).toEqual(mocks.saveTranslation.mock.calls[0]);
    expect(mocks.listChapters).toHaveBeenCalledTimes(1);
    expect(screen.getByText('คำแปลใหม่')).toBeTruthy();
  });

  it('shows an admin the translation the queue made since the list was loaded', async () => {
    mocks.getChapter.mockResolvedValue({ is_translated: true, content: 'แปลไว้ล่วงหน้า' });
    openChapter('');
    expect(await screen.findByText('แปลไว้ล่วงหน้า')).toBeTruthy();
    expect(mocks.translateAgentic).not.toHaveBeenCalled();
  });

  it('uses a translation saved since the page was opened, with its warnings, instead of making another', async () => {
    mocks.getChapter.mockResolvedValue({ is_translated: true, content: 'คำแปลของแอดมิน', translation_report: { model_used: 'google-translate', tokens_used: 0, total_chunks: 1, fallback_chunks: 1 } });
    openChapter('');
    fireEvent.click(await screen.findByLabelText('ดูคำแปลไทย'));

    expect(await screen.findByText('คำแปลของแอดมิน')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('ใช้ Google Translate แทนทั้งบท');
    expect(mocks.translateAgentic).not.toHaveBeenCalled();
  });

  it('shows the warnings of a saved translation when the chapter is opened again', async () => {
    openChapter('คำแปลเดิม', { model_used: 'google-translate', tokens_used: 0, grade: 'C', quality_score: 70, total_chunks: 2, fallback_chunks: 1 });
    fireEvent.click(await screen.findByLabelText('ดูคำแปลไทย'));

    expect((await screen.findByRole('status')).textContent).toContain('ใช้ Google Translate แทน 1 จาก 2 ช่วง');
    expect(screen.getByText(/เกรด C/)).toBeTruthy();
  });
});
