'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { BookA, Pencil, Plus, Trash2 } from 'lucide-react';
import Skeleton from '@/components/Skeleton';
import { useIsAdmin } from '@/hooks/useIsAdmin';
import { novelApi, novelTermsApi, type GlossaryTerm, type Novel, type Terminology } from '@/lib/api';
import { TERM_TYPES, termTypeLabel } from '@/lib/glossary';

const EMPTY: GlossaryTerm = { original: '', translation: '', type: 'character', description: '' };

const FIELD = 'mt-1 w-full min-h-11 px-3 py-2 text-base border border-gray-500 rounded-lg bg-white text-gray-900 dark:bg-gray-800 dark:text-white';
const PLAIN_BUTTON = 'min-h-11 px-4 border border-gray-500 rounded-lg text-gray-800 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800';

function TermForm({ start, saving, onSave, onCancel }: {
  start: GlossaryTerm;
  saving: boolean;
  onSave: (term: GlossaryTerm) => void;
  onCancel: () => void;
}) {
  const [term, setTerm] = useState(start);
  const set = (field: keyof GlossaryTerm) => (event: { target: { value: string } }) => setTerm({ ...term, [field]: event.target.value });
  const isNew = !start.original;

  return (
    <form
      onSubmit={event => {
        event.preventDefault();
        onSave(term);
      }}
      className="grid gap-4 sm:grid-cols-2 p-4 bg-gray-50 dark:bg-gray-800/50 text-sm text-gray-700 dark:text-gray-300"
    >
      <label>
        คำต้นฉบับ
        <input className={FIELD} value={term.original} onChange={set('original')} required maxLength={200} readOnly={!isNew} autoFocus={isNew} />
      </label>
      <label>
        คำแปลไทย
        <input className={FIELD} value={term.translation} onChange={set('translation')} required maxLength={200} autoFocus={!isNew} />
      </label>
      <label>
        ประเภท
        <select className={FIELD} value={term.type} onChange={set('type')}>
          {TERM_TYPES.map(type => <option key={type.value} value={type.value}>{type.label}</option>)}
        </select>
      </label>
      <label>
        หมายเหตุให้ AI (ไม่บังคับ)
        <input className={FIELD} value={term.description} onChange={set('description')} maxLength={1000} placeholder="เช่น หญิง ศิษย์พี่ของพระเอก" />
      </label>
      <div className="flex gap-3 sm:col-span-2">
        <button type="submit" disabled={saving} className="min-h-11 px-4 bg-blue-700 text-white rounded-lg hover:bg-blue-800 disabled:opacity-60">
          {saving ? 'กำลังบันทึก...' : 'บันทึก'}
        </button>
        <button type="button" onClick={onCancel} className={PLAIN_BUTTON}>ยกเลิก</button>
      </div>
    </form>
  );
}

