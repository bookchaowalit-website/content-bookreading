/**
 * Unit tests for aiApi and mangaApi in @/lib/api.
 *
 * The real module is imported under an axios mock, so every call below runs
 * the production code path: which HTTP method it uses, which URL it hits,
 * what body it sends, what it returns and what happens when axios rejects.
 *
 * Run: npm test
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { mockInstance, mockCreate, mockAxiosGet, mockAxiosPost } = vi.hoisted(() => {
  const mockInstance = {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
    interceptors: {
      request: { use: vi.fn(), eject: vi.fn() },
      response: { use: vi.fn(), eject: vi.fn() },
    },
  };

  return {
    mockInstance,
    mockCreate: vi.fn(() => mockInstance),
    mockAxiosGet: vi.fn(),
    mockAxiosPost: vi.fn(),
  };
});

vi.mock('axios', () => {
  const mockAxios = Object.assign(vi.fn(), {
    create: mockCreate,
    get: mockAxiosGet,
    post: mockAxiosPost,
    put: vi.fn(),
    delete: vi.fn(),
    interceptors: mockInstance.interceptors,
  });

  return {
    default: mockAxios,
    ...mockAxios,
  };
});

type ApiModule = typeof import('@/lib/api');

type CreateConfig = { baseURL?: string; withCredentials?: boolean };

/**
 * Imports a fresh copy of the real module. `create` decides which client
 * axios.create() hands back for a given config; by default every call gets
 * the backend mock.
 */
async function loadApi(create: (config?: CreateConfig) => unknown = () => mockInstance): Promise<ApiModule> {
  vi.resetModules();
  mockCreate.mockReset();
  mockCreate.mockImplementation(create as () => typeof mockInstance);
  mockInstance.get.mockReset();
  mockInstance.post.mockReset();
  mockInstance.put.mockReset();
  mockInstance.delete.mockReset();
  mockAxiosGet.mockReset();
  mockAxiosPost.mockReset();
  return import('@/lib/api');
}

/** An error shaped like the one axios rejects with for a non-2xx response. */
function httpError(status: number, detail: string) {
  return Object.assign(new Error(`Request failed with status code ${status}`), {
    isAxiosError: true,
    response: { status, data: { detail } },
  });
}

interface Case {
  name: string;
  method: 'get' | 'post';
  url: string;
  /** Expected request body; omitted for GET calls, which send none. */
  body?: Record<string, unknown>;
  call: (api: ApiModule) => Promise<unknown>;
}

const aiCases: Case[] = [
  {
    name: 'scrapeNovel',
    method: 'post',
    url: '/api/ai/scrape',
    body: { url: 'https://example.com/novel/1', source_lang: 'zh' },
    call: ({ aiApi }) => aiApi.scrapeNovel('https://example.com/novel/1'),
  },
  {
    name: 'fetchChapterContent',
    method: 'post',
    url: '/api/ai/chapter',
    body: { url: 'https://example.com/novel/1/2.html' },
    call: ({ aiApi }) => aiApi.fetchChapterContent('https://example.com/novel/1/2.html'),
  },
  {
    name: 'translateContent',
    method: 'post',
    url: '/api/ai/translate',
    body: { text: '你好', source_lang: 'zh', target_lang: 'th', terminology: [] },
    call: ({ aiApi }) => aiApi.translateContent('你好'),
  },
  {
    name: 'findNames',
    method: 'post',
    url: '/api/ai/names/find',
    body: {
      text: '你好',
      novel_id: 'n1',
      terminology: [{ original: '林远', translation: 'หลินหย่วน' }],
      provider: 'gemini',
      openai_api_key: undefined,
      gemini_api_key: 'test-value',
    },
    call: ({ aiApi }) =>
      aiApi.findNames('你好', [{ original: '林远', translation: 'หลินหย่วน' }], { novelId: 'n1', provider: 'gemini', geminiApiKey: 'test-value' }),
  },
  {
    name: 'updateStory',
    method: 'post',
    url: '/api/ai/story/update',
    body: {
      text: '你好',
      novel_id: 'n1',
      terminology: [],
      story: { people: [], so_far: 'ก่อน' },
      provider: 'openai',
      openai_api_key: 'test-value',
      gemini_api_key: undefined,
    },
    call: ({ aiApi }) =>
      aiApi.updateStory('你好', [], { novelId: 'n1', story: { people: [], so_far: 'ก่อน' }, provider: 'openai', openaiApiKey: 'test-value' }),
  },
  {
    name: 'extractTerminology',
    method: 'post',
    url: '/api/ai/extract-terminology',
    body: { text: '你好', source_lang: 'ja', target_lang: 'en' },
    call: ({ aiApi }) => aiApi.extractTerminology('你好', 'ja', 'en'),
  },
  {
    name: 'getKnownTerminology',
    method: 'get',
    url: '/api/ai/terminology/known',
    call: ({ aiApi }) => aiApi.getKnownTerminology(),
  },
  {
    name: 'translateAgentic',
    method: 'post',
    url: '/api/ai/translate/agentic',
    body: {
      text: '你好',
      source_lang: 'zh',
      target_lang: 'th',
      novel_id: 'n1',
      novel_title: undefined,
      novel_title_th: undefined,
      author: undefined,
      genre: 'fantasy',
      tone: 'dark',
      chapter_number: 3,
      chapter_title: undefined,
      terminology: [],
      translation_context: [],
      provider: 'gemini',
      two_step: true,
      pronoun_style: 'traditional',
      openai_api_key: undefined,
      gemini_api_key: undefined,
    },
    call: ({ aiApi }) =>
      aiApi.translateAgentic('你好', { novelId: 'n1', chapterNumber: 3, provider: 'gemini' }),
  },
  {
    name: 'initializeContext',
    method: 'post',
    url: '/api/ai/context/initialize',
    body: {
      novel_id: 'n1',
      novel_title: 'Title',
      novel_title_th: 'ชื่อเรื่อง',
      author: 'Author',
      genre: 'fantasy',
      tone: 'dark',
      pronoun_style: 'modern',
    },
    call: ({ aiApi }) =>
      aiApi.initializeContext('n1', 'Title', 'ชื่อเรื่อง', { author: 'Author', pronounStyle: 'modern' }),
  },
  {
    name: 'addChapterContext',
    method: 'post',
    url: '/api/ai/context/add-chapter',
    body: {
      novel_id: 'n1',
      chapter_number: 2,
      chapter_title: 'Two',
      source_text: '原文',
      translated_text: 'คำแปล',
      key_events: [],
    },
    call: ({ aiApi }) => aiApi.addChapterContext('n1', 2, 'Two', '原文', 'คำแปล'),
  },
  {
    name: 'getNovelTerminology',
    method: 'get',
    url: '/api/ai/terminology/a%2Fb%20c',
    call: ({ aiApi }) => aiApi.getNovelTerminology('a/b c'),
  },
];

