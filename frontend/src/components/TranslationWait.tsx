'use client';

import { useEffect, useState } from 'react';

export type TranslationStage = 'names' | 'ai' | 'google';

const STAGE_TEXT: Record<TranslationStage, string> = {
  names: 'ขั้นที่ 1 จาก 2: อ่านบทและกำหนดชื่อตัวละคร',
  ai: 'ขั้นที่ 2 จาก 2: แปล เกลาสำนวน และตรวจกับต้นฉบับ',
  google: 'กำลังแปลด้วย Google',
};

// An AI translation is given up at 120 seconds, after half a minute at most for the names.
const LONGER_THAN_USUAL = 120;

/** What is being done and for how long. The server does not tell how far it is, so no percentage is made up. */
export default function TranslationWait({ stage, compact = false }: { stage: TranslationStage; compact?: boolean }) {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    const started = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);

  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  const hint = seconds >= LONGER_THAN_USUAL
    ? 'นานกว่าปกติ แต่ยังทำงานอยู่ เปิดหน้านี้ไว้ก่อน'
    : 'หนึ่งบทมักใช้ 1 ถึง 2 นาที เปิดหน้านี้ไว้จนเสร็จ';

  return (
    <div className={`flex flex-col items-center justify-center text-center ${compact ? '' : 'py-12 px-4'}`}>
      <div
        aria-hidden="true"
        className={`${compact ? 'w-6 h-6 border-2' : 'w-16 h-16 border-4'} rounded-full border-blue-600 border-t-transparent animate-spin motion-reduce:animate-none`}
      />
      <p aria-live="polite" className={`${compact ? 'mt-2' : 'mt-4'} font-medium text-gray-700 dark:text-gray-200`}>{STAGE_TEXT[stage]}</p>
      <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">
        <span className="tabular-nums">ผ่านไป {clock} นาที</span>
        {stage !== 'google' && <span className="block">{hint}</span>}
      </p>
    </div>
  );
}
