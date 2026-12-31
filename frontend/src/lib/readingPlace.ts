import { getNovelProgress } from '@/lib/new-api';
import { currentUserId } from '@/lib/session';

/** One place per reader: this browser may be used by more than one. */
const key = (novelId: string, userId?: string) => `progress_${novelId}${userId ? `_${userId}` : ''}`;

function placeHere(novelId: string, userId?: string): { chapterNumber: number; lastRead?: number } | undefined {
  try {
    const here = JSON.parse(localStorage.getItem(key(novelId, userId)) || 'null');
    return typeof here?.chapterNumber === 'number' ? here : undefined;
  } catch {
    return undefined;
  }
}

/** Keeps the place in this browser: for a reader who is not signed in, or until the account has it. */
export function keepPlace(novelId: string, chapterNumber: number): void {
  localStorage.setItem(key(novelId, currentUserId()), JSON.stringify({ chapterNumber, lastRead: Date.now() }));
}

/**
 * The account has this place now, so the one in this browser is no longer needed. A save that arrives late, after the
 * reader went on, leaves the place here the newer one.
 */
export function placeSaved(userId: string, novelId: string, chapterNumber: number): void {
  const here = placeHere(novelId, userId);
  if (!here) return;
  if (here.chapterNumber === chapterNumber) localStorage.removeItem(key(novelId, userId));
  else localStorage.setItem(key(novelId, userId), JSON.stringify({ ...here, lastRead: Date.now() }));
}

/**
 * The chapter the reader was at last, undefined when the novel is new to them. Throws when the server did not say:
 * opening the first chapter then would replace the place it keeps.
 */
export async function lastPlace(novelId: string): Promise<number | undefined> {
  const userId = currentUserId();
  const here = placeHere(novelId, userId);
  if (userId) {
    try {
      const kept = (await getNovelProgress(userId, novelId)).data;
      // The one here is newer when its save did not get through
      if (kept && !(here?.lastRead && here.lastRead > Date.parse(kept.last_read_at))) return kept.chapter_number;
    } catch (err) {
      // Signed out meanwhile: nothing is saved either, so the place in this browser will do
      if ((err as { response?: { status?: number } }).response?.status !== 401) throw err;
    }
  }
  return here?.chapterNumber;
}
