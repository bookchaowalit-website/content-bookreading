'use client';

import { useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { downloadChapters, PAUSE_MS } from '@/lib/offlineDownload';
import { keepPagesOffline } from '@/lib/serviceWorker';
import { useToast } from '@/providers/ToastProvider';

interface OfflineDownloadProps {
  novel: { id: string; title: string; author: string };
  from: number; // The chapter the reader is at
}

const COUNTS = [10, 30, 100];

/** Keeps the next chapters of a novel in this browser, for reading without a network. */
export default function OfflineDownload({ novel, from }: OfflineDownloadProps) {
  const { success, warning, error } = useToast();
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(COUNTS[0]);
  const [progress, setProgress] = useState<{ done: number; of: number } | null>(null);
  const stop = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => stop.current?.abort(), []);

  const start = async () => {
    const control = (stop.current = new AbortController());
    setProgress({ done: 0, of: count });
    try {
      const pages = keepPagesOffline();
      const { saved, failed, stopped } = await downloadChapters(novel, {
        from, count, signal: control.signal, onProgress: (done, of) => setProgress({ done, of }),
      });
      const opens = await pages;
      if (saved === 0) {
        if (!stopped) error('เก็บไว้ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
        return;
      }
      const kept = `เก็บไว้ในเครื่องแล้ว ${saved} บท${failed > 0 ? ` อีก ${failed} บทไม่สำเร็จ` : ''}`;
      if (!opens) warning(`${kept} แต่เบราว์เซอร์นี้เปิดหน้าเว็บตอนไม่มีเน็ตไม่ได้ ใช้ส่งออก EPUB ในหน้าออฟไลน์แทน`, 10_000);
      else if (failed > 0) warning(kept, 8000);
      else success(`${kept} เปิดอ่านได้จากหน้าออฟไลน์`, 6000);
    } catch (err) {
      const full = (err as { name?: string } | null)?.name === 'QuotaExceededError';
      error(full ? 'พื้นที่ในเครื่องไม่พอ ลบนิยายเก่าในหน้าออฟไลน์แล้วลองใหม่' : 'เก็บไว้ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง', 6000);
    } finally {
      setProgress(null);
      setOpen(false);
    }
  };

  if (progress) {
    return (
      <div role="status" className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
        <span className="flex-1">กำลังเก็บ {progress.done} / {progress.of} บท อย่าเพิ่งออกจากหน้านี้หรือค้นหา</span>
        <button onClick={() => stop.current?.abort()} className="min-h-11 px-3 text-red-700 dark:text-red-300">หยุด</button>
      </div>
    );
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="flex w-full min-h-11 items-center justify-center gap-2 rounded-lg border border-gray-300 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-800"
      >
        <Download size={16} /> เก็บไว้อ่านออฟไลน์
      </button>
    );
  }

  return (
    <div className="space-y-2 rounded-lg border border-gray-200 p-3 dark:border-gray-700">
      <label className="flex flex-wrap items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
        ตั้งแต่บท {from} ไปอีก
        <select
          value={count}
          onChange={e => setCount(Number(e.target.value))}
          className="min-h-11 rounded-lg border border-gray-300 px-2 dark:border-gray-600 dark:bg-gray-800"
        >
          {COUNTS.map(n => <option key={n} value={n}>{n} บท</option>)}
        </select>
      </label>
      <p className="text-xs text-gray-600 dark:text-gray-400">
        ใช้เวลาราว {Math.max(1, Math.round((count * (PAUSE_MS + 300)) / 60000))} นาที เก็บทั้งต้นฉบับและคำแปลที่มีอยู่ บทที่ยังไม่แปลจะเก็บแต่ต้นฉบับ
      </p>
      <div className="flex gap-2">
        <button onClick={start} className="min-h-11 flex-1 rounded-lg bg-blue-600 text-sm font-medium text-white hover:bg-blue-700">เริ่มเก็บ</button>
        <button onClick={() => setOpen(false)} className="min-h-11 flex-1 rounded-lg border border-gray-300 text-sm text-gray-700 dark:border-gray-600 dark:text-gray-300">ยกเลิก</button>
      </div>
    </div>
  );
}
