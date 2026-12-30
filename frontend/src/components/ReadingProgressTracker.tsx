'use client';

import { useEffect, useRef, useState } from 'react';
import { useCurrentReadingSession } from '@/hooks/useReadingProgress';
import { chapterPlace } from '@/lib/readingStats';

interface ReadingProgressTrackerProps {
  novelId: string;
  chapterNumber: number;
  place: number; // 1 for the first chapter; the number differs when numbers are missing
  totalChapters: number;
  scrollProgress?: number; // 0-100 based on scroll position
  hasText?: boolean; // false while the chapter has nothing to read: that is not reading
}

export default function ReadingProgressTracker({
  novelId,
  chapterNumber,
  place,
  totalChapters,
  scrollProgress = 0,
  hasText = true,
}: ReadingProgressTrackerProps) {
  const { currentProgress, saveCurrentProgress } = useCurrentReadingSession(novelId);
  const [lastSaved, setLastSaved] = useState<string | null>(null);
  const [showSaveIndicator, setShowSaveIndicator] = useState(false);

  // Calculate overall progress
  const overallProgress = totalChapters > 0
    ? Math.min(100, ((place - 1 + scrollProgress / 100) / totalChapters) * 100)
    : 0;

  // Read when it is time to save: the numbers change with every scroll, and an effect that depends on them saved
  // on each change, and again after each save.
  const latest = useRef({ save: saveCurrentProgress, chapterNumber, overallProgress });
  useEffect(() => {
    latest.current = { save: saveCurrentProgress, chapterNumber, overallProgress };
  });

  // One save at a time: the last words of a chapter must not arrive after the first of the next.
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  // Every 30 seconds while the place has changed, and on leaving the chapter
  useEffect(() => {
    if (!hasText) return;
    let saved = -1;
    let hide: ReturnType<typeof setTimeout> | undefined;
    const save = async () => {
      const now = latest.current;
      if (now.overallProgress === saved || now.chapterNumber !== chapterNumber) return false;
      const progress = now.overallProgress;
      const done = queue.current
        // A save that never answers must not hold back the next ones
        .then(() => Promise.race([now.save(chapterNumber, progress), new Promise<boolean>(r => setTimeout(r, 15000, false))]))
        .catch(() => false);
      queue.current = done;
      if (!(await done)) return false; // Not kept: the next tick tries again
      saved = progress;
      return true;
    };
    const interval = setInterval(async () => {
      if (!(await save())) return;
      setLastSaved(new Date().toLocaleTimeString('th-TH'));
      setShowSaveIndicator(true);
      hide = setTimeout(() => setShowSaveIndicator(false), 2000);
    }, 30000);
    save(); // Opening a chapter is already progress
    return () => {
      clearInterval(interval);
      clearTimeout(hide);
      save();
    };
  }, [novelId, chapterNumber, hasText]);

  return (
    <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl p-4">
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300">
          📖 ความคืบหน้าการอ่าน
        </h3>
        
        {showSaveIndicator && (
          <span className="text-xs text-green-600 dark:text-green-400 flex items-center gap-1">
            <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 20 20">
              <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
            </svg>
            บันทึกแล้ว
          </span>
        )}
      </div>

      {/* Progress Bar */}
      <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2 mb-2">
        <div
          className="bg-gradient-to-r from-blue-600 to-purple-600 h-2 rounded-full transition-all duration-300"
          style={{ width: `${Math.min(overallProgress, 100)}%` }}
        />
      </div>

      {/* Progress Info */}
      <div className="flex items-center justify-between text-xs text-gray-500 dark:text-gray-400">
        <span>
          บทที่ {chapterPlace(chapterNumber, place, totalChapters)}
        </span>
        <span>
          {overallProgress.toFixed(1)}%
        </span>
      </div>

      {/* Last Read Info */}
      {currentProgress && (
        <div className="mt-3 pt-3 border-t border-gray-200 dark:border-gray-700">
          <p className="text-xs text-gray-500 dark:text-gray-400">
            อ่านล่าสุด: บทที่ {currentProgress.chapter_number}
            {lastSaved && ` • ${lastSaved}`}
          </p>
        </div>
      )}
    </div>
  );
}
