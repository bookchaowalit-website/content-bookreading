import { chapterApi, libraryApi } from '@/lib/api';
import { getUserSubscriptions } from '@/lib/new-api';
import { findNovel } from '@/lib/novels';
import { appSettings } from '@/lib/readerSettings';
import { currentUserId } from '@/lib/session';
import { keepPagesOffline, showThroughWorker } from '@/lib/serviceWorker';
import type { NovelSubscription } from '@/lib/types/features';

// Notices are made by the page itself: they come while BookReading is open in a tab, or when it is opened again.
const HOUR = 60 * 60 * 1000;

export const canNotify = () => typeof window !== 'undefined' && 'Notification' in window;

export async function requestNotificationPermission(): Promise<NotificationPermission> {
  if (!canNotify()) return 'denied';
  const permission = await Notification.requestPermission();
  if (permission === 'granted') void keepPagesOffline(); // Phones only show notices that come from a service worker
  return permission;
}

export interface Notice {
  title: string;
  body: string;
  path: string;
  tag: string;
}

/** Shows it outside the page. False when the reader did not allow that, or the browser cannot. */
export async function showNotice({ title, body, path, tag }: Notice): Promise<boolean> {
  if (!canNotify() || Notification.permission !== 'granted') return false;
  try {
    if (await showThroughWorker(title, { body, tag, icon: '/icon-192.png', data: { path } })) return true;
    const notice = new Notification(title, { body, tag, icon: '/icon-192.png' });
    notice.onclick = () => {
      window.focus();
      window.location.assign(path);
    };
    return true;
  } catch (err) {
    console.error('Failed to show a notification:', err);
    return false;
  }
}

const storeKey = (name: string) => `${name}_${currentUserId() ?? ''}`;
const read = (name: string): any => {
  try {
    return JSON.parse(localStorage.getItem(storeKey(name)) || 'null');
  } catch {
    return null;
  }
};
const write = (name: string, value: unknown) => {
  try {
    localStorage.setItem(storeKey(name), JSON.stringify(value));
  } catch {
    // No room: asked again the next time
  }
};

/**
 * New chapters of the novels the reader follows, since this browser last looked. The first look at a novel only
 * remembers how many chapters it has. Empty until the time between two looks (settings page) has passed.
 */
export async function newChapterNotices(now = Date.now()): Promise<Notice[]> {
  const userId = currentUserId();
  const settings = appSettings();
  if (!userId || settings.autoUpdateNotifications === false) return [];
  const every = (Number(settings.updateCheckInterval) || 6) * HOUR;
  if (now - (read('chapterLook') ?? 0) < every) return [];

  const subscriptions: NovelSubscription[] = (await getUserSubscriptions(userId)).data || [];
  const seen: Record<string, number> = read('chaptersSeen') ?? {};
  const next: Record<string, number> = {};
  const notices: Notice[] = [];
  for (const { novel_id: id } of subscriptions.filter(s => s.is_active)) {
    try {
      const { total } = await chapterApi.listChapters(id, 1);
      next[id] = Math.max(total, seen[id] ?? 0);
      const more = total - (seen[id] ?? total);
      if (more <= 0) continue;
      const novel = await findNovel(id).catch(() => undefined);
      notices.push({
        title: `${novel?.titleTh || 'นิยายที่คุณติดตาม'} มีบทใหม่`,
        body: `เพิ่มมา ${more} บท พร้อมอ่านแล้ว`,
        path: `/app/chapters?novel=${encodeURIComponent(id)}`,
        tag: `novel-${id}`,
      });
    } catch (err) {
      console.error('Failed to look for new chapters:', err);
      if (seen[id] !== undefined) next[id] = seen[id]; // Still to be told
    }
  }
  if (currentUserId() !== userId) return []; // Someone else signed in meanwhile
  write('chaptersSeen', next);
  write('chapterLook', now);
  return notices;
}

const dayOf = (at: number | string) => new Date(at).toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });

/** Once a day, when the reader asked for it and has not read yet that day. */
export async function readingReminder(now = Date.now()): Promise<Notice | undefined> {
  const today = dayOf(now);
  if (!currentUserId() || appSettings().dailyReminder !== true || read('reminded') === today) return undefined;
  const [last] = await libraryApi.list();
  if (last && dayOf(last.last_read_at) === today) return undefined;
  write('reminded', today);
  return {
    title: 'วันนี้ยังไม่ได้อ่านนิยาย',
    body: last ? `อ่าน ${last.title} ต่อจากที่ค้างไว้` : 'เลือกเรื่องที่อยากอ่านได้เลย',
    path: last ? `/app/reader?novel=${encodeURIComponent(last.novel_id)}` : '/app/library',
    tag: 'daily-reminder',
  };
}
