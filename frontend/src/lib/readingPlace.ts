import { getNovelProgress } from '@/lib/new-api';
import { currentUserId } from '@/lib/session';

const key = (novelId: string) => `progress_${novelId}`;

/** Keeps the place in this browser too: for a reader who is not signed in, or whose account does not have it yet. */
export function keepPlace(novelId: string, chapterNumber: number): void {
  localStorage.setItem(key(novelId), JSON.stringify({ chapterNumber, lastRead: Date.now(), userId: currentUserId() }));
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
      if (kept) return kept;
    } catch (err) {
      // Signed out meanwhile: nothing is saved either, so the place in this browser will do
      if ((err as { response?: { status?: number } }).response?.status !== 401) throw err;
    }
  }
  try {
    const here = JSON.parse(localStorage.getItem(key(novelId)) || 'null');
    if (here?.userId && here.userId !== userId) return undefined; // Another reader of this browser
    return here?.chapterNumber || undefined;
  } catch {
    return undefined;
  }
}
