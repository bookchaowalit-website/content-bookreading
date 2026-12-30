import { libraryApi } from '@/lib/api';

const OLD_LIST = 'novelLibrary';
const DONE = 'novelLibraryUploaded';

/**
 * The library used to live only in this browser. Its list goes to the server once, for the first reader who signs in
 * here afterwards. The mark stops a novel deleted later from coming back, and the next reader of a shared browser
 * from getting it too. Throws when the server did not take it; the next visit tries again.
 */
export async function uploadOldLibrary(): Promise<void> {
  if (localStorage.getItem(DONE)) return;
  let old: any[] = [];
  try {
    const saved = JSON.parse(localStorage.getItem(OLD_LIST) || '[]');
    if (Array.isArray(saved)) old = saved;
  } catch {
    // Not readable: nothing to bring over
  }
  for (const novel of old) {
    const id = novel?.novelId || novel?.id;
    if (!id) continue;
    try {
      await libraryApi.add({
        novel_id: String(id),
        title: String(novel.title || '').slice(0, 500),
        author: novel.author && novel.author !== 'Unknown Author' ? String(novel.author).slice(0, 255) : '',
        chapter_number: Math.trunc(Number(novel.chapterNumber)) || 0,
      });
    } catch (err: any) {
      if (err.response?.status !== 400) throw err; // One it refuses would block the rest for ever
    }
  }
  localStorage.setItem(DONE, '1');
}
