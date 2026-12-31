import type { AgenticReport, AIProvider } from './translationResult';
import axios from 'axios';

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:8080';

// Create axios instance with cookie-based auth
// The browser automatically sends cookies for same-origin requests
export const apiClient = axios.create({
  baseURL: BACKEND_URL,
  withCredentials: true, // Important: send cookies with requests
});

// ai-service is reached through the backend (`/api/ai/*`), which checks the
// user's session and adds the server-side AI_SERVICE_TOKEN; the browser never
// holds that token. NEXT_PUBLIC_AI_DIRECT_URL is a local-only escape hatch
// (scripts/read-local.sh, no Go backend, ai-service without a token). Never
// set it in a deployed build.
const AI_DIRECT_URL = process.env.NEXT_PUBLIC_AI_DIRECT_URL || '';
export const AI_PROXY_PATH = AI_DIRECT_URL ? '' : '/api/ai';
const aiClient = AI_DIRECT_URL ? axios.create({ baseURL: AI_DIRECT_URL }) : apiClient;

// Fallback to localStorage token if no cookie (for development)
if (typeof window !== 'undefined') {
  apiClient.interceptors.request.use((config) => {
    const token = localStorage.getItem('token');
    if (token && !config.headers.Authorization) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  });
}

/**
 * Authorization header for raw fetch() calls. The session normally travels in
 * the same-origin HTTP-only cookie; a dev token in localStorage is added only
 * when present, so we never send "Bearer null".
 */
export function authHeader(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  const token = window.localStorage.getItem('token');
  return token && token !== 'null' && token !== 'undefined'
    ? { Authorization: `Bearer ${token}` }
    : {};
}

export interface User {
  id: string;
  email: string;
  name: string;
  avatar_url: string;
  subscription_plan: string;
  subscription_status: string;
  /** 'user' or 'admin' (backend migration 009). Admins moderate the review queue. */
  role?: 'user' | 'admin' | string;
  created_at: string;
}

/** True only for an account the backend reports as admin. */
export function isAdminUser(user: Pick<User, 'role'> | null | undefined): boolean {
  return user?.role === 'admin';
}