const mangaCases: Case[] = [
  {
    name: 'translateImage',
    method: 'post',
    url: '/api/ai/manga/translate',
    body: {
      image_base64: 'aW1n',
      source_lang: 'ko',
      target_lang: 'th',
      render_style: 'overlay',
      series_title: '',
      chapter_number: 0,
      characters: [],
      tone: 'casual',
      setting: '',
      provider: undefined,
      model: undefined,
      openai_api_key: undefined,
      gemini_api_key: undefined,
    },
    call: ({ mangaApi }) => mangaApi.translateImage('aW1n'),
  },
  {
    name: 'extractText',
    method: 'post',
    url: '/api/ai/manga/extract-text',
    body: { image_base64: 'aW1n', source_lang: 'ko' },
    call: ({ mangaApi }) => mangaApi.extractText('aW1n'),
  },
  {
    name: 'batchTranslate',
    method: 'post',
    url: '/api/ai/manga/batch-translate',
    body: {
      images: ['YQ==', 'Yg=='],
      source_lang: 'ja',
      target_lang: 'en',
      render_style: 'inpaint',
      series_title: 'Series',
      chapter_start: 7,
      characters: [{ name: 'Mina', personality: 'calm' }],
      tone: 'formal',
      setting: 'school',
      provider: 'gemini',
      model: 'gemini-pro',
      openai_api_key: undefined,
      gemini_api_key: undefined,
    },
    call: ({ mangaApi }) =>
      mangaApi.batchTranslate(['YQ==', 'Yg=='], {
        sourceLang: 'ja',
        targetLang: 'en',
        renderStyle: 'inpaint',
        seriesTitle: 'Series',
        chapterStart: 7,
        characters: [{ name: 'Mina', personality: 'calm' }],
        tone: 'formal',
        setting: 'school',
        provider: 'gemini',
        model: 'gemini-pro',
      }),
  },
  {
    name: 'fetchFromUrl',
    method: 'post',
    url: '/api/ai/manga/fetch',
    body: { url: 'https://example.com/manga/1', source_lang: 'ja' },
    call: ({ mangaApi }) => mangaApi.fetchFromUrl('https://example.com/manga/1', 'ja'),
  },
  {
    name: 'translateFromUrl',
    method: 'post',
    url: '/api/ai/manga/translate-url',
    body: {
      url: 'https://example.com/manga/1',
      source_lang: 'ko',
      render_style: 'overlay',
      series_title: '',
      tone: 'casual',
      provider: undefined,
      model: undefined,
      openai_api_key: undefined,
      gemini_api_key: undefined,
    },
    call: ({ mangaApi }) => mangaApi.translateFromUrl('https://example.com/manga/1'),
  },
  {
    name: 'getSupportedLanguages',
    method: 'get',
    url: '/api/ai/manga/supported-languages',
    call: ({ mangaApi }) => mangaApi.getSupportedLanguages(),
  },
  {
    name: 'getSupportedSites',
    method: 'get',
    url: '/api/ai/manga/supported-sites',
    call: ({ mangaApi }) => mangaApi.getSupportedSites(),
  },
  {
    name: 'healthCheck',
    method: 'get',
    url: '/api/ai/manga/health',
    call: ({ mangaApi }) => mangaApi.healthCheck(),
  },
];

