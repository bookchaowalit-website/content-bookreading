'use client';

import { useCallback, useEffect, useState } from 'react';
import { Languages, Loader2, Pause, Play } from 'lucide-react';
import { translationQueueApi, type Novel, type TranslationQueueState } from '@/lib/api';
import { accountKeysApi } from '@/lib/aiKeys';
import { appSettings, preferredProvider } from '@/lib/readerSettings';
import { parsePageJump } from '@/lib/readingStats';
import { parseTranslationError, translationErrors } from '@/lib/translationErrors';
import { providerWithKey } from '@/lib/translationResult';

const REFRESH_MS = 30_000;

const REASONS: Record<string, string> = {
  ASKED: 'หยุดไว้ตามที่สั่ง ถ้ามีบทที่แปลค้างอยู่ ระบบจะแปลบทนั้นให้จบก่อน',
  TOKEN_LIMIT: 'ใช้โทเคนครบเพดานของรอบนี้แล้ว กดแปลต่อเพื่อเริ่มรอบใหม่',
  NOT_ADMIN: 'บัญชีที่สั่งแปลไม่ได้เป็นผู้ดูแลแล้ว',
  QUOTA_EXCEEDED: 'เครดิตของ API Key หมด เติมเครดิตแล้วกดแปลต่อ',
};

const reasonText = (code: string) => REASONS[code] ?? (translationErrors[code] ?? translationErrors.UNKNOWN).message;

const setting = (key: string, other: string) => (appSettings()[key] as string) || other;

/** Lets an admin have the server translate the next chapters before anyone opens them. */
export default function TranslateAhead({ novel, readAt }: { novel: Novel; readAt: number }) {
  const [state, setState] = useState<(TranslationQueueState & { asked: number }) | null>(null);
  const [typed, setTyped] = useState<string | null>(null); // null until the first chapter is changed by hand
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Without a number typed in: where the queue under way began, else where the reader is
  const under = state?.queue && state.queue.status !== 'done' ? state.queue.from_chapter : undefined;
  const wanted = typed === null ? under ?? readAt : parsePageJump(typed, 1_000_000);
  const load = useCallback(async () => {
    if (wanted !== null) setState({ ...(await translationQueueApi.get(novel.id, wanted)), asked: wanted });
  }, [novel.id, wanted]);

  const running = state?.queue?.status === 'running';
  useEffect(() => {
    let stale = false;
    const refresh = async () => {
      if (wanted === null) return;
      try {
        const now = await translationQueueApi.get(novel.id, wanted);
        if (!stale) setState({ ...now, asked: wanted });
      } catch (err) {
        console.error('Failed to load the translation queue:', err);
      }
    };
    refresh();
    const timer = running ? setInterval(refresh, REFRESH_MS) : undefined;
    return () => {
      stale = true;
      clearInterval(timer);
    };
  }, [novel.id, wanted, running]);

  if (!state) return null;
  const { next_chapter: next, remaining } = state;
  const queue = state.queue?.status === 'done' ? null : state.queue; // One under way
  const paused = queue?.status === 'paused';

  const change = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await action();
      await load();
    } catch (err) {
      const { message, suggestion } = parseTranslationError(err);
      setError(`${message} ${suggestion}`);
    } finally {
      setBusy(false);
    }
  };

  const start = () => change(async () => {
    const keys = await accountKeysApi.list(); // The server can only use a key kept in the account
    await translationQueueApi.start(novel.id, typed === null && queue ? queue.from_chapter : next, {
      novel_title: novel.original_title,
      novel_title_th: novel.title,
      author: novel.author,
      genre: setting('defaultGenre', 'fantasy'),
      tone: setting('defaultTone', 'dark'),
      pronoun_style: setting('pronounStyle', 'traditional'),
      provider: providerWithKey(preferredProvider() ?? 'openai', { openai: Boolean(keys.openai), gemini: Boolean(keys.gemini) }),
    });
    setTyped(null);
  });

  const first = (
    <label className="flex flex-wrap items-center gap-2 py-1">
      {paused ? 'แปลต่อตั้งแต่บทที่' : 'เริ่มตั้งแต่บทที่'}
      <input
        type="number"
        min="1"
        value={typed ?? String(next || readAt)}
        onChange={e => setTyped(e.target.value)}
        className="w-24 px-2 py-2 border border-gray-300 dark:border-gray-600 rounded-lg dark:bg-gray-800 dark:text-white"
      />
    </label>
  );
  const button = 'inline-flex w-full sm:w-auto shrink-0 items-center justify-center gap-2 min-h-11 px-4 py-2 text-sm font-semibold rounded-lg disabled:opacity-50';

  return (
    <section aria-labelledby="translate-ahead" className="bg-white dark:bg-gray-900 rounded-2xl shadow-lg border border-gray-200 dark:border-gray-700 p-4 sm:p-6">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="min-w-0 space-y-1 text-sm text-gray-600 dark:text-gray-300">
          <h3 id="translate-ahead" className="text-lg font-semibold text-gray-900 dark:text-white">
            <Languages size={20} className="inline" aria-hidden /> แปลล่วงหน้า
          </h3>
          {queue ? (
            <>
              <p role="status">
                {remaining === 0 ? 'แปลครบทุกบทแล้ว' : running ? `กำลังแปลบทที่ ${next}` : `หยุดอยู่ที่บทที่ ${next}`}
                {` • แปลแล้ว ${queue.translated.toLocaleString()} บท เหลือ ${remaining.toLocaleString()} บท`}
              </p>
              {queue.reason && <p>{running ? `ครั้งล่าสุดไม่สำเร็จ (${reasonText(queue.reason)}) ระบบจะลองใหม่เอง` : reasonText(queue.reason)}</p>}
              {running ? <p>ปิดหน้านี้ได้ ระบบแปลต่อเอง</p> : first}
            </>
          ) : (
            <>
              <p>ให้ระบบแปลบทที่ยังไม่แปลต่อกันไปทีละบท ไม่ต้องเปิดหน้าทิ้งไว้</p>
              {first}
              <p role="status">
                {remaining === 0
                  ? 'ตั้งแต่บทนี้ไปแปลครบแล้ว'
                  : `บทที่ ${next} เป็นต้นไป ${remaining.toLocaleString()} บท ใช้ API Key ในบัญชีของคุณ ไม่เกิน ${(state.allowance / 1e6).toFixed(1)} ล้านโทเคน`}
              </p>
            </>
          )}
        </div>
        {running ? (
          <button onClick={() => change(() => translationQueueApi.pause(novel.id))} disabled={busy}
            className={`${button} border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800`}>
            {busy ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Pause size={16} aria-hidden />} หยุดแปล
          </button>
        ) : (
          <button onClick={start} disabled={busy || remaining === 0 || state.asked !== wanted}
            className={`${button} bg-blue-600 text-white hover:bg-blue-700`}>
            {busy ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Play size={16} aria-hidden />} {paused ? 'แปลต่อ' : 'เริ่มแปล'}
          </button>
        )}
      </div>
      {queue && (
        <div role="progressbar" aria-label="แปลไปแล้ว" aria-valuemin={0} aria-valuemax={queue.translated + remaining} aria-valuenow={queue.translated}
          className="mt-4 h-2 overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700">
          <div className="h-full bg-blue-600" style={{ width: `${(100 * queue.translated) / (queue.translated + remaining || 1)}%` }} />
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">{error}</p>}
    </section>
  );
}
