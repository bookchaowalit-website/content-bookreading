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

function putHere(novelId: string, userId: string | undefined, chapterNumber: number): void {
  try {
    localStorage.setItem(key(novelId, userId), JSON.stringify({ chapterNumber, lastRead: Date.now() }));
  } catch {
    // This browser has no room or keeps nothing: the account still has the place
  }
}

/** Keeps the place in this browser: for a reader who is not signed in, or until the account has it. */
export function keepPlace(novelId: string, chapterNumber: number): void {
  putHere(novelId, currentUserId(), chapterNumber);
}

/**
 * The account has this place now, so the one in this browser is no longer needed. A save that arrives late, after the
 * reader went on, leaves the place here the newer one.
 */
export function placeSaved(userId: string, novelId: string, chapterNumber: number): void {
  const here = placeHere(novelId, userId);
  if (!here) return;
  if (here.chapterNumber === chapterNumber) localStorage.removeItem(key(novelId, userId));
  else putHere(novelId, userId, here.chapterNumber);
}

/**
 * The chapter the reader was at last, undefined when the novel is new to them. Throws when the server did not say:
 * opening the first chapter then would replace the place it keeps. A place without a reader's name is not used for one
 * who is signed in: it may be someone else's.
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
      // The session ended: nothing is saved either, so a place in this browser will do
      if ((err as { response?: { status?: number } }).response?.status !== 401 || !here) throw err;
    }
  }
  return here?.chapterNumber;
}

/** The chapter this browser remembers by itself, for reading without a network. */
export const placeInBrowser = (novelId: string) => placeHere(novelId, currentUserId())?.chapterNumber;