function describeCases(title: string, cases: Case[]) {
  describe(title, () => {
    describe.each(cases)('$name', ({ method, url, body, call }) => {
      const other = method === 'get' ? 'post' : 'get';

      it(`sends one ${method.toUpperCase()} to ${url} and returns the response body`, async () => {
        const api = await loadApi();
        const payload = { terms: [{ original: '道', translation: 'เต๋า' }], marker: url };
        mockInstance[method].mockResolvedValue({ data: payload });

        const result = await call(api);

        expect(mockInstance[method]).toHaveBeenCalledTimes(1);
        const args = mockInstance[method].mock.calls[0];
        expect(args).toEqual(method === 'get' ? [url] : [url, body]);
        // extractTerminology is the one call that unwraps a field of the body.
        expect(result).toEqual(url.endsWith('/extract-terminology') ? payload.terms : payload);

        // Only the backend client is used: no other verb, no bare axios call.
        expect(mockInstance[other]).not.toHaveBeenCalled();
        expect(mockInstance.put).not.toHaveBeenCalled();
        expect(mockInstance.delete).not.toHaveBeenCalled();
        expect(mockAxiosGet).not.toHaveBeenCalled();
        expect(mockAxiosPost).not.toHaveBeenCalled();
      });

      it('rejects with the axios error untouched, so callers can read the status', async () => {
        const api = await loadApi();
        const error = httpError(502, 'ai-service unavailable');
        mockInstance[method].mockRejectedValue(error);

        const failure = await call(api).then(
          () => undefined,
          (caught: unknown) => caught
        );

        expect(failure).toBe(error);
        expect((failure as typeof error).response.status).toBe(502);
        // No retry and no fallback request after a failure.
        expect(mockInstance[method]).toHaveBeenCalledTimes(1);
        expect(mockInstance[other]).not.toHaveBeenCalled();
      });
    });
  });
}

