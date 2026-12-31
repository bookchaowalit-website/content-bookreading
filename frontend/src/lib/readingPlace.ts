import { getNovelProgress } from '@/lib/new-api';
import { currentUserId } from '@/lib/session';

/** One place per reader: this browser may be used by more than one. */
const key = (novelId: string, userId?: string) => `progress_${novelId}${userId ? `_${userId}` : ''}`;

/** Keeps the place in this browser too: for a reader who is not signed in, or whose account does not have it yet. */
export function keepPlace(novelId: string, chapterNumber: number): void {
  localStorage.setItem(key(novelId, currentUserId()), JSON.stringify({ chapterNumber, lastRead: Date.now() }));
}

/**
 * The chapter the reader was at last, undefined when the novel is new to them. Throws when the server did not say:
 * opening the first chapter then would replace the place it keeps.
 */
export async function lastPlace(novelId: string): Promise<number | undefined> {
  const userId = currentUserId();
  if (userId) {
    try {
      const kept = (await getNovelProgress(userId, novelId)).data?.chapter_number;
      if (kept !== undefined && kept !== null) return kept; // A prologue is chapter 0
    } catch (err) {
      // Signed out meanwhile: nothing is saved either, so the place in this browser will do
      if ((err as { response?: { status?: number } }).response?.status !== 401) throw err;
    }
  }
  try {
    return JSON.parse(localStorage.getItem(key(novelId, userId)) || 'null')?.chapterNumber ?? undefined;
  } catch {
    return undefined;
  }
}