export default function TerminologyPage() {
  const novelParam = useSearchParams().get('novel') || '';
  const { isAdmin } = useIsAdmin();
  const [novels, setNovels] = useState<Novel[] | null>(null);
  const [novelId, setNovelId] = useState(novelParam);
  const [terms, setTerms] = useState<Terminology[] | null>(null);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<string | null>(null); // a term id, or 'new'
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    novelApi.listNovels(100)
      .then(({ novels: found }) => {
        if (!current) return;
        setNovels(found ?? []);
        setNovelId(id => id || found?.[0]?.id || '');
      })
      .catch(() => current && setError('โหลดรายชื่อนิยายไม่สำเร็จ'));
    return () => { current = false; };
  }, [attempt]);

  useEffect(() => {
    if (!novelId) return;
    let current = true;
    novelTermsApi.list(novelId)
      .then(found => current && setTerms(found ?? []))
      .catch(() => current && setError('โหลดคลังคำไม่สำเร็จ'));
    return () => { current = false; };
  }, [novelId, attempt]);

  const chooseNovel = (id: string) => {
    setNovelId(id);
    setTerms(null);
    setEditing(null);
    setQuery('');
    setError('');
  };

  const save = async (term: GlossaryTerm) => {
    const original = term.original.trim();
    if (editing === 'new' && terms?.some(existing => existing.original_term === original)) {
      setError(`มี "${original}" ในคลังคำแล้ว กดแก้ไขที่คำนั้นแทน`);
      return;
    }
    setSaving(true);
    setError('');
    try {
      setTerms(await novelTermsApi.save(novelId, [term]));
      setEditing(null);
    } catch {
      setError('บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง (คำและคำแปลห้ามมีวงเล็บเหลี่ยม)');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (term: Terminology) => {
    if (!confirm(`ลบ "${term.original_term} → ${term.translation}" ออกจากคลังคำ?`)) return;
    setError('');
    try {
      await novelTermsApi.remove(term.id);
      setTerms(list => list && list.filter(other => other.id !== term.id));
    } catch {
      setError('ลบไม่สำเร็จ ลองใหม่อีกครั้ง');
    }
  };

  const wanted = query.trim().toLowerCase();
  const shown = terms?.filter(term => `${term.original_term} ${term.translation}`.toLowerCase().includes(wanted));
  const loading = !error && (novels === null || (novelId !== '' && terms === null));

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
          <BookA size={24} aria-hidden="true" /> คลังคำ
        </h1>
        <p className="mt-1 text-gray-600 dark:text-gray-300">
          ชื่อและคำที่ใช้เหมือนกันทุกบท AI หาชื่อใหม่เพิ่มให้เองทุกครั้งที่แปล คำที่แก้มีผลกับบทที่แปลหลังจากนี้
          บทที่แปลไว้แล้วให้กดปรับปรุงการแปลในหน้าอ่าน
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950 p-4 text-red-800 dark:text-red-200">
          <p>{error}</p>
          {(novels === null || (novelId !== '' && terms === null)) && (
            <button onClick={() => { setError(''); setAttempt(n => n + 1); }} className="mt-2 min-h-11 px-4 border border-red-700 dark:border-red-300 rounded-lg">
              ลองอีกครั้ง
            </button>
          )}
        </div>
      )}

      {novels && novels.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2 text-sm text-gray-700 dark:text-gray-300">
          <label>
            นิยาย
            <select className={FIELD} value={novelId} disabled={saving} onChange={event => chooseNovel(event.target.value)}>
              {!novels.some(novel => novel.id === novelId) && <option value={novelId}>{novelId}</option>}
              {novels.map(novel => <option key={novel.id} value={novel.id}>{novel.title}</option>)}
            </select>
          </label>
          <label>
            ค้นหา
            <input type="search" className={FIELD} value={query} onChange={event => setQuery(event.target.value)} placeholder="คำต้นฉบับหรือคำแปล" />
          </label>
        </div>
      )}

      {loading && <Skeleton count={5} variant="table-row" className="h-16" />}

      {novels?.length === 0 && (
        <p className="rounded-xl border border-gray-200 dark:border-gray-700 p-8 text-center text-gray-600 dark:text-gray-300">
          ยังไม่มีนิยายในระบบ เมื่อเพิ่มนิยายและแปลบทแรกแล้ว ชื่อในเรื่องจะมาอยู่ที่นี่{' '}
          <Link href="/app/reader" className="inline-block py-3 text-blue-700 dark:text-blue-300 underline">ไปหน้าอ่าน</Link>
        </p>
      )}

      {novels && novels.length > 0 && shown && (
        <section className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden">
          <div className="flex items-center justify-between gap-4 p-4 border-b border-gray-200 dark:border-gray-700">
            <h2 className="font-semibold text-gray-900 dark:text-white">{wanted ? `พบ ${shown.length} จาก ${terms?.length} คำ` : `${shown.length} คำ`}</h2>
            {isAdmin && (
              <button
                disabled={saving}
                onClick={() => { setError(''); setEditing('new'); }}
                className="inline-flex items-center gap-2 min-h-11 px-4 bg-blue-700 text-white rounded-lg hover:bg-blue-800"
              >
                <Plus size={18} aria-hidden="true" /> เพิ่มคำ
              </button>
            )}
          </div>

          {editing === 'new' && <TermForm start={EMPTY} saving={saving} onSave={save} onCancel={() => setEditing(null)} />}

          {shown.length === 0 && editing !== 'new' && (
            <p className="p-8 text-center text-gray-600 dark:text-gray-300">
              {wanted ? 'ไม่พบคำที่ค้นหา' : 'ยังไม่มีคำของเรื่องนี้ ระบบจะเพิ่มชื่อให้เองเมื่อแปลบทแรกด้วย AI'}
            </p>
          )}

          <ul className="divide-y divide-gray-200 dark:divide-gray-700">
            {shown.map(term => editing === term.id ? (
              <li key={term.id}>
                <TermForm
                  start={{ original: term.original_term, translation: term.translation, type: term.term_type || 'other', description: term.description }}
                  saving={saving}
                  onSave={save}
                  onCancel={() => setEditing(null)}
                />
              </li>
            ) : (
              <li key={term.id} className="flex items-center justify-between gap-3 p-4">
                <div className="min-w-0">
                  <p className="text-base break-words text-gray-900 dark:text-white">
                    <span lang="zh">{term.original_term}</span> → <strong>{term.translation}</strong>
                  </p>
                  <p className="text-sm break-words text-gray-600 dark:text-gray-300">
                    {[termTypeLabel(term.term_type), term.description, term.is_auto_generated && 'AI ตั้งให้ ยังไม่มีคนตรวจ'].filter(Boolean).join(' · ')}
                  </p>
                </div>
                {isAdmin && (
                  <div className="flex shrink-0">
                    <button
                      disabled={saving}
                      onClick={() => { setError(''); setEditing(term.id); }}
                      aria-label={`แก้ไข ${term.original_term}`}
                      className="grid place-items-center size-11 rounded-lg text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800"
                    >
                      <Pencil size={18} aria-hidden="true" />
                    </button>
                    <button
                      disabled={saving}
                      onClick={() => remove(term)}
                      aria-label={`ลบ ${term.original_term}`}
                      className="grid place-items-center size-11 rounded-lg text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950"
                    >
                      <Trash2 size={18} aria-hidden="true" />
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