describe('@/lib/api AI and manga calls', () => {
  let prevDirectUrl: string | undefined;

  beforeEach(() => {
    prevDirectUrl = process.env.NEXT_PUBLIC_AI_DIRECT_URL;
    delete process.env.NEXT_PUBLIC_AI_DIRECT_URL;
  });

  afterEach(() => {
    if (prevDirectUrl === undefined) {
      delete process.env.NEXT_PUBLIC_AI_DIRECT_URL;
    } else {
      process.env.NEXT_PUBLIC_AI_DIRECT_URL = prevDirectUrl;
    }
  });

  describeCases('aiApi', aiCases);
  describeCases('mangaApi', mangaCases);

  it('covers every method aiApi and mangaApi export', async () => {
    const { aiApi, mangaApi } = await loadApi();

    expect(aiCases.map((c) => c.name).sort()).toEqual(Object.keys(aiApi).sort());
    expect(mangaCases.map((c) => c.name).sort()).toEqual(Object.keys(mangaApi).sort());
  });

  describe('request options', () => {
    it('translateAgentic forwards the caller options and can turn two-step off', async () => {
      const { aiApi } = await loadApi();
      mockInstance.post.mockResolvedValue({ data: {} });
      const terminology = [
        { original: '道', term: 'Dao', translation: 'เต๋า', type: 'concept', description: '', confidence: 0.9 },
      ];
      const translationContext = [{ chapter_number: 1, source_text: '一', translated_text: 'หนึ่ง' }];

      await aiApi.translateAgentic('你好', {
        novelTitle: 'Title',
        novelTitleTh: 'ชื่อเรื่อง',
        author: 'Author',
        genre: 'romance',
        tone: 'light',
        chapterTitle: 'One',
        terminology,
        translationContext,
        twoStep: false,
        pronounStyle: 'modern',
      });

      expect(mockInstance.post).toHaveBeenCalledWith(
        '/api/ai/translate/agentic',
        expect.objectContaining({
          novel_title: 'Title',
          novel_title_th: 'ชื่อเรื่อง',
          author: 'Author',
          genre: 'romance',
          tone: 'light',
          chapter_title: 'One',
          terminology,
          translation_context: translationContext,
          two_step: false,
          pronoun_style: 'modern',
        })
      );
    });

    it('addChapterContext sends the key events it is given', async () => {
      const { aiApi } = await loadApi();
      mockInstance.post.mockResolvedValue({ data: { success: true, chapter_number: 2 } });

      await aiApi.addChapterContext('n1', 2, 'Two', '原文', 'คำแปล', ['duel', 'escape']);

      expect(mockInstance.post).toHaveBeenCalledWith(
        '/api/ai/context/add-chapter',
        expect.objectContaining({ key_events: ['duel', 'escape'] })
      );
    });

    it('mangaApi.translateImage forwards the caller options over the defaults', async () => {
      const { mangaApi } = await loadApi();
      mockInstance.post.mockResolvedValue({ data: {} });

      await mangaApi.translateImage('aW1n', {
        sourceLang: 'ja',
        targetLang: 'en',
        renderStyle: 'inpaint',
        seriesTitle: 'Series',
        chapterNumber: 12,
        characters: [{ name: 'Mina', personality: 'calm' }],
        tone: 'formal',
        setting: 'school',
        provider: 'openai',
        model: 'gpt-6-luna',
      });

      expect(mockInstance.post).toHaveBeenCalledWith(
        '/api/ai/manga/translate',
        expect.objectContaining({
          source_lang: 'ja',
          target_lang: 'en',
          render_style: 'inpaint',
          series_title: 'Series',
          chapter_number: 12,
          characters: [{ name: 'Mina', personality: 'calm' }],
          tone: 'formal',
          setting: 'school',
          provider: 'openai',
          model: 'gpt-6-luna',
        })
      );
    });

    it('mangaApi.translateFromUrl forwards the caller options over the defaults', async () => {
      const { mangaApi } = await loadApi();
      mockInstance.post.mockResolvedValue({ data: {} });

      await mangaApi.translateFromUrl('https://example.com/manga/1', {
        sourceLang: 'zh',
        renderStyle: 'inpaint',
        seriesTitle: 'Series',
        tone: 'formal',
        provider: 'gemini',
        model: 'gemini-pro',
      });

      expect(mockInstance.post).toHaveBeenCalledWith('/api/ai/manga/translate-url', {
        url: 'https://example.com/manga/1',
        source_lang: 'zh',
        render_style: 'inpaint',
        series_title: 'Series',
        tone: 'formal',
        provider: 'gemini',
        model: 'gemini-pro',
        openai_api_key: undefined,
        gemini_api_key: undefined,
      });
    });
  });

  describe('local-only direct URL', () => {
    it('drops the /api/ai prefix for manga calls and uses a client without cookies', async () => {
      process.env.NEXT_PUBLIC_AI_DIRECT_URL = 'http://127.0.0.1:8000';
      // A second client for the direct URL, so a call that went through the
      // cookie-carrying backend client instead would be caught.
      const directInstance = { get: vi.fn(), post: vi.fn() };
      const { mangaApi, AI_PROXY_PATH } = await loadApi((config) =>
        config?.withCredentials ? mockInstance : directInstance
      );
      directInstance.get.mockResolvedValue({ data: { status: 'ok' } });
      directInstance.post.mockResolvedValue({ data: { regions: [], extracted_text: '' } });

      await mangaApi.healthCheck();
      await mangaApi.extractText('aW1n', 'ja');

      expect(AI_PROXY_PATH).toBe('');
      expect(mockCreate).toHaveBeenCalledWith({ baseURL: 'http://127.0.0.1:8000' });
      expect(directInstance.get.mock.calls).toEqual([['/manga/health']]);
      expect(directInstance.post.mock.calls).toEqual([
        ['/manga/extract-text', { image_base64: 'aW1n', source_lang: 'ja' }],
      ]);
      expect(mockInstance.get).not.toHaveBeenCalled();
      expect(mockInstance.post).not.toHaveBeenCalled();
    });

    it('keeps manga calls on the backend client when the direct URL is not set', async () => {
      const directInstance = { get: vi.fn(), post: vi.fn() };
      const { mangaApi } = await loadApi((config) =>
        config?.withCredentials ? mockInstance : directInstance
      );
      mockInstance.get.mockResolvedValue({ data: { status: 'ok' } });

      await mangaApi.healthCheck();

      expect(mockCreate).toHaveBeenCalledTimes(1);
      expect(mockCreate).toHaveBeenCalledWith(expect.objectContaining({ withCredentials: true }));
      expect(mockInstance.get.mock.calls).toEqual([['/api/ai/manga/health']]);
      expect(directInstance.get).not.toHaveBeenCalled();
    });
  });
});
