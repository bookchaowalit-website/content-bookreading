'use client';

import { useEffect } from 'react';
import { newChapterNotices, readingReminder, showNotice } from '@/lib/notifications';
import { refreshKeptPages } from '@/lib/serviceWorker';
import { useToast } from '@/providers/ToastProvider';

const LOOK_EVERY = 10 * 60 * 1000;

/** Looks for new chapters and the daily reminder while the app is open; shows nothing itself. */
export default function Notices() {
  const { info } = useToast();

  useEffect(() => {
    let looking = false;
    const look = async () => {
      if (looking || !navigator.onLine) return;
      looking = true;
      try {
        const reminder = await readingReminder().catch(() => undefined);
        const notices = await newChapterNotices().catch(err => {
          console.error('Failed to look for new chapters:', err);
          return [];
        });
        for (const notice of [...notices, ...(reminder ? [reminder] : [])]) {
          // Without permission they still show inside the page
          if (!(await showNotice(notice))) info(`${notice.title}: ${notice.body}`, 10_000);
        }
      } finally {
        looking = false;
      }
    };
    const first = setTimeout(() => {
      look();
      refreshKeptPages().catch(() => {});
    }, 5000); // After the page itself has loaded
    const timer = setInterval(look, LOOK_EVERY);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [info]);

  return null;
}