export interface Novel {
  id: string;
  title: string;
  original_title: string;
  source_url: string;
  source_language: string;
  target_language: string;
  author: string;
  description: string;
  cover_image_url: string;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface Chapter {
  id: string;
  novel_id: string;
  chapter_number: number;
  title: string;
  original_title: string;
  source_url: string;
  content: string;
  original_content: string;
  word_count: number;
  is_translated: boolean;
  is_scraped: boolean;
  created_at: string;
  updated_at: string;
  translation_report?: AgenticReport; // how `content` was made; absent when nothing is known
}

export interface Terminology {
  id: string;
  novel_id: string;
  term: string;
  original_term: string;
  translation: string;
  term_type: string;
  description: string;
  is_auto_generated: boolean;
  confidence_score: number;
  created_at: string;
  updated_at: string;
}

export interface ScrapedChapter {
  chapter_number: number;
  title: string;
  original_title: string;
  url: string;
  content: string;
}

export interface ScrapeResponse {
  title: string;
  original_title: string;
  author: string;
  description: string;
  cover_image_url: string;
  chapters: ScrapedChapter[];
}

export interface ExtractedTerm {
  original: string;
  term: string;
  translation: string;
  type: string;
  description: string;
  confidence: number;
}

export interface LibraryNovel {
  id: string;
  novel_id: string;
  title: string;
  author: string;
  reading_progress: number;
  last_chapter_read: number;
  saved_at: string;
  last_read_at: string;
}

export interface UserTerminology {
  id: string;
  user_id: string;
  original_term: string;
  translation: string;
  term_type: string;
  description: string;
  created_at: string;
  updated_at: string;
}

// Auth API
export const authApi = {
  async register(email: string, password: string, name: string): Promise<{ user: User; token: string }> {
    const response = await apiClient.post('/api/auth/register', { email, password, name });
    return response.data.data;
  },

  async login(email: string, password: string): Promise<{ user: User; token: string }> {
    const response = await apiClient.post('/api/auth/login', { email, password });
    return response.data.data;
  },

  /** The answer is the same whether or not the address has an account. */
  async forgotPassword(email: string): Promise<void> {
    await apiClient.post('/api/auth/forgot-password', { email });
  },

  async resetPassword(token: string, password: string): Promise<void> {
    await apiClient.post('/api/auth/reset-password', { token, password });
  },

  async getMe(): Promise<User> {
    const response = await apiClient.get('/api/users/me');
    return response.data.data;
  },

  async updateUser(data: { name?: string; avatar_url?: string }): Promise<User> {
    const response = await apiClient.put('/api/users/me/update', data);
    return response.data.data;
  },

  async deleteUser(): Promise<void> {
    await apiClient.delete('/api/users/me/delete');
  },
};

// Library API: the novels the signed-in reader has opened, kept on the server
export const libraryApi = {
  async list(): Promise<LibraryNovel[]> {
    const response = await apiClient.get('/api/library');
    return response.data.data || [];
  },

  /** Adding one that is there already only renews its title. */
  async add(novel: { novel_id: string; title: string; author?: string; chapter_number?: number }): Promise<void> {
    await apiClient.post('/api/library', novel);
  },

  async clear(): Promise<void> {
    await apiClient.delete('/api/library', { params: { all: true } });
  },

  async remove(novelId: string): Promise<void> {
    await apiClient.delete('/api/library', { params: { novel_id: novelId } });
  },
};

// The names and terms every chapter of a novel is translated with. Changing them is admin only.
export interface GlossaryTerm {
  original: string;
  translation: string;
  type?: string;
  description?: string;
  suggested?: boolean; // an AI chose the spelling, nobody has confirmed it
}

// What a translator must remember between chapters: who is who, and the story so far.
export interface Story {
  people: { name: string; who: string }[];
  so_far: string;
}

export interface ChapterStory {
  chapter_number: number;
  story: Story;
}

export const storyApi = {
  // Of the closest chapter before this one that has it
  async before(novelId: string, chapterNumber: number): Promise<ChapterStory | null> {
    const response = await apiClient.get('/api/chapters/story', { params: { novel_id: novelId, chapter_number: chapterNumber } });
    return response.data.data ?? null;
  },

  // Admin only
  async save(chapterId: string, story: Story): Promise<void> {
    await apiClient.post('/api/chapters/story', { chapter_id: chapterId, story });
  },
};

export const novelTermsApi = {
  async list(novelId: string): Promise<Terminology[]> {
    const response = await apiClient.get('/api/novels/terms', { params: { novel_id: novelId } });
    return response.data.data;
  },

  // `suggested`: found by the AI, so it never replaces a term the novel already has. Answers with the whole glossary.
  async save(novelId: string, terms: GlossaryTerm[], suggested = false): Promise<Terminology[]> {
    const response = await apiClient.post('/api/novels/terms', {
      novel_id: novelId,
      terms: terms.map(term => ({
        original_term: term.original,
        translation: term.translation,
        term_type: term.type,
        description: term.description,
      })),
      suggested,
    });
    return response.data.data;
  },

  async remove(id: string): Promise<void> {
    await apiClient.delete('/api/novels/terms', { params: { id } });
  },
};

// Terminology API
export const terminologyApi = {
  async getTerminology(): Promise<UserTerminology[]> {
    const response = await apiClient.get('/api/terminology');
    return response.data.data;
  },

  async addTerminology(term: Omit<UserTerminology, 'id' | 'user_id' | 'created_at' | 'updated_at'>): Promise<UserTerminology> {
    const response = await apiClient.post('/api/terminology', term);
    return response.data.data;
  },

  async deleteTerminology(id: string): Promise<void> {
    await apiClient.delete(`/api/terminology?id=${id}`);
  },
};

// Novel API
export const novelApi = {
  async listNovels(limit = 20, offset = 0, status = ''): Promise<{ novels: Novel[]; total: number }> {
    const params = new URLSearchParams();
    params.append('limit', limit.toString());
    params.append('offset', offset.toString());
    if (status) params.append('status', status);
    const response = await apiClient.get(`/api/novels?${params.toString()}`);
    return response.data.data;
  },

  async getNovel(id: string): Promise<Novel> {
    const response = await apiClient.get(`/api/novels/detail?id=${id}`);
    return response.data.data;
  },

  async scrapeNovel(url: string, sourceLang = 'zh', targetLang = 'th', novelId = ''): Promise<{ novel_id: string; chapters_scraped: number }> {
    const response = await apiClient.post('/api/novels', {
      url,
      source_lang: sourceLang,
      target_lang: targetLang,
      novel_id: novelId,
    });
    return response.data.data;
  },
};

// Chapter API
export const chapterApi = {
  /** One page of chapters. `around`: the page that has this chapter number, wherever the gaps in the numbers are. */
  async listChapters(novelId: string, limit = 50, offset = 0, around?: number): Promise<{ chapters: Chapter[]; total: number; offset: number }> {
    const params = new URLSearchParams();
    params.append('novel_id', novelId);
    params.append('limit', limit.toString());
    params.append('offset', offset.toString());
    if (around !== undefined) params.append('around', around.toString());
    const response = await apiClient.get(`/api/chapters?${params.toString()}`);
    return { offset, ...response.data.data };
  },

  async getChapter(id: string): Promise<Chapter> {
    const response = await apiClient.get(`/api/chapters/detail?id=${id}`);
    return response.data.data;
  },

  async getChapterByNumber(novelId: string, chapterNumber: number): Promise<Chapter> {
    const params = new URLSearchParams();
    params.append('novel_id', novelId);
    params.append('chapter_number', chapterNumber.toString());
    const response = await apiClient.get(`/api/chapters/by-number?${params.toString()}`);
    return response.data.data;
  },

  async translateChapter(id: string, targetLang = 'th', useContext = false): Promise<Chapter> {
    const response = await apiClient.post(`/api/chapters/translate?id=${id}`, {
      target_lang: targetLang,
      use_context: useContext,
    });
    return response.data.data;
  },

  // Save a translation made in the browser as the chapter text every reader sees (admin only).
  async saveTranslation(id: string, translatedText: string, report: AgenticReport): Promise<Chapter> {
    const response = await apiClient.post(`/api/chapters/translate?id=${id}`, {
      target_lang: 'th',
      translated_text: translatedText,
      model_used: report.model_used,
      report,
    });
    return response.data.data;
  },
};

export interface TranslationQueue {
  from_chapter: number;
  status: 'running' | 'paused' | 'done';
  /** Why it is paused, or why the last try failed. */
  reason: string;
  translated: number;
  tokens_used: number;
  max_tokens: number;
}

export interface TranslationQueueState {
  queue: TranslationQueue | null;
  /** The next one to translate; 0 when nothing is left. */
  next_chapter: number;
  remaining: number;
  /** The most tokens a start now may use. */
  allowance: number;
}

export interface TranslationQueueOptions {
  novel_title?: string;
  novel_title_th?: string;
  author?: string;
  genre: string;
  tone: string;
  pronoun_style: string;
  provider: AIProvider;
}

/** The server translates chapters ahead, one after another, with no page open (admin only). */
export const translationQueueApi = {
  async get(novelId: string, fromChapter: number): Promise<TranslationQueueState> {
    const response = await apiClient.get('/api/translation-queue', { params: { novel_id: novelId, from_chapter: fromChapter } });
    return response.data.data;
  },

  async start(novelId: string, fromChapter: number, options: TranslationQueueOptions): Promise<void> {
    await apiClient.post('/api/translation-queue', { novel_id: novelId, action: 'start', from_chapter: fromChapter, options });
  },

  async pause(novelId: string): Promise<void> {
    await apiClient.post('/api/translation-queue', { novel_id: novelId, action: 'pause' });
  },
};

export interface OwnTranslation {
  content: string;
  translation_report?: AgenticReport;
}

/** The signed-in reader's own translations; no other reader sees them. */
export const myTranslationApi = {
  /** readerId is whose page asks; both calls answer 409 when someone else is signed in by now. */
  async get(chapterId: string, readerId?: string): Promise<OwnTranslation | null> {
    const response = await apiClient.get('/api/my-translations', { params: { chapter_id: chapterId, reader_id: readerId } });
    return response.data.data ?? null;
  },

  async save(chapterId: string, translatedText: string, report: AgenticReport, readerId?: string): Promise<void> {
    await apiClient.post('/api/my-translations', {
      chapter_id: chapterId, translated_text: translatedText, report, reader_id: readerId,
    });
  },
};

// Translation History API
export interface TranslationHistoryItem {
  id: string;
  chapter_id: string;
  source_text: string;
  translated_text: string;
  source_language: string;
  target_language: string;
  model_used: string;
  tokens_used: number;
  created_at: string;
}

export const translationApi = {
  // Get translation history for a novel or chapter
  async getHistory(options: { novelId?: string; chapterId?: string; limit?: number; offset?: number }): Promise<{
    histories: TranslationHistoryItem[];
    total?: number;
  }> {
    const params = new URLSearchParams();
    if (options.novelId) params.append('novel_id', options.novelId);
    if (options.chapterId) params.append('chapter_id', options.chapterId);
    if (options.limit) params.append('limit', options.limit.toString());
    if (options.offset) params.append('offset', options.offset.toString());
    const response = await apiClient.get(`/api/translations/history?${params.toString()}`);
    return response.data.data;
  },
};

// AI Service API
export const aiApi = {
  // Scrape novel/chapter from URL
  async scrapeNovel(url: string, sourceLang = 'zh'): Promise<ScrapeResponse> {
    const response = await aiClient.post(`${AI_PROXY_PATH}/scrape`, {
      url,
      source_lang: sourceLang,
    });
    return response.data;
  },

  // Fetch single chapter content on-demand
  async fetchChapterContent(url: string): Promise<{ content: string; chapter_number: number; title: string }> {
    const response = await aiClient.post(`${AI_PROXY_PATH}/chapter`, {
      url,
    });
    return response.data;
  },

  // Translate content
  async translateContent(
    text: string,
    sourceLang = 'zh',
    targetLang = 'th',
    terminology: GlossaryTerm[] = [],
    novelId?: string
  ): Promise<{ translated_text: string; model_used: string }> {
    const response = await aiClient.post(`${AI_PROXY_PATH}/translate`, {
      text,
      source_lang: sourceLang,
      target_lang: targetLang,
      novel_id: novelId,
      terminology,
    });
    return response.data;
  },

  // Names in a chapter that the glossary does not have, each with one Thai spelling
  async findNames(
    text: string,
    terminology: GlossaryTerm[],
    options: { novelId?: string; story?: Story; provider: 'openai' | 'gemini'; openaiApiKey?: string; geminiApiKey?: string }
  ): Promise<{ names: GlossaryTerm[]; tokens_used: number; failed_reason?: string | null }> {
    const response = await aiClient.post(`${AI_PROXY_PATH}/names/find`, {
      text,
      novel_id: options.novelId,
      terminology,
      story: options.story,
      provider: options.provider,
      openai_api_key: options.openaiApiKey,
      gemini_api_key: options.geminiApiKey,
    });
    return response.data;
  },

  // The story up to the chapter before (`story`) with this chapter added
  async updateStory(
    text: string,
    terminology: GlossaryTerm[],
    options: { novelId?: string; story?: Story; provider: 'openai' | 'gemini'; openaiApiKey?: string; geminiApiKey?: string }
  ): Promise<{ story: Story | null; tokens_used: number; failed_reason?: string | null }> {
    const response = await aiClient.post(`${AI_PROXY_PATH}/story/update`, {
      text,
      novel_id: options.novelId,
      terminology,
      story: options.story,
      provider: options.provider,
      openai_api_key: options.openaiApiKey,
      gemini_api_key: options.geminiApiKey,
    });
    return response.data;
  },

  // Extract terminology from text
  async extractTerminology(
    text: string,
    sourceLang = 'zh',
    targetLang = 'th'
  ): Promise<ExtractedTerm[]> {
    const response = await aiClient.post(`${AI_PROXY_PATH}/extract-terminology`, {
      text,
      source_lang: sourceLang,
      target_lang: targetLang,
    });
    return response.data.terms;
  },

  // Get pre-defined terminology
  async getKnownTerminology(): Promise<{ novel: string; terminology: ExtractedTerm[] }> {
    const response = await aiClient.get(`${AI_PROXY_PATH}/terminology/known`);
    return response.data;
  },

  // Agentic AI Translation with full context
  async translateAgentic(
    text: string,
    options: {
      novelId?: string;
      novelTitle?: string;
      novelTitleTh?: string;
      author?: string;
      genre?: string;
      tone?: string;
      chapterNumber?: number;
      chapterTitle?: string;
      terminology?: GlossaryTerm[];
      story?: Story; // see storyForTranslating
      translationContext?: { chapter_number: number; source_text: string; translated_text: string }[];
      provider?: 'openai' | 'gemini';
      twoStep?: boolean;
      pronounStyle?: 'traditional' | 'modern';
      openaiApiKey?: string;
      geminiApiKey?: string;
    } = {}
  ): Promise<{
    translated_text: string;
    literal_translation?: string;
    polished_translation?: string;
    model_used: string;
    provider: string;
    tokens_used: number;
    terms_applied: string[];
    quality_score?: number | null; // 0-100
    grade?: string | null;
    issues?: string[];
    incomplete?: boolean; // part of the source is probably missing
    unpolished?: boolean; // the second pass failed for some part
    total_chunks?: number;
    fallback_chunks?: number; // parts Google Translate did because the model failed
    fallback_reason?: string | null;
  }> {
    const response = await aiClient.post(`${AI_PROXY_PATH}/translate/agentic`, {
      text,
      source_lang: 'zh',
      target_lang: 'th',
      novel_id: options.novelId,
      novel_title: options.novelTitle,
      novel_title_th: options.novelTitleTh,
      author: options.author,
      genre: options.genre || 'fantasy',
      tone: options.tone || 'dark',
      chapter_number: options.chapterNumber,
      chapter_title: options.chapterTitle,
      terminology: options.terminology || [],
      translation_context: options.translationContext || [],
      story: options.story,
      provider: options.provider,
      two_step: options.twoStep !== false,
      pronoun_style: options.pronounStyle || 'traditional',
      openai_api_key: options.openaiApiKey,
      gemini_api_key: options.geminiApiKey,
    });
    return response.data;
  },

  // Initialize novel context for translation
  async initializeContext(
    novelId: string,
    novelTitle: string,
    novelTitleTh: string,
    options: {
      author?: string;
      genre?: string;
      tone?: string;
      pronounStyle?: string;
    } = {}
  ): Promise<{ success: boolean; novel_id: string }> {
    const response = await aiClient.post(`${AI_PROXY_PATH}/context/initialize`, {
      novel_id: novelId,
      novel_title: novelTitle,
      novel_title_th: novelTitleTh,
      author: options.author,
      genre: options.genre || 'fantasy',
      tone: options.tone || 'dark',
      pronoun_style: options.pronounStyle || 'traditional',
    });
    return response.data;
  },

  // Add chapter context
  async addChapterContext(
    novelId: string,
    chapterNumber: number,
    chapterTitle: string,
    sourceText: string,
    translatedText: string,
    keyEvents?: string[]
  ): Promise<{ success: boolean; chapter_number: number }> {
    const response = await aiClient.post(`${AI_PROXY_PATH}/context/add-chapter`, {
      novel_id: novelId,
      chapter_number: chapterNumber,
      chapter_title: chapterTitle,
      source_text: sourceText,
      translated_text: translatedText,
      key_events: keyEvents || [],
    });
    return response.data;
  },

  // Get novel terminology
  async getNovelTerminology(novelId: string): Promise<{
    novel_id: string;
    terms: { original: string; translation: string; type: string; description: string }[];
  }> {
    const response = await aiClient.get(`${AI_PROXY_PATH}/terminology/${encodeURIComponent(novelId)}`);
    return response.data;
  },
};

// Manga Translation API
export interface MangaTextRegion {
  bbox: number[];
  original_text: string;
  translated_text: string;
  confidence: number;
  region_type: string;
  font_size: number;
  is_vertical: boolean;
}

export interface MangaTranslateResponse {
  translated_image_base64: string;
  original_image_base64: string;
  regions: MangaTextRegion[];
  model_used: string;
  provider: string;
  tokens_used: number;
}

export interface MangaExtractTextResponse {
  regions: MangaTextRegion[];
  extracted_text: string;
}

export interface MangaBatchTranslateResponse {
  results: MangaTranslateResponse[];
  total_pages: number;
  successful_pages: number;
  total_tokens_used: number;
}

export interface SupportedLanguage {
  code: string;
  name: string;
  description: string;
}

export interface SupportedRenderStyle {
  code: string;
  name: string;
  description: string;
}

export const mangaApi = {
  // Translate single manga image
  async translateImage(
    imageBase64: string,
    options: {
      sourceLang?: string;
      targetLang?: string;
      renderStyle?: string;
      seriesTitle?: string;
      chapterNumber?: number;
      characters?: { name: string; personality: string }[];
      tone?: string;
      setting?: string;
      provider?: 'openai' | 'gemini';
      model?: string;
      openaiApiKey?: string;
      geminiApiKey?: string;
    } = {}
  ): Promise<MangaTranslateResponse> {
    const response = await aiClient.post(`${AI_PROXY_PATH}/manga/translate`, {
      image_base64: imageBase64,
      source_lang: options.sourceLang || 'ko',
      target_lang: options.targetLang || 'th',
      render_style: options.renderStyle || 'overlay',
      series_title: options.seriesTitle || '',
      chapter_number: options.chapterNumber || 0,
      characters: options.characters || [],
      tone: options.tone || 'casual',
      setting: options.setting || '',
      provider: options.provider,
      model: options.model,
      openai_api_key: options.openaiApiKey,
      gemini_api_key: options.geminiApiKey,
    });
    return response.data;
  },

  // Extract text only (no translation)
  async extractText(
    imageBase64: string,
    sourceLang: string = 'ko'
  ): Promise<MangaExtractTextResponse> {
    const response = await aiClient.post(`${AI_PROXY_PATH}/manga/extract-text`, {
      image_base64: imageBase64,
      source_lang: sourceLang,
    });
    return response.data;
  },

  // Batch translate multiple images
  async batchTranslate(
    images: string[],
    options: {
      sourceLang?: string;
      targetLang?: string;
      renderStyle?: string;
      seriesTitle?: string;
      chapterStart?: number;
      characters?: { name: string; personality: string }[];
      tone?: string;
      setting?: string;
      provider?: 'openai' | 'gemini';
      model?: string;
      openaiApiKey?: string;
      geminiApiKey?: string;
    } = {}
  ): Promise<MangaBatchTranslateResponse> {
    const response = await aiClient.post(`${AI_PROXY_PATH}/manga/batch-translate`, {
      images,
      source_lang: options.sourceLang || 'ko',
      target_lang: options.targetLang || 'th',
      render_style: options.renderStyle || 'overlay',
      series_title: options.seriesTitle || '',
      chapter_start: options.chapterStart || 1,
      characters: options.characters || [],
      tone: options.tone || 'casual',
      setting: options.setting || '',
      provider: options.provider,
      model: options.model,
      openai_api_key: options.openaiApiKey,
      gemini_api_key: options.geminiApiKey,
    });
    return response.data;
  },

  // Fetch manga from URL
  async fetchFromUrl(
    url: string,
    sourceLang: string = 'ko'
  ): Promise<{
    title: string;
    chapter_number: number | null;
    total_pages: number;
    pages: { page_number: number; image_url: string }[];
    source_url: string;
    site_name: string;
  }> {
    const response = await aiClient.post(`${AI_PROXY_PATH}/manga/fetch`, {
      url,
      source_lang: sourceLang,
    });
    return response.data;
  },

  // Translate manga from URL (fetch + translate)
  async translateFromUrl(
    url: string,
    options: {
      sourceLang?: string;
      renderStyle?: string;
      seriesTitle?: string;
      tone?: string;
      provider?: 'openai' | 'gemini';
      model?: string;
      openaiApiKey?: string;
      geminiApiKey?: string;
    } = {}
  ): Promise<{
    title: string;
    chapter_number: number | null;
    total_pages: number;
    site_name: string;
    source_url: string;
    pages: {
      page_number: number;
      translated_base64: string;
      original_base64: string;
      regions_count: number;
      error?: string;
    }[];
  }> {
    const response = await aiClient.post(`${AI_PROXY_PATH}/manga/translate-url`, {
      url,
      source_lang: options.sourceLang || 'ko',
      render_style: options.renderStyle || 'overlay',
      series_title: options.seriesTitle || '',
      tone: options.tone || 'casual',
      provider: options.provider,
      model: options.model,
      openai_api_key: options.openaiApiKey,
      gemini_api_key: options.geminiApiKey,
    });
    return response.data;
  },

  // Get supported languages
  async getSupportedLanguages(): Promise<{
    languages: SupportedLanguage[];
    target_languages: SupportedLanguage[];
    render_styles: SupportedRenderStyle[];
  }> {
    const response = await aiClient.get(`${AI_PROXY_PATH}/manga/supported-languages`);
    return response.data;
  },

  // Get supported sites
  async getSupportedSites(): Promise<{
    sites: {
      name: string;
      domains: string[];
      example: string;
      notes: string;
    }[];
  }> {
    const response = await aiClient.get(`${AI_PROXY_PATH}/manga/supported-sites`);
    return response.data;
  },

  // Health check
  async healthCheck(): Promise<{
    status: string;
    ocr_available: boolean;
    openai_configured: boolean;
    gemini_configured: boolean;
    supported_features: {
      ocr: boolean;
      translation: boolean;
      rendering: boolean;
      batch: boolean;
    };
  }> {
    const response = await aiClient.get(`${AI_PROXY_PATH}/manga/health`);
    return response.data;
  },
};

// Legacy API for backward compatibility
export const api = {
  async scrapeNovel(url: string, sourceLang = 'zh', targetLang = 'th'): Promise<ScrapeResponse> {
    return aiApi.scrapeNovel(url, sourceLang);
  },

  async translateContent(
    text: string,
    sourceLang = 'zh',
    targetLang = 'th'
  ): Promise<{ translated_text: string; model_used: string }> {
    return aiApi.translateContent(text, sourceLang, targetLang);
  },

  async extractTerminology(
    text: string,
    sourceLang = 'zh',
    targetLang = 'th'
  ): Promise<ExtractedTerm[]> {
    return aiApi.extractTerminology(text, sourceLang, targetLang);
  },

  async getKnownTerminology(): Promise<{ novel: string; terminology: ExtractedTerm[] }> {
    return aiApi.getKnownTerminology();
  },
};

export default api;

// Translation review queue (admin/review), proxied through the backend.
export const aiReviewApi = {
  async getPending(limit = 100) {
    const response = await aiClient.get(`${AI_PROXY_PATH}/review/pending`, { params: { limit } });
    return response.data;
  },

  async getStats() {
    const response = await aiClient.get(`${AI_PROXY_PATH}/review/stats`);
    return response.data;
  },

  async approve(itemId: string, reviewer = 'admin') {
    const response = await aiClient.post(`${AI_PROXY_PATH}/review/approve`, { item_id: itemId, reviewer });
    return response.data;
  },

  async edit(itemId: string, editedText: string, reviewer = 'admin') {
    const response = await aiClient.post(`${AI_PROXY_PATH}/review/edit`, {
      item_id: itemId,
      edited_text: editedText,
      reviewer,
    });
    return response.data;
  },

  async reject(itemId: string, notes: string, reviewer = 'admin') {
    const response = await aiClient.post(`${AI_PROXY_PATH}/review/reject`, { item_id: itemId, reviewer, notes });
    return response.data;
  },
};
