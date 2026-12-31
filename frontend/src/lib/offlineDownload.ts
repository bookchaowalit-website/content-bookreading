import { AI_PROXY_PATH, aiApi, chapterApi, myTranslationApi, type Chapter } from '@/lib/api';
import { currentUserId } from '@/lib/session';
import { offlineStorage } from '@/lib/offline-storage';

// The server takes 100 requests a minute from one address, and the reader may go on reading meanwhile.
export const PAUSE_MS = 900;
const PAGE = 50;
const TRIES = 3;

const byGoogle = (model?: string) => model === 'google-translate';
const pause = (ms: number) => new Promise(done => setTimeout(done, ms));

/** Too many requests: once more when the minute is over, instead of a hole in the kept chapters. */
async function patiently<T>(ask: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  for (let tries = 1; ; tries++) {
    try {
      return await ask();
    } catch (err) {
      const status = (err as { response?: { status?: number } } | null)?.response?.status;
      if (status !== 429 || tries === TRIES || signal?.aborted) throw err;
      for (let waited = 0; waited < 60 && !signal?.aborted; waited++) await pause(1000);
    }
  }
}

/** The translation that the reading room shows: the reader's own, unless it is Google's and everyone's is not. */
async function translationOf(chapter: Chapter): Promise<string> {
  const shared = chapter.is_translated ? chapter.content || '' : '';
  if (!AI_PROXY_PATH) return shared;
  const own = await myTranslationApi.get(chapter.id, currentUserId());
  if (!own) return shared;
  return shared && byGoogle(own.translation_report?.model_used) && !byGoogle(chapter.translation_report?.model_used) ? shared : own.content;
}

export interface DownloadResult {
  saved: number;
  failed: number;
  stopped: boolean;
}

/** Keeps `count` chapters from chapter number `from` on. Chapters saved before an error or a stop stay saved. */
export async function downloadChapters(
  novel: { id: string; title: string; author: string },
  { from, count, onProgress, signal }: { from: number; count: number; onProgress?: (done: number, of: number) => void; signal?: AbortSignal },
): Promise<DownloadResult> {
  const result: DownloadResult = { saved: 0, failed: 0, stopped: false };
  const reader = currentUserId(); // Another tab may sign someone else in: nothing of this reader is kept as theirs
  let page = await patiently(() => chapterApi.listChapters(novel.id, PAGE, 0, from), signal);
  let at = page.chapters.findIndex(ch => ch.chapter_number >= from);
  if (at < 0) return result;
  const wanted = Math.min(count, page.total - page.offset - at);
  while (result.saved + result.failed < wanted) {
    if (signal?.aborted) return { ...result, stopped: true };
    if (at >= page.chapters.length) {
      const next = page.offset + page.chapters.length;
      page = await patiently(() => chapterApi.listChapters(novel.id, PAGE, next), signal);
      at = 0;
      if (page.chapters.length === 0) break;
    }
    const chapter = page.chapters[at];
    try {
      const content = chapter.original_content || (chapter.source_url ? (await patiently(() => aiApi.fetchChapterContent(chapter.source_url), signal)).content : '');
      const translatedContent = await patiently(() => translationOf(chapter), signal);
      if (signal?.aborted || currentUserId() !== reader) return { ...result, stopped: true };
      if (!content && !translatedContent) throw new Error('no text');
      await offlineStorage.saveChapter({
        novelId: novel.id,
        chapterNumber: chapter.chapter_number,
        place: page.offset + at + 1,
        chapterCount: page.total,
        novelTitle: novel.title,
        novelAuthor: novel.author,
        title: chapter.title,
        originalTitle: chapter.original_title,
        content,
        translatedContent,
      });
      result.saved++;
    } catch (err) {
      if ((err as { name?: string } | null)?.name === 'QuotaExceededError') throw err; // The next one has no room either
      console.error('Failed to keep a chapter:', chapter.chapter_number, err);
      result.failed++;
    }
    at++;
    onProgress?.(result.saved + result.failed, wanted);
    if (result.saved + result.failed < wanted) await pause(PAUSE_MS);
  }
  return result;
}
