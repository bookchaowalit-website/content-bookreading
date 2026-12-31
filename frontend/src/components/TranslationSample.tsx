'use client';

import { useState } from 'react';

type Term = 'name' | 'teacher';
type Segment = { text: string; term?: Term };

// Sample text only. Written for this page in the same style as the hero example.
// Names follow the glossary example: 林凡 = หลินฟาน, 师父 = อาจารย์.
const ORIGINAL: Segment[] = [
  { text: '林凡', term: 'name' },
  { text: '站在山巅，望着远处的云海，心中默念' },
  { text: '师父', term: 'teacher' },
  { text: '留下的口诀。' },
  { text: '林凡', term: 'name' },
  { text: '深吸一口气，运转内力，纵身跃下山崖。' },
];

const WITH_GLOSSARY: Segment[] = [
  { text: 'หลินฟาน', term: 'name' },
  { text: 'ยืนอยู่บนยอดเขา มองทะเลเมฆที่ทอดไกลออกไป ในใจท่องเคล็ดวิชาที่' },
  { text: 'อาจารย์', term: 'teacher' },
  { text: 'ทิ้งไว้ให้ ' },
  { text: 'หลินฟาน', term: 'name' },
  { text: 'สูดลมหายใจลึก ปล่อยพลังภายในไหลเวียน แล้วพุ่งตัวลงจากหน้าผา' },
];

// Same sentence without the glossary: the name and the title drift between places.
const WITHOUT_GLOSSARY: Segment[] = [
  { text: 'หลิน เฟิง', term: 'name' },
  { text: 'ยืนอยู่บนยอดเขา มองทะเลเมฆที่ทอดไกลออกไป ในใจท่องเคล็ดวิชาที่' },
  { text: 'ซือฟู', term: 'teacher' },
  { text: 'ทิ้งไว้ให้ ' },
  { text: 'ฟาน', term: 'name' },
  { text: 'สูดลมหายใจลึก ปล่อยพลังภายในไหลเวียน แล้วพุ่งตัวลงจากหน้าผา' },
];

const MARK_CLASS: Record<Term, string> = {
  name: 'rounded bg-blue-100 px-1 py-0.5 text-gray-900 dark:bg-blue-900/50 dark:text-white',
  teacher: 'rounded bg-purple-100 px-1 py-0.5 text-gray-900 dark:bg-purple-900/50 dark:text-white',
};

function renderSegments(segments: Segment[], highlight: boolean) {
  return segments.map((segment, index) =>
    highlight && segment.term ? (
      <mark key={index} className={MARK_CLASS[segment.term]}>
        {segment.text}
      </mark>
    ) : (
      <span key={index}>{segment.text}</span>
    ),
  );
}

const MODES = [
  { id: 'with', label: 'มีคลังคำศัพท์' },
  { id: 'without', label: 'ไม่มีคลังคำศัพท์' },
] as const;

type Mode = (typeof MODES)[number]['id'];

export default function TranslationSample() {
  const [mode, setMode] = useState<Mode>('with');
  const withGlossary = mode === 'with';

  return (
    <div className="relative">
      <div className="absolute inset-0 bg-gradient-to-r from-blue-500 to-purple-500 rounded-2xl blur-3xl opacity-20" aria-hidden="true"></div>
      <div className="relative bg-white dark:bg-gray-800 rounded-2xl shadow-2xl border border-gray-200 dark:border-gray-700 overflow-hidden">
        <div className="flex items-center gap-2 px-4 py-3 bg-gray-50 dark:bg-gray-900 border-b border-gray-200 dark:border-gray-700" aria-hidden="true">
          <div className="w-3 h-3 rounded-full bg-red-500"></div>
          <div className="w-3 h-3 rounded-full bg-yellow-500"></div>
          <div className="w-3 h-3 rounded-full bg-green-500"></div>
        </div>
        <div className="p-6 text-left">
          <p className="mb-4 text-sm font-medium text-gray-600 dark:text-gray-300">
            ตัวอย่างการแปล · ข้อความสาธิตที่เราเขียนขึ้น ไม่ใช่ผลงานของผู้ใช้
          </p>

          <div role="group" aria-label="เลือกโหมดการแปล" className="mb-5 inline-flex rounded-lg border border-gray-300 p-1 dark:border-gray-600">
            {MODES.map((option) => {
              const pressed = mode === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={pressed}
                  onClick={() => setMode(option.id)}
                  className={`inline-flex min-h-11 items-center rounded-md px-4 text-sm font-medium transition-colors ${
                    pressed
                      ? 'bg-blue-600 text-white dark:bg-blue-500 dark:text-gray-900'
                      : 'text-gray-700 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700'
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>

          <div className="space-y-5">
            <div>
              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-600 dark:text-gray-300">ต้นฉบับ (จีน)</div>
              <p lang="zh-Hans" className="font-['PingFang_SC','Hiragino_Sans_GB','Microsoft_YaHei','Noto_Sans_CJK_SC','Noto_Sans_SC',sans-serif] text-base leading-[1.8] text-gray-800 dark:text-gray-100">
                {renderSegments(ORIGINAL, withGlossary)}
              </p>
            </div>
            <div>
              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-600 dark:text-gray-300">คำแปล (ไทย)</div>
              <p className="text-base leading-[1.8] text-gray-800 dark:text-gray-100">
                {renderSegments(withGlossary ? WITH_GLOSSARY : WITHOUT_GLOSSARY, withGlossary)}
              </p>
            </div>
          </div>

          <p className="mt-4 text-sm leading-[1.7] text-gray-600 dark:text-gray-300">
            {withGlossary
              ? 'คำที่ไฮไลต์มาจากคลังคำศัพท์ของเรื่อง จึงแปลเหมือนเดิมทุกตอน'
              : 'ไม่มีคลังคำศัพท์: ชื่อเดียวกันแปลไม่เหมือนกันในแต่ละจุด ตัวอย่างนี้จงใจให้เห็นความต่าง'}
          </p>
        </div>
      </div>
    </div>
  );
}
