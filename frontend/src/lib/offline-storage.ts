/**
 * Chapters kept in this browser (IndexedDB) for reading without a network. Each belongs to the reader who saved it: a
 * chapter may hold their own translation, and another reader may use the same browser.
 */
import { currentUserId } from '@/lib/session';

const DB_NAME = 'BookReadingOfflineDB';
const DB_VERSION = 2; // 1 had no reader and no novel title; nothing ever wrote to it
const STORE_NAME = 'readerChapters';

export interface OfflineChapter {
  userId: string;
  novelId: string;
  chapterNumber: number;
  place: number; // 1 for the first chapter of the novel; the number differs when numbers are missing
  chapterCount: number; // Of the whole novel, when this was saved
  novelTitle: string;
  novelAuthor: string;
  title: string;
  originalTitle: string;
  content: string;
  translatedContent: string;
  downloadedAt: number;
  size: number;
}

export interface OfflineNovel {
  novelId: string;
  title: string;
  author: string;
  chapters: OfflineChapter[];
  downloadedAt: number;
  totalSize: number;
}

const reader = () => currentUserId() ?? '';

class OfflineStorage {
  private opened: Promise<IDBDatabase> | null = null;

  private open(): Promise<IDBDatabase> {
    this.opened ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('Another tab holds the older store'));
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close(); // A newer page in another tab
          this.opened = null;
        };
        resolve(db);
      };
      request.onupgradeneeded = () => {
        const db = request.result;
        for (const name of [...db.objectStoreNames]) db.deleteObjectStore(name);
        db.createObjectStore(STORE_NAME, { keyPath: ['userId', 'novelId', 'chapterNumber'] })
          .createIndex('userId', 'userId', { unique: false });
      };
    }).catch(err => {
      this.opened = null; // Asked again the next time
      throw err;
    });
    return this.opened;
  }

  private async write(change: (store: IDBObjectStore) => void): Promise<void> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      change(tx.objectStore(STORE_NAME));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error); // No room left
    });
  }

  private async mine(): Promise<OfflineChapter[]> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const request = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).index('userId').getAll(reader());
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async saveChapter(chapter: Omit<OfflineChapter, 'userId' | 'downloadedAt' | 'size'>): Promise<void> {
    const size = new Blob([chapter.content, chapter.translatedContent]).size;
    await this.write(store => store.put({ ...chapter, userId: reader(), downloadedAt: Date.now(), size }));
  }

  async getNovelChapters(novelId: string): Promise<OfflineChapter[]> {
    return (await this.mine()).filter(ch => ch.novelId === novelId).sort((a, b) => a.chapterNumber - b.chapterNumber);
  }

  async getAllNovels(): Promise<OfflineNovel[]> {
    const novels = new Map<string, OfflineNovel>();
    for (const ch of (await this.mine()).sort((a, b) => a.chapterNumber - b.chapterNumber)) {
      const novel = novels.get(ch.novelId)
        ?? { novelId: ch.novelId, title: ch.novelTitle, author: ch.novelAuthor, chapters: [], downloadedAt: 0, totalSize: 0 };
      novel.chapters.push(ch);
      novel.totalSize += ch.size;
      novel.downloadedAt = Math.max(novel.downloadedAt, ch.downloadedAt);
      novels.set(ch.novelId, novel);
    }
    return [...novels.values()];
  }

  async deleteNovel(novelId: string): Promise<void> {
    const chapters = await this.getNovelChapters(novelId);
    await this.write(store => chapters.forEach(ch => store.delete([ch.userId, ch.novelId, ch.chapterNumber])));
  }

  /** Everything of this reader, when the account is deleted. */
  async deleteAll(): Promise<void> {
    const chapters = await this.mine();
    await this.write(store => chapters.forEach(ch => store.delete([ch.userId, ch.novelId, ch.chapterNumber])));
  }

  async getStorageUsage(): Promise<{ used: number; total: number }> {
    const estimate = await navigator.storage?.estimate?.();
    return { used: estimate?.usage || 0, total: estimate?.quota || 0 };
  }
}

export const offlineStorage = new OfflineStorage();

/** The saved chapters that follow each other without a gap around this one, or around the first saved one. */
export function runAround(chapters: OfflineChapter[], number?: number): { run: OfflineChapter[]; index: number } {
  if (chapters.length === 0) return { run: [], index: -1 };
  const found = number === undefined ? 0 : chapters.findIndex(ch => ch.chapterNumber >= number);
  const index = found < 0 ? chapters.length - 1 : found;
  let from = index;
  let to = index;
  while (from > 0 && chapters[from - 1].place === chapters[from].place - 1) from--;
  while (to < chapters.length - 1 && chapters[to + 1].place === chapters[to].place + 1) to++;
  return { run: chapters.slice(from, to + 1), index: index - from };
}
