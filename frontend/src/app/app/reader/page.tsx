'use client';

import TranslationWait, { type TranslationStage } from '@/components/TranslationWait';
import { currentUserId } from '@/lib/session';
import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { BookOpen, Bookmark as BookmarkIcon, Globe, MessageSquare } from 'lucide-react';
import { useSearchParams, useRouter } from 'next/navigation';
import api, { AI_PROXY_PATH, authHeader, aiApi, myTranslationApi, novelApi, chapterApi, storyApi, ChapterStory, GlossaryTerm, Chapter as DbChapter, Novel, libraryApi } from '@/lib/api';
import { findNovel, FeaturedNovel } from '@/lib/novels';
import { useNovelCatalog } from '@/hooks/useNovelCatalog';
import ReadingProgressBar from '@/components/ReadingProgressBar';
import Skeleton from '@/components/Skeleton';
import { useTranslationFeedback } from '@/hooks/useTranslationFeedback';
import { chapterGlossary } from '@/lib/glossary';
import { storyBefore, storyForTranslating } from '@/lib/story';
import { getErrorDisplay } from '@/lib/translationErrors';
import { usableKeys } from '@/lib/aiKeys';
import { fallbackWarning, providerWithKey, toReport, toTranslationStats, type AgenticReport, type AIProvider } from '@/lib/translationResult';
import { keepPlace, lastPlace } from '@/lib/readingPlace';
import { useCurrentReadingSession, useBookmarks } from '@/hooks/useReadingProgress';
import { Bookmark } from '@/lib/types/features';
import { useIsAdmin } from '@/hooks/useIsAdmin';

// Dynamic imports for heavy/secondary components
const ReadingProgressTracker = dynamic(() => import('@/components/ReadingProgressTracker'), {
  ssr: false,
  loading: () => <div className="h-2 bg-gray-200 dark:bg-gray-700 rounded animate-pulse" />,
});
const AddBookmarkButton = dynamic(() => import('@/components/AddBookmarkButton'), {
  ssr: false,
  loading: () => <div className="w-8 h-8 bg-gray-200 dark:bg-gray-700 rounded animate-pulse" />,
});
const TranslationFeedbackForm = dynamic(() => import('@/components/TranslationFeedbackForm'), {
  ssr: false,
});
const StarRating = dynamic(() => import('@/components/StarRating'), {
  ssr: false,
  loading: () => <div className="w-32 h-8 bg-gray-200 dark:bg-gray-700 rounded animate-pulse" />,
});

type ViewMode = 'original' | 'translated' | 'sideBySide';
type FontSize = 'small' | 'medium' | 'large' | 'xlarge';
type FontFamily = 'sarabun' | 'noto' | 'inter' | 'system';
type LineSpacing = 'tight' | 'normal' | 'relaxed' | 'loose';

interface Chapter {
  chapter_number: number;
  title: string;
  original_title: string;
  url: string;
  content: string;
  translated?: string;
  isTranslated?: boolean;
  id?: string;
  report?: AgenticReport; // How the text in `translated` was made
}

interface NovelData {
  title: string;
  original_title: string;
  author: string;
  description: string;
  cover_image_url: string;
  chapters: Chapter[];
  currentChapterIndex: number;
  novelId?: string;
}

const CHAPTERS_PER_LOAD = 100;

const fromDb = (ch: DbChapter): Chapter => ({
  chapter_number: ch.chapter_number,
  title: ch.title,
  original_title: ch.original_title,
  url: ch.source_url,
  content: ch.original_content || '',
  translated: ch.content || undefined,
  isTranslated: ch.is_translated || false,
  report: ch.translation_report,
  id: ch.id,
});

// Reloading the page is the way on after the first, and loses the translation after the second.
const OTHER_ACCOUNT = 'มีการเข้าสู่ระบบด้วยบัญชีอื่นในเบราว์เซอร์นี้ กรุณาโหลดหน้าใหม่';
const NOT_IN_CATALOG = 'แปลเสร็จแล้ว แต่บทนี้ยังไม่อยู่ในคลัง จึงบันทึกไม่ได้ คำแปลนี้จะหายเมื่อปิดหรือโหลดหน้าใหม่';
const CHAPTER_FAILED = 'โหลดบทนี้ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง';

/** For another reader: the chapter in the address is where the one before was. */
function reloadForReader() {
  const params = new URLSearchParams(window.location.search);
  params.delete('chapter');
  params.delete('from');
  window.history.replaceState(null, '', `${window.location.pathname}?${params}`);
  window.location.reload();
}

const isOtherAccount = (err: unknown) => (err as { response?: { status?: number } } | undefined)?.response?.status === 409;

const byGoogle = (report?: AgenticReport) => report?.model_used === 'google-translate';

/** The list with the text of one chapter, wherever that chapter is by now. */
const withText = (novel: NovelData | null, { url, chapter_number }: Pick<Chapter, 'url' | 'chapter_number'>, content: string) =>
  novel && { ...novel, chapters: novel.chapters.map(ch => (ch.url === url && ch.chapter_number === chapter_number ? { ...ch, content } : ch)) };

// Helper function to format content into readable paragraphs
function formatContent(content: string): string[] {
  if (!content) return [];
  const paragraphs = content
    .split(/\n\n+|\n/)
    .map(p => p.trim())
    .filter(p => p.length > 0);
  return paragraphs;
}

// Component to render formatted content
function ContentRenderer({
  content,
  fontSize,
  fontFamily = 'sarabun',
  lineSpacing = 'normal',
  maxWidth = 768,
}: {
  content: string;
  fontSize: FontSize;
  fontFamily?: FontFamily;
  lineSpacing?: LineSpacing;
  maxWidth?: number;
}) {
  const paragraphs = formatContent(content);

  const fontSizeClasses = {
    small: 'text-sm',
    medium: 'text-base',
    large: 'text-lg',
    xlarge: 'text-xl',
  };

  const fontFamilyClasses = {
    sarabun: 'font-sans',
    noto: 'font-sans',
    inter: 'font-sans',
    system: 'font-sans',
  };

  const fontFamilyStyles = {
    sarabun: { fontFamily: 'var(--font-sarabun), sans-serif' },
    noto: { fontFamily: 'var(--font-noto), sans-serif' },
    inter: { fontFamily: 'var(--font-inter), sans-serif' },
    system: { fontFamily: 'system-ui, -apple-system, sans-serif' },
  };

  const lineSpacingValues = {
    tight: '1.6',
    normal: '1.9',
    relaxed: '2.2',
    loose: '2.6',
  };

  return (
    <div
      className={`novel-content ${fontSizeClasses[fontSize]} text-gray-800 dark:text-gray-200`}
      style={{
        ...fontFamilyStyles[fontFamily],
        lineHeight: lineSpacingValues[lineSpacing],
        maxWidth: `${maxWidth}px`,
        margin: '0 auto',
      }}
    >
      {paragraphs.map((paragraph, index) => {
        const isDialogue = paragraph.startsWith('"') || paragraph.startsWith('"') ||
          paragraph.startsWith('「') || paragraph.startsWith("'");

        return (
          <p
            key={index}
            className={`${isDialogue ? 'novel-dialogue' : ''}`}
          >
            {paragraph}
          </p>
        );
      })}
    </div>
  );
}

export default function ReaderPage() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const novelIdParam = searchParams.get('novel');
  const chapterParam = searchParams.get('chapter');

  const [selectedNovel, setSelectedNovel] = useState<FeaturedNovel | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingChapter, setIsLoadingChapter] = useState(false);
  const [error, setError] = useState('');
  // A finished translation whose save failed; the button in the error box saves it again.
  const [unsaved, setUnsaved] = useState<{ chapter: Chapter; translated: string; report: AgenticReport } | null>(null);
  const [novelData, setNovelData] = useState<NovelData | null>(null);
  const [isTranslating, setIsTranslating] = useState(false);
  const [stage, setStage] = useState<TranslationStage>('names');
  // Names found on this page, by novel: readers cannot store them.
  const foundNames = useRef<Record<string, GlossaryTerm[]>>({});
  // Stories made on this page, by novel: a reader cannot store them.
  const madeStories = useRef<Record<string, ChapterStory[]>>({});
  const [viewMode, setViewMode] = useState<ViewMode>('original');
  const [fontSize, setFontSize] = useState<FontSize>('medium');
  const [fontFamily, setFontFamily] = useState<FontFamily>('sarabun');
  const [lineSpacing, setLineSpacing] = useState<LineSpacing>('normal');
  const [textWidth, setTextWidth] = useState<number>(768); // max-width in pixels
  const [showChapterList, setShowChapterList] = useState(false);
  const [readingProgress, setReadingProgress] = useState(0);
  const [currentChapterForNav, setCurrentChapterForNav] = useState(1);
  // Every chapter of the open novel: novelData holds only the parts loaded so far
  const [chapterCount, setChapterCount] = useState(0);
  const [listStart, setListStart] = useState(0); // Chapters of the novel before the first one loaded
  const moves = useRef(0); // Counts every way to another chapter: only the latest one may change the page
  const loads = useRef(0); // Only the latest load of a novel may fill the page
  const turning = useRef(0); // The move that fetches the next part of the list
  const [showNovelSelector, setShowNovelSelector] = useState(false);
  const [customNovelUrl, setCustomNovelUrl] = useState('');
  // Adding novels and saving chapter text change the shared catalog: the
  // backend allows it for admins only, so readers skip those calls.
  const { isAdmin, loading: roleLoading } = useIsAdmin();
  const admin = useRef(false); // For a translation that began before the role was known
  useEffect(() => {
    admin.current = isAdmin;
  }, [isAdmin]);
  const ownChecked = useRef(new Set<string>()); // Chapters whose own translation was asked for
  const ownRead = useRef(new Set<string>()); // Those of them that were answered
  const madeHere = useRef(new Set<string>()); // Chapters translated on this page
  const pickedView = useRef<string | undefined>(undefined); // The chapter whose view the reader chose
  const saving = useRef<Promise<unknown>>(Promise.resolve()); // One save at a time, so the newest text is written last
  const failedSave = useRef<string | undefined>(undefined); // The chapter that the save button is for
  const newestSave = useRef(new Map<string, number>()); // How many saves each chapter had
  // Whose page this is: another tab may sign someone else in before a translation is ready.
  const reader = useRef<string | undefined>(undefined);
  useEffect(() => {
    reader.current = currentUserId();
    // Signed out or in as someone else in another tab: nothing private may stay on this page.
    const onStorage = () => {
      if (currentUserId() !== reader.current) reloadForReader();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);
  const [isLoadingCustomNovel, setIsLoadingCustomNovel] = useState(false);
  const [selectedProvider, setSelectedProvider] = useState<AIProvider>('openai');
  const [showRefineModal, setShowRefineModal] = useState(false);
  const [isRefining, setIsRefining] = useState(false);

  const contentRef = useRef<HTMLDivElement>(null);

  const inAddress = useRef(''); // The chapter that this page itself wrote into the address
  const asked = useRef<number | undefined>(undefined); // The chapter to try again after a failure
  const failedTurn = useRef<1 | -1 | undefined>(undefined); // Or the turn, when the list beyond did not load

  // Initialize from URL params
  useEffect(() => {
    if (!novelIdParam) return;
    if (chapterParam && inAddress.current === `${novelIdParam} ${chapterParam}`) return; // Already open
    inAddress.current = '';
    loads.current++;
    let stale = false;
    setIsLoading(true);
    setSelectedNovel(null);
    setNovelData(null);
    setError('');
    findNovel(novelIdParam)
      .then(async novel => {
        // Without a chapter in the address: on from where the reader was
        const named = parseInt(chapterParam ?? '', 10);
        const from = Number.isNaN(named) ? undefined : named;
        // What the library knows, for a novel with no kept place
        const fallback = parseInt(new URLSearchParams(window.location.search).get('from') ?? '', 10) || undefined;
        // Back to a page of who was signed in here before: that chapter is their place, not this reader's
        const owner: string | undefined = window.history.state?.placeOf;
        const theirs = owner !== undefined && owner !== (currentUserId() ?? '');
        const chapter = from !== undefined && !theirs ? from
          : novel ? (await lastPlace(novel.id)) ?? (owner === '' ? from : undefined) ?? fallback : undefined;
        if (stale) return;
        if (!novel) {
          setIsLoading(false);
          setError('ไม่พบนิยายเรื่องนี้');
          return;
        }
        setSelectedNovel(novel);
        loadNovel(novel, chapter);
      })
      .catch(err => {
        if (stale) return;
        setIsLoading(false);
        setError(err?.response?.status === 401
          ? 'การเข้าสู่ระบบหมดอายุ กรุณาเข้าสู่ระบบอีกครั้งเพื่ออ่านต่อจากที่ค้างไว้'
          : 'โหลดนิยายไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
      });
    return () => {
      stale = true;
    };
  }, [novelIdParam, chapterParam]);

  // Load settings
  useEffect(() => {
    const settings = localStorage.getItem('readerSettings');
    if (settings) {
      const parsed = JSON.parse(settings);
      setFontSize(parsed.fontSize || 'medium');
      setFontFamily(parsed.fontFamily || 'sarabun');
      setLineSpacing(parsed.lineSpacing || 'normal');
      setTextWidth(parsed.textWidth || 768);
    }
    // Start with the provider that has a key; after that the reader's choice counts.
    usableKeys().then(keys => setSelectedProvider(chosen => providerWithKey(chosen, keys))).catch(() => {});
  }, []);

  // Save settings
  useEffect(() => {
    localStorage.setItem('readerSettings', JSON.stringify({
      fontSize,
      fontFamily,
      lineSpacing,
      textWidth,
    }));
  }, [fontSize, fontFamily, lineSpacing, textWidth]);

  // Track reading progress
  useEffect(() => {
    const handleScroll = () => {
      if (contentRef.current) {
        const { scrollTop, scrollHeight, clientHeight } = contentRef.current;
        const progress = (scrollTop / (scrollHeight - clientHeight)) * 100;
        setReadingProgress(Math.round(progress));
      }
    };

    const contentEl = contentRef.current;
    if (contentEl) {
      contentEl.addEventListener('scroll', handleScroll);
      return () => contentEl.removeEventListener('scroll', handleScroll);
    }
  }, [novelData]);

  const loadNovel = async (novel: FeaturedNovel, startChapter?: number) => {
    moves.current++;
    const load = ++loads.current;
    asked.current = startChapter;
    const replaced = () => load !== loads.current;
    setIsLoadingChapter(false);
    setIsLoading(true);
    setError('');
    setUnsaved(null);
    setNovelData(null);
    ownChecked.current = new Set();
    ownRead.current = new Set();
    madeHere.current = new Set();

    try {
      // Try to load from database first
      try {
        const novelFromDb = await novelApi.getNovel(novel.id);

        // If a specific chapter is requested, fetch it directly by number
        let targetChapter: DbChapter | null = null;
        if (startChapter !== undefined) {
          try {
            targetChapter = await chapterApi.getChapterByNumber(novel.id, startChapter);
          } catch (err) {
            console.log('Chapter not found by number, will try to find in list');
          }
        }

        // Load surrounding chapters for navigation
        const guess = Math.floor((Math.max(startChapter ?? 1, 1) - 1) / CHAPTERS_PER_LOAD) * CHAPTERS_PER_LOAD;
        const { chapters: dbChapters, total, offset } = await chapterApi.listChapters(novel.id, CHAPTERS_PER_LOAD, guess, startChapter);

        if (replaced()) return;
        if (dbChapters.length > 0 || targetChapter) {
          // Combine target chapter with surrounding chapters if needed
          let allChapters = dbChapters;
          let initialChapterIndex = 0;

          if (targetChapter && startChapter !== undefined) {
            // Check if target chapter is already in the list
            const existingIndex = dbChapters.findIndex(ch => ch.chapter_number === startChapter);
            if (existingIndex >= 0) {
              initialChapterIndex = existingIndex;
            } else {
              // Target chapter not in list, add it and sort
              allChapters = [...dbChapters, targetChapter].sort((a, b) => a.chapter_number - b.chapter_number);
              initialChapterIndex = allChapters.findIndex(ch => ch.chapter_number === startChapter);
            }
          } else if (startChapter !== undefined) {
            // No such chapter: the next one there is, or the last
            const foundIndex = dbChapters.findIndex(ch => ch.chapter_number >= startChapter);
            initialChapterIndex = foundIndex >= 0 ? foundIndex : dbChapters.length - 1;
          }

          setChapterCount(Math.max(total, offset + allChapters.length));
          setListStart(offset);
          setNovelData({
            title: novelFromDb.title || novel.titleTh,
            original_title: novelFromDb.original_title || novel.titleZh,
            author: novelFromDb.author || novel.authorTh,
            description: novelFromDb.description || novel.descriptionTh,
            cover_image_url: novelFromDb.cover_image_url || novel.coverUrl,
            chapters: allChapters.map(fromDb),
            currentChapterIndex: initialChapterIndex,
            novelId: novel.id,
          });

          // If the target chapter doesn't have content, fetch it
          const currentTargetChapter = allChapters[initialChapterIndex];
          if (currentTargetChapter && !currentTargetChapter.original_content && currentTargetChapter.source_url) {
            const chapterResult = await aiApi.fetchChapterContent(currentTargetChapter.source_url);
            setNovelData(prev => withText(prev, fromDb(currentTargetChapter), chapterResult.content));
          }

          setIsLoading(false);
          return;
        }
      } catch (dbErr) {
        console.log('Novel not in database, will scrape from source');
      }

      if (replaced()) return;
      // If not in database, scrape from source
      const result = await aiApi.scrapeNovel(novel.chapterListUrl, novel.sourceType === 'korean' ? 'ko' : 'zh');

      if (replaced()) return;
      // Find the chapter by chapter_number (in case there are gaps in chapter numbers)
      let initialChapterIndex = 0;
      if (startChapter !== undefined) {
        const foundIndex = result.chapters.findIndex(ch => ch.chapter_number === startChapter);
        initialChapterIndex = foundIndex >= 0 ? foundIndex : 0;
      }

      setChapterCount(result.chapters.length);
      setListStart(0);
      setNovelData({
        title: result.title || novel.titleTh,
        original_title: result.original_title || novel.titleZh,
        author: result.author || novel.authorTh,
        description: result.description || novel.descriptionTh,
        cover_image_url: result.cover_image_url || novel.coverUrl,
        chapters: result.chapters.map(ch => ({
          ...ch,
          translated: undefined,
        })),
        currentChapterIndex: initialChapterIndex,
        novelId: novel.id,
      });

      // Fetch content for the initial chapter if empty
      if (result.chapters.length > 0 && !result.chapters[initialChapterIndex]?.content) {
        const initialChapter = result.chapters[initialChapterIndex];
        if (initialChapter?.url) {
          try {
            const chapterResult = await aiApi.fetchChapterContent(initialChapter.url);
            setNovelData(prev => withText(prev, initialChapter, chapterResult.content));
          } catch (err) {
            console.error('Failed to fetch initial chapter:', err);
          }
        }
      }
    } catch (err: any) {
      if (!replaced()) setError('ดึงนิยายจากเว็บต้นทางไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
    } finally {
      if (!replaced()) setIsLoading(false);
    }
  };

  const handleNovelSelect = (novel: FeaturedNovel) => {
    // Navigate to chapter selection page
    router.push(`/app/chapters?novel=${novel.id}`);
  };

  const handleAddCustomNovel = async () => {
    if (!customNovelUrl.trim()) return;

    setIsLoadingCustomNovel(true);
    setError('');

    try {
      const response = await fetch('/api/novels', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeader(),
        },
        body: JSON.stringify({
          url: customNovelUrl.trim(),
          source_lang: 'zh',
          target_lang: 'th',
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error('เพิ่มนิยายไม่สำเร็จ กรุณาตรวจลิงก์แล้วลองใหม่');
      }

      const { novel_id, title } = data.data;
      await libraryApi.add({ novel_id, title: title || '' })
        .catch(err => console.error('Failed to add to the library:', err)); // Opening it adds it as well

      // Clear input and navigate to chapters
      setCustomNovelUrl('');
      router.push(`/app/chapters?novel=${novel_id}`);
    } catch (err: any) {
      setError(err.message || 'เพิ่มนิยายไม่สำเร็จ กรุณาตรวจลิงก์แล้วลองใหม่');
    } finally {
      setIsLoadingCustomNovel(false);
    }
  };

  const showError = (err: unknown) => {
    const { title, message, suggestion } = getErrorDisplay(err);
    setError(isOtherAccount(err) ? OTHER_ACCOUNT : `${title}: ${message}\n\n💡 ${suggestion}`);
  };

  const pickView = (mode: ViewMode) => {
    pickedView.current = openId.current;
    setViewMode(mode);
  };

  // An admin saves to the chapter every reader sees, a reader to their own account.
  const saveTranslation = async (chapter: Chapter, translated: string, report: AgenticReport) => {
    const id = chapter.id;
    if (!id) {
      setError(NOT_IN_CATALOG);
      return;
    }
    madeHere.current.add(id); // Newer than anything still on its way from the server
    if (!admin.current && !AI_PROXY_PATH) return;
    const number = (newestSave.current.get(id) ?? 0) + 1;
    newestSave.current.set(id, number);
    failedSave.current = undefined;
    setUnsaved(null);
    try {
      const save = saving.current.then((): Promise<unknown> => (admin.current
        ? chapterApi.saveTranslation(id, translated, report)
        : myTranslationApi.save(id, translated, report, reader.current)));
      saving.current = save.catch(() => undefined);
      await save;
      if (failedSave.current && failedSave.current !== id) return; // Another chapter still waits for its button
      setUnsaved(null);
      setError('');
    } catch (err) {
      console.error('Failed to save translation:', err);
      if (isOtherAccount(err)) {
        setError(OTHER_ACCOUNT);
        return;
      }
      if (newestSave.current.get(id) !== number) return; // A newer text of this chapter is on its way: do not offer the old one
      failedSave.current = id;
      setUnsaved({ chapter, translated, report });
      setError(`แปลบทที่ ${chapter.chapter_number} เสร็จแล้ว แต่บันทึกไม่สำเร็จ คำแปลนี้จะหายเมื่อปิดหน้า`);
    }
  };

  // Written to the chapter it was made for, also when the reader has moved on meanwhile.
  const showTranslation = (chapter: Chapter, translated: string, report?: AgenticReport) =>
    setNovelData(prev => prev && {
      ...prev,
      chapters: prev.chapters.map(ch => (ch.url === chapter.url && ch.chapter_number === chapter.chapter_number ? { ...ch, translated, report } : ch)),
    });

  // The saved translation to show: the reader's own, unless that one is Google's and everyone's is not.
  const savedTranslation = async (chapter: Chapter, onError: (err: unknown) => null, onOwnError = onError) => {
    if (!chapter.id) return null;
    const [shared, own] = await Promise.all([
      chapterApi.getChapter(chapter.id).catch(onError),
      admin.current || !AI_PROXY_PATH ? null : myTranslationApi.get(chapter.id, reader.current).catch(onOwnError),
    ]);
    const all = shared?.is_translated && shared.content ? shared : null;
    return own && !(all && byGoogle(own.translation_report) && !byGoogle(all.translation_report)) ? own : all;
  };

  // A reader's own translation is not in the chapter list, so it is asked for when the chapter opens.
  const openChapter = novelData?.chapters[novelData.currentChapterIndex];
  const openId = useRef<string | undefined>(undefined);
  useEffect(() => {
    openId.current = openChapter?.id;
  }, [openChapter?.id]);
  useEffect(() => {
    const id = openChapter?.id;
    const asked = ownChecked.current;
    if (!id || roleLoading || isAdmin || !AI_PROXY_PATH || asked.has(id)) return;
    asked.add(id);
    myTranslationApi.get(id, reader.current).then(own => {
      if (asked === ownChecked.current) ownRead.current.add(id);
      // Translated on this page or loaded again meanwhile: that is the newer one
      if (!own || asked !== ownChecked.current || madeHere.current.has(id)) return;
      if (openChapter.translated && byGoogle(own.translation_report) && !byGoogle(openChapter.report)) return;
      showTranslation(openChapter, own.content, own.translation_report);
      if (openId.current === id && pickedView.current !== id) setViewMode('translated');
    }).catch(() => asked.delete(id)); // Asked again the next time the chapter opens
  }, [openChapter?.id, roleLoading, isAdmin]);

  // The names to translate a chapter with; new ones are found (and stored by an admin) first.
  const glossaryFor = async (chapter: Chapter, ai?: { provider: AIProvider; openaiApiKey?: string; geminiApiKey?: string }) => {
    const novelId = novelData?.novelId || '';
    const before = ai ? await storyBefore(novelId, chapter.chapter_number, madeStories.current[novelId] ?? []) : {};
    const glossary = await chapterGlossary({
      text: chapter.content,
      novelId,
      canSave: isAdmin && Boolean(chapter.id),
      found: foundNames.current[novelId] ?? [],
      storyBefore: before.story,
      ai,
    });
    foundNames.current[novelId] = glossary.found;
    const warnings = [...glossary.warnings, ...(before.warning ? [before.warning] : [])];
    // One made without the chapters before it would make every later chapter forget them.
    if (glossary.story && !before.warning) {
      const number = chapter.chapter_number;
      const others = (madeStories.current[novelId] ?? []).filter(made => made.chapter_number !== number);
      madeStories.current[novelId] = [...others, { chapter_number: number, story: glossary.story }];
      if (isAdmin && chapter.id) {
        await storyApi.save(chapter.id, glossary.story).catch(() => warnings.push('บันทึกเรื่องของบทนี้ไม่ได้ บทต่อไปอาจไม่รู้เรื่องในบทนี้'));
      }
    }
    return { ...glossary, story: storyForTranslating(before.story, glossary.story), warnings };
  };

  const handleTranslate = async () => {
    if (!novelData || novelData.chapters.length === 0) return;

    setIsTranslating(true);
    setStage('names');
    setError('');
    setUnsaved(null);

    try {
      const currentChapter = novelData.chapters[novelData.currentChapterIndex];

      // Get settings from localStorage
      const settingsStr = localStorage.getItem('appSettings');
      const settings = settingsStr ? JSON.parse(settingsStr) : {};

      // Someone may have saved a translation since the page was opened.
      // Not knowing about the reader's own one stops here: a new one would replace it.
      const saved = await savedTranslation(currentChapter, () => null, err => { throw err; });
      if (saved) {
        showTranslation(currentChapter, saved.content, saved.translation_report);
        setViewMode('translated');
        return; // Exit early, no need to translate
      }

      // Use agentic translation if the reader has an AI key
      const keys = await usableKeys();
      const provider = providerWithKey(selectedProvider, keys);
      let translatedText: string;
      let report: AgenticReport;

      if (keys.openai || keys.gemini) {
        setSelectedProvider(provider);
        const glossary = await glossaryFor(currentChapter, {
          provider,
          ...keys.own,
        });
        setStage('ai');
        const agenticResult = await aiApi.translateAgentic(currentChapter.content, {
          novelId: novelData.novelId,
          novelTitle: novelData.original_title,
          novelTitleTh: novelData.title,
          author: novelData.author,
          chapterNumber: currentChapter.chapter_number,
          chapterTitle: currentChapter.title,
          genre: settings.defaultGenre || 'fantasy',
          tone: settings.defaultTone || 'dark',
          provider,
          twoStep: settings.twoStepTranslation !== false,
          terminology: glossary.terms,
          story: glossary.story,
          pronounStyle: settings.pronounStyle || 'traditional',
          ...keys.own,
        });
        translatedText = agenticResult.translated_text;
        report = toReport(agenticResult, glossary);
      } else {
        // Fallback to Google Translate
        setStage('google');
        const glossary = await glossaryFor(currentChapter);
        const googleResult = await aiApi.translateContent(currentChapter.content, 'zh', 'th', glossary.terms, novelData.novelId);
        translatedText = googleResult.translated_text;
        report = { model_used: 'google-translate', tokens_used: 0 };
      }

      showTranslation(currentChapter, translatedText, report);
      await saveTranslation(currentChapter, translatedText, report);

      // Don't auto-switch to translated - user clicks the tab to switch
      // But since they clicked the translate tab/button, switch to Thai
      setViewMode('translated');
    } catch (err) {
      showError(err);
    } finally {
      setIsTranslating(false);
    }
  };

  const handleRefine = async (options: {
    provider?: AIProvider;
    improveStyle?: boolean;
    fixIssues?: boolean;
  }) => {
    // One at a time: a slow first answer must not replace a newer one.
    if (!novelData || !currentChapter || isRefining) return;

    setIsRefining(true);
    setStage('names');
    setShowRefineModal(false);
    setError('');
    setUnsaved(null);

    try {
      const settingsStr = localStorage.getItem('appSettings');
      const settings = settingsStr ? JSON.parse(settingsStr) : {};
      const currentChapter = novelData.chapters[novelData.currentChapterIndex];

      // Their own one was not read when the chapter opened, or not yet: a new one may not replace what they never saw.
      const id = currentChapter.id;
      if (id && !admin.current && AI_PROXY_PATH && !ownRead.current.has(id) && !madeHere.current.has(id)) {
        const [checked, read] = [ownChecked.current, ownRead.current]; // The list may be loaded again meanwhile
        const mine = await myTranslationApi.get(id, reader.current);
        checked.add(id);
        read.add(id);
        // As when the chapter opens: Google's does not come before the AI's
        if (mine && !(currentChapter.translated && byGoogle(mine.translation_report) && !byGoogle(currentChapter.report))) {
          showTranslation(currentChapter, mine.content, mine.translation_report);
          return;
        }
      }

      const { own, ...has } = await usableKeys();
      // Without a key a Google translation can still be made again, by Google
      if (!has.openai && !has.gemini && translationStats?.model === 'google-translate') {
        // The AI may have translated it since the page was opened; not knowing stops here
        const saved = await savedTranslation(currentChapter, err => { throw err; });
        if (saved && !byGoogle(saved.translation_report)) {
          showTranslation(currentChapter, saved.content, saved.translation_report);
          return;
        }
        setStage('google');
        const { terms } = await glossaryFor(currentChapter);
        const again = await aiApi.translateContent(currentChapter.content, 'zh', 'th', terms, novelData.novelId);
        const googleReport = { model_used: 'google-translate', tokens_used: 0 };
        showTranslation(currentChapter, again.translated_text, googleReport);
        await saveTranslation(currentChapter, again.translated_text, googleReport);
        return;
      }

      const providerToUse = options.provider || selectedProvider;
      setSelectedProvider(providerToUse);

      const glossary = await glossaryFor(currentChapter, {
        provider: providerToUse,
        ...own,
      });
      setStage('ai');
      const agenticResult = await aiApi.translateAgentic(currentChapter.content, {
        novelId: novelData.novelId,
        novelTitle: novelData.original_title,
        novelTitleTh: novelData.title,
        author: novelData.author,
        chapterNumber: currentChapter.chapter_number,
        chapterTitle: currentChapter.title,
        genre: settings.defaultGenre || 'fantasy',
        tone: settings.defaultTone || 'dark',
        provider: providerToUse,
        twoStep: true, // Always use two-step for refinement
        terminology: glossary.terms,
        story: glossary.story,
        pronounStyle: settings.pronounStyle || 'traditional',
        ...own,
      });

      // A Google translation, one with text missing or an unpolished draft may not replace the one the reader wanted to improve.
      if (fallbackWarning(agenticResult) || agenticResult.incomplete || agenticResult.unpolished) {
        setError(['แปลใหม่ไม่สำเร็จ จึงเก็บคำแปลเดิมไว้', ...toTranslationStats(agenticResult).warnings].join('\n'));
        return;
      }

      const report = toReport(agenticResult, glossary);
      showTranslation(currentChapter, agenticResult.translated_text, report);
      await saveTranslation(currentChapter, agenticResult.translated_text, report);
    } catch (err) {
      showError(err);
    } finally {
      setIsRefining(false);
    }
  };

  const handleChapterChange = async (index: number, data: NovelData | null = novelData) => {
    if (!data || index < 0 || index >= data.chapters.length) return;

    const move = ++moves.current;
    const targetChapter = data.chapters[index];

    // Smart: if already translated, show Thai; otherwise show original
    if (targetChapter.translated || targetChapter.isTranslated) {
      setViewMode('translated');
    } else {
      setViewMode('original');
    }

    // If chapter content is empty, fetch it on-demand
    if (!targetChapter.content) {
      setIsLoadingChapter(true);
      try {
        const result = await aiApi.fetchChapterContent(targetChapter.url);

        // Save original content to DB so it persists (admin only)
        if (isAdmin && targetChapter.id && result.content) {
          fetch(`/api/chapters/update?id=${targetChapter.id}`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...authHeader(),
            },
            body: JSON.stringify({
              original_content: result.content,
              word_count: result.content.length,
              is_scraped: true,
            })
          }).catch(err => console.warn('Failed to save chapter content to DB:', err));
        }

        setNovelData(prev => withText(prev, targetChapter, result.content));
        if (move !== moves.current) return; // The reader went somewhere else meanwhile
      } catch (err: any) {
        if (move !== moves.current) return;
        asked.current = targetChapter.chapter_number;
        failedTurn.current = undefined;
        setError(CHAPTER_FAILED);
        setIsLoadingChapter(false);
        return;
      }
    }
    setIsLoadingChapter(false);
    setError(shown => (shown === CHAPTER_FAILED ? '' : shown));
    // A list only changes in a move, so the index still holds
    setNovelData(prev => prev ? { ...prev, currentChapterIndex: index } : null);

    setShowChapterList(false);

    if (contentRef.current) {
      contentRef.current.scrollTop = 0;
    }
  };

  // To the chapter before or after. Only a part of a long novel is loaded; at its edge the next part is fetched.
  const turnPage = async (by: 1 | -1) => {
    if (!novelData || (turning.current && turning.current === moves.current)) return;
    const index = novelData.currentChapterIndex + by;
    if (novelData.chapters[index]) return handleChapterChange(index);
    if (listStart + index < 0 || listStart + index >= chapterCount || !novelData.novelId) return;

    const { novelId } = novelData;
    const move = ++moves.current;
    const from = by > 0 ? listStart + index : Math.max(0, listStart - CHAPTERS_PER_LOAD);
    turning.current = move;
    setIsLoadingChapter(true);
    try {
      const { chapters } = await chapterApi.listChapters(novelId, by > 0 ? CHAPTERS_PER_LOAD : listStart - from, from);
      if (move !== moves.current) return;
      const known = new Set(novelData.chapters.map(ch => ch.chapter_number));
      const more = chapters.map(fromDb).filter(ch => !known.has(ch.chapter_number));
      if (more.length === 0) return;
      const added = by > 0 ? 0 : more.length;
      const joined = (old: NovelData): NovelData => ({
        ...old,
        chapters: by > 0 ? [...old.chapters, ...more] : [...more, ...old.chapters],
        currentChapterIndex: old.currentChapterIndex + added,
      });
      setNovelData(prev => prev && joined(prev));
      setListStart(start => start - added);
      await handleChapterChange(index + added, joined(novelData));
    } catch {
      if (move === moves.current) {
        failedTurn.current = by;
        setError(CHAPTER_FAILED);
      }
    } finally {
      if (move === moves.current) {
        turning.current = 0;
        setIsLoadingChapter(false);
      }
    }
  };
  const tryAgain = () => {
    if (!selectedNovel) return window.location.reload();
    if (error !== CHAPTER_FAILED) return loadNovel(selectedNovel, openNumber ?? asked.current);
    if (!failedTurn.current) return loadNovel(selectedNovel, asked.current);
    setError('');
    return turnPage(failedTurn.current);
  };
  const handlePreviousChapter = () => turnPage(-1);
  const handleNextChapter = () => turnPage(1);

  const jumpToChapter = (number: number) => {
    if (!novelData || !(number >= 1)) return;
    const index = novelData.chapters.findIndex(ch => ch.chapter_number === number);
    if (index >= 0) {
      handleChapterChange(index);
    } else if (selectedNovel && novelData.chapters.length < chapterCount) {
      setShowChapterList(false);
      loadNovel(selectedNovel, number);
    }
  };

  // Keyboard navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't trigger if user is typing in an input
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      switch (e.key) {
        case 'ArrowLeft':
          e.preventDefault();
          handlePreviousChapter();
          break;
        case 'ArrowRight':
          e.preventDefault();
          handleNextChapter();
          break;
        case 'Home':
          e.preventDefault();
          if (novelData && novelData.chapters.length > 0) handleChapterChange(0);
          break;
        case 'End':
          e.preventDefault();
          if (novelData) handleChapterChange(novelData.chapters.length - 1);
          break;
        case 't':
          // Toggle view mode
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            pickedView.current = openId.current;
            setViewMode(prev => {
              const modes: ViewMode[] = ['original', 'translated', 'sideBySide'];
              const idx = modes.indexOf(prev);
              return modes[(idx + 1) % modes.length];
            });
          }
          break;
        case 'f':
          // Toggle font size
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            setFontSize(prev => {
              const sizes: FontSize[] = ['small', 'medium', 'large', 'xlarge'];
              const idx = sizes.indexOf(prev);
              return sizes[(idx + 1) % sizes.length];
            });
          }
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [novelData, handleChapterChange]);

  const currentChapter = novelData?.chapters[novelData.currentChapterIndex];
  const place = listStart + (novelData?.currentChapterIndex ?? 0) + 1;
  const translationStats = currentChapter?.report && toTranslationStats(currentChapter.report);
  const translatedContent = currentChapter?.translated || '';
  const originalContent = currentChapter?.content || '';
  const hasText = !!(originalContent || translatedContent);

  // New feature hooks (must be after currentChapter is defined)
  const userId = currentUserId();
  const catalog = useNovelCatalog();
  const { feedbackList, qualityScore, submitFeedback } = useTranslationFeedback(
    novelData?.novelId || '',
    currentChapter?.chapter_number
  );
  const { currentProgress, saveCurrentProgress } = useCurrentReadingSession(novelData?.novelId || '');
  const { bookmarks, addBookmark, getBookmarksForNovel } = useBookmarks(userId);

  // The open chapter goes into the address, so that loading the page again does not go back to an earlier one.
  const openNumber = currentChapter?.chapter_number;
  useEffect(() => {
    const novelId = novelData?.novelId;
    if (!novelId || novelId !== novelIdParam || openNumber === undefined) return;
    inAddress.current = `${novelId} ${openNumber}`;
    const params = new URLSearchParams(window.location.search);
    const placeOf = currentUserId() ?? '';
    if (params.get('chapter') === String(openNumber) && window.history.state?.placeOf === placeOf) return;
    params.set('novel', novelId);
    params.set('chapter', String(openNumber));
    params.delete('from');
    window.history.replaceState({ placeOf }, '', `${window.location.pathname}?${params}`);
    // Only when another chapter opens: an address that changes first is for the effect above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [novelData?.novelId, openNumber]);

  // Only a chapter whose text arrived counts as the place reached.
  useEffect(() => {
    if (novelData?.novelId && openNumber !== undefined && hasText) keepPlace(novelData.novelId, openNumber);
  }, [novelData?.novelId, openNumber, hasText]);

  // A novel that is opened goes to the reader's library, on the server.
  const openedNovel = novelData && novelData.chapters.length > 0 ? novelData.novelId : undefined;
  useEffect(() => {
    if (!openedNovel || !novelData || !currentUserId()) return;
    libraryApi.add({
      novel_id: openedNovel,
      title: selectedNovel?.titleTh || novelData.title,
      author: selectedNovel?.authorTh || novelData.author,
      chapter_number: hasText ? currentChapter?.chapter_number : undefined,
    }).catch(err => console.error('Failed to add to the library:', err));
    // On opening a novel, and again when the text of a chapter arrives later: only then is it the chapter reached.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openedNovel, hasText]);

  const novelBookmarks = novelData?.novelId ? getBookmarksForNovel(novelData.novelId) : [];

  const handleAddBookmark = async (
    _novelId: string,
    chapterNumber: number,
    position: number,
    note?: string
  ) => {
    return addBookmark(_novelId, chapterNumber, position, note);
  };

  const handleFeedbackSubmit = async (data: {
    rating: number;
    comment?: string;
    has_errors?: boolean;
    error_details?: Array<{ type: string; description: string; original_text?: string; corrected_text?: string }>;
  }) => {
    return submitFeedback(data);
  };

  const ReadingSkeleton = () => (
    <div className="space-y-6 py-8">
      <Skeleton variant="title" className="w-2/3 mx-auto" />
      <Skeleton variant="text" className="w-full" />
      <Skeleton variant="text" className="w-full" />
      <Skeleton variant="text" className="w-5/6" />
      <Skeleton variant="text" className="w-full" />
      <Skeleton variant="text" className="w-4/5" />
      <Skeleton variant="text" className="w-full" />
      <Skeleton variant="text" className="w-full" />
      <Skeleton variant="text" className="w-3/4" />
    </div>
  );

  return (
    <div className="max-w-5xl mx-auto space-y-4">
      {/* Reading Progress Bar */}
      {readingProgress > 0 && (
        <div className="sticky top-0 z-20 bg-white/80 dark:bg-gray-900/80 backdrop-blur-lg border-b border-gray-200 dark:border-gray-800 px-4 py-2 flex items-center justify-between text-xs">
          <div className="flex items-center gap-3">
            <div className="h-1.5 w-32 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
              <div className="h-full bg-gradient-to-r from-blue-600 to-purple-600 transition-all" style={{ width: `${readingProgress}%` }} />
            </div>
            <span className="text-gray-500 dark:text-gray-400">{Math.round(readingProgress)}% ของบทนี้</span>
          </div>
        </div>
      )}

      {/* Novel Selector */}
      {!novelData && !isLoading && (
        <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-lg border border-gray-200 dark:border-gray-700 p-6">
          <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
            <BookOpen size={24} className="text-blue-600 dark:text-blue-400" /> เลือกนิยายที่ต้องการอ่าน
          </h2>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {catalog.map(novel => (
              <button
                key={novel.id}
                onClick={() => handleNovelSelect(novel)}
                className="group bg-gray-50 dark:bg-gray-800 rounded-xl p-4 border border-gray-200 dark:border-gray-700 hover:border-blue-500 hover:shadow-lg transition-all text-left"
              >
                <div className="flex items-start gap-3">
                  <img
                    src={novel.coverUrl}
                    alt={novel.title}
                    className="w-16 h-20 object-cover rounded-lg shadow"
                    onError={(e) => {
                      e.currentTarget.style.visibility = 'hidden';
                    }}
                  />
                  <div className="flex-1 min-w-0">
                    <h3 className="font-semibold text-gray-900 dark:text-white truncate group-hover:text-blue-600">
                      {novel.titleTh}
                    </h3>
                    <p className="text-sm text-gray-500 dark:text-gray-400 truncate">
                      {novel.authorTh}
                    </p>
                    <div className="mt-2 flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
                      {novel.category && (
                        <span className="px-2 py-0.5 bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 rounded">
                          {novel.category}
                        </span>
                      )}
                      {novel.totalChapters > 0 && <span>{novel.totalChapters} บท</span>}
                    </div>
                  </div>
                </div>
              </button>
            ))}
          </div>

          {catalog.length === 0 && (
            <div className="text-center py-8 text-gray-500 dark:text-gray-400">
              <p>ยังไม่มีนิยายในระบบ</p>
            </div>
          )}

          {/* Custom URL Input (admins: it adds the novel to the shared catalog) */}
          {isAdmin && (
          <div className="mt-6 pt-6 border-t border-gray-200 dark:border-gray-700">
            <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3">
              ➕ เพิ่มนิยายจาก URL
            </h3>
            <div className="flex gap-2">
              <input
                type="text"
                value={customNovelUrl}
                onChange={(e) => setCustomNovelUrl(e.target.value)}
                placeholder="https://www.piaotia.com/html/6/6760/"
                className="flex-1 px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg dark:bg-gray-800 dark:text-white text-sm"
              />
              <button
                onClick={handleAddCustomNovel}
                disabled={isLoadingCustomNovel}
                className="px-4 py-2 bg-gradient-to-r from-green-600 to-teal-600 text-white rounded-lg font-medium hover:opacity-90 disabled:opacity-50 text-sm whitespace-nowrap"
              >
                {isLoadingCustomNovel ? 'กำลังเพิ่ม...' : 'เพิ่มนิยาย'}
              </button>
            </div>
            <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
              รองรับ: piaotia.com, qidian.com และเว็บไซต์นิยายจีนอื่นๆ
            </p>
          </div>
          )}
        </div>
      )}

      {/* Loading State */}
      {isLoading && <ReadingSkeleton />}

      {/* Error State */}
      {error && !isLoading && (
        <div className="bg-red-50 dark:bg-red-900/30 rounded-xl p-4 border border-red-200 dark:border-red-800">
          <p className="whitespace-pre-line text-red-600 dark:text-red-400">{error}</p>
          {error !== NOT_IN_CATALOG && <button
            onClick={() => (error === OTHER_ACCOUNT ? reloadForReader() : unsaved ? saveTranslation(unsaved.chapter, unsaved.translated, unsaved.report) : tryAgain())}
            className="mt-2 px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700"
          >
            {error === OTHER_ACCOUNT ? 'โหลดหน้าใหม่' : unsaved ? 'บันทึกอีกครั้ง' : 'ลองอีกครั้ง'}
          </button>}
        </div>
      )}

      {/* Novel Content */}
      {novelData && currentChapter && !isLoading && (
        <div className="space-y-4">
          {/* Novel Header */}
          <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-lg border border-gray-200 dark:border-gray-700 p-4">
            <div className="flex flex-wrap sm:flex-nowrap items-start gap-4">
              <img
                src={novelData.cover_image_url || selectedNovel?.coverUrl}
                alt={novelData.title}
                className="w-20 h-28 object-cover rounded-lg shadow"
                onError={(e) => {
                  e.currentTarget.style.display = 'none';
                }}
              />
              <div className="flex-1 min-w-0">
                <h2 className="text-xl font-bold text-gray-900 dark:text-white">
                  {novelData.title}
                </h2>
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  {novelData.author && `ผู้แต่ง: ${novelData.author}`}
                </p>
                <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                  {chapterCount} บท • {selectedNovel?.status === 'ongoing' ? 'กำลังเขียน' : 'จบ'}
                </p>
                {currentChapter.id && (
                  <Link
                    href={`/app/terminology?novel=${encodeURIComponent(novelData.novelId || '')}`}
                    className="inline-flex items-center min-h-11 text-sm text-blue-700 dark:text-blue-300 underline"
                  >
                    คลังคำของเรื่องนี้
                  </Link>
                )}
              </div>
              <button
                onClick={() => {
                  setSelectedNovel(null);
                  setNovelData(null);
                }}
                className="w-full sm:w-auto min-h-11 sm:min-h-0 px-3 py-1.5 text-sm border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800"
              >
                เปลี่ยนนิยาย
              </button>
            </div>
          </div>

          {/* Chapter Navigation Bar */}
          <div className="bg-white dark:bg-gray-900 rounded-xl shadow border border-gray-200 dark:border-gray-700 p-3 sticky top-4 z-10">
            <div className="flex items-center justify-between gap-4">
              {/* Previous */}
              <button
                onClick={handlePreviousChapter}
                disabled={place === 1}
                className="flex items-center gap-1 px-3 py-2 text-sm font-medium text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <span className="text-lg">←</span>
                <span>บทก่อน</span>
              </button>

              {/* Chapter Info */}
              <button
                onClick={() => setShowChapterList(true)}
                className="flex items-center gap-2 px-4 py-2 bg-blue-50 dark:bg-blue-900/30 rounded-lg hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors"
              >
                <BookOpen size={18} className="text-blue-600 dark:text-blue-400" />
                <div className="text-left">
                  <div className="text-sm font-semibold text-blue-600 dark:text-blue-300">
                    บท {currentChapter.chapter_number}
                  </div>
                  <div className="text-xs text-blue-700 dark:text-blue-300 truncate max-w-[200px]">
                    {currentChapter.original_title}
                  </div>
                </div>
              </button>

              {/* Progress */}
              <div className="hidden sm:flex items-center gap-2">
                <div className="w-32 h-1.5 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-blue-500 to-purple-500"
                    style={{ width: `${readingProgress}%` }}
                  />
                </div>
                <span className="text-xs text-gray-500 dark:text-gray-400">{readingProgress}%</span>
              </div>

              {/* Next */}
              <button
                onClick={handleNextChapter}
                disabled={place >= chapterCount}
                className="flex items-center gap-1 px-3 py-2 text-sm font-medium text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <span>บทถัดไป</span>
                <span className="text-lg">→</span>
              </button>
            </div>
          </div>

          {/* New: Reading Progress Tracker & Bookmark */}
          <div className="grid sm:grid-cols-2 gap-4">
            <ReadingProgressTracker
              novelId={novelData.novelId || ''}
              chapterNumber={currentChapter.chapter_number}
              place={place}
              totalChapters={chapterCount}
              hasText={hasText}
              scrollProgress={readingProgress}
            />
            <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl p-4">
              <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3 flex items-center gap-2">
                <BookmarkIcon size={16} /> ที่คั่นหนังสือ</h3>
              <AddBookmarkButton
                novelId={novelData.novelId || ''}
                chapterNumber={currentChapter.chapter_number}
                position={readingProgress}
                onAddBookmark={handleAddBookmark}
              />
              {novelBookmarks.length > 0 && (
                <div className="mt-3 space-y-2">
                  {novelBookmarks.slice(0, 3).map((bm: Bookmark) => (
                    <div key={bm.id} className="text-xs text-gray-500 dark:text-gray-400 flex items-center gap-2">
                      <BookmarkIcon size={12} className="flex-shrink-0" />
                      <span>บทที่ {bm.chapter_number}</span>
                      {bm.note && <span className="truncate">- {bm.note}</span>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Reader Controls */}
          <div className="flex items-center justify-between bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 p-3">
            {/* View Mode */}
            <div className="flex items-center bg-gray-100 dark:bg-gray-800 rounded-lg p-1">
              <button
                onClick={() => pickView('original')}
                aria-label="ดูต้นฉบับ"
                className={`px-3 py-1 text-sm rounded-md transition-colors ${viewMode === 'original'
                  ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow'
                  : 'text-gray-600 dark:text-gray-400'
                  }`}
              >
                🇨🇳 ต้นฉบับ
              </button>
              <button
                aria-label="ดูคำแปลไทย"
                onClick={() => {
                  if (!translatedContent && !isTranslating) handleTranslate();
                  setViewMode('translated');
                }}
                className={`px-3 py-1 text-sm rounded-md transition-colors ${viewMode === 'translated'
                  ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow'
                  : 'text-gray-600 dark:text-gray-400'
                  }`}
              >
                🇹🇭 แปลไทย
              </button>
              <button
                aria-label="ดูเทียบเคียง"
                onClick={() => {
                  if (!translatedContent && !isTranslating) handleTranslate();
                  pickView('sideBySide');
                }}
                className={`px-3 py-1 text-sm rounded-md transition-colors ${viewMode === 'sideBySide'
                  ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow'
                  : 'text-gray-600 dark:text-gray-400'
                  }`}
              >
                ⚖️ เทียบ
              </button>
            </div>

            {/* Font Size */}
            <div className="flex items-center gap-2">
              <span className="text-sm text-gray-500 dark:text-gray-400">ขนาด:</span>
              <select
                aria-label="ขนาดตัวอักษร"
                value={fontSize}
                onChange={(e) => setFontSize(e.target.value as FontSize)}
                className="px-2 py-1 text-sm border border-gray-300 dark:border-gray-600 rounded-lg dark:bg-gray-800 dark:text-white"
              >
                <option value="small">เล็ก</option>
                <option value="medium">กลาง</option>
                <option value="large">ใหญ่</option>
                <option value="xlarge">ใหญ่มาก</option>
              </select>
            </div>

            {/* Font Family */}
            <div className="flex items-center gap-2">
              <span className="text-sm text-gray-500 dark:text-gray-400">ฟอนต์:</span>
              <select
                aria-label="ฟอนต์"
                value={fontFamily}
                onChange={(e) => setFontFamily(e.target.value as FontFamily)}
                className="px-2 py-1 text-sm border border-gray-300 dark:border-gray-600 rounded-lg dark:bg-gray-800 dark:text-white"
              >
                <option value="sarabun">Sarabun</option>
                <option value="noto">Noto Sans</option>
                <option value="inter">Inter</option>
                <option value="system">System</option>
              </select>
            </div>

            {/* Line Spacing */}
            <div className="flex items-center gap-2">
              <span className="text-sm text-gray-500 dark:text-gray-400">บรรทัด:</span>
              <select
                aria-label="ระยะบรรทัด"
                value={lineSpacing}
                onChange={(e) => setLineSpacing(e.target.value as LineSpacing)}
                className="px-2 py-1 text-sm border border-gray-300 dark:border-gray-600 rounded-lg dark:bg-gray-800 dark:text-white"
              >
                <option value="tight">ชิด</option>
                <option value="normal">ปกติ</option>
                <option value="relaxed">ห่าง</option>
                <option value="loose">ห่างมาก</option>
              </select>
            </div>

            {/* Text Width */}
            <div className="flex items-center gap-2">
              <span className="text-sm text-gray-500 dark:text-gray-400">กว้าง:</span>
              <input
                type="range"
                aria-label="ความกว้างของข้อความ"
                min="480"
                max="1200"
                step="40"
                value={textWidth}
                onChange={(e) => setTextWidth(Number(e.target.value))}
                className="w-20 accent-blue-600"
              />
              <span className="text-xs text-gray-500 dark:text-gray-400 w-10">{textWidth}px</span>
            </div>
          </div>

          {/* Content */}
          <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-lg border border-gray-200 dark:border-gray-700 overflow-hidden">
            {/* Loading Chapter State */}
            {isLoadingChapter && <ReadingSkeleton />}

            {/* Translating State */}
            {isTranslating && <TranslationWait stage={stage} />}

            {/* Content Display */}
            {!isTranslating && !isLoadingChapter && (
              <div ref={contentRef} className="p-6 md:p-8">
                {viewMode === 'sideBySide' && translatedContent ? (
                  <div className="grid md:grid-cols-2 gap-8">
                    <div className="border-r border-gray-200 dark:border-gray-600 pr-6">
                      <div className="sticky top-0 bg-gray-50 dark:bg-gray-700 py-2 mb-4 font-semibold text-gray-700 dark:text-gray-200 rounded px-3 text-sm">
                        🇨🇳 ต้นฉบับ
                      </div>
                      <ContentRenderer content={originalContent} fontSize={fontSize} fontFamily={fontFamily} lineSpacing={lineSpacing} maxWidth={textWidth} />
                    </div>
                    <div>
                      <div className="sticky top-0 bg-blue-50 dark:bg-blue-900/30 py-2 mb-4 font-semibold text-blue-700 dark:text-blue-300 rounded px-3 text-sm">
                        🇹🇭 คำแปล
                      </div>
                      <ContentRenderer content={translatedContent} fontSize={fontSize} fontFamily={fontFamily} lineSpacing={lineSpacing} maxWidth={textWidth} />
                    </div>
                  </div>
                ) : (
                  <div className="px-6 md:px-8" style={{ maxWidth: `${textWidth}px`, margin: '0 auto' }}>
                    <ContentRenderer
                      content={viewMode === 'original' ? originalContent : translatedContent || originalContent}
                      fontSize={fontSize}
                      fontFamily={fontFamily}
                      lineSpacing={lineSpacing}
                      maxWidth={textWidth}
                    />
                  </div>
                )}
              </div>
            )}

            {/* Translate Button */}
            {!translatedContent && !isTranslating && viewMode !== 'original' && (
              <div className="p-6 space-y-4 border-t border-gray-200 dark:border-gray-700">
                {/* Model Selector */}
                <div className="flex items-center justify-center gap-3">
                  <span className="text-sm text-gray-500 dark:text-gray-400">โมเดล AI:</span>
                  <select
                    value={selectedProvider}
                    onChange={(e) => setSelectedProvider(e.target.value as AIProvider)}
                    className="px-3 py-1.5 text-sm border border-gray-300 dark:border-gray-600 rounded-lg dark:bg-gray-800 dark:text-white"
                  >
                    <option value="openai">OpenAI GPT (แนะนำ)</option>
                    <option value="gemini">Google Gemini</option>
                  </select>
                </div>

                <div className="text-center">
                  <button
                    onClick={handleTranslate}
                    className="px-8 py-3 bg-gradient-to-r from-blue-600 to-purple-600 text-white rounded-xl font-semibold hover:opacity-90 transition-opacity"
                  >
                    <Globe size={16} className="inline mr-1" /> แปลเป็นภาษาไทย
                  </button>
                </div>
              </div>
            )}

            {/* Refining indicator */}
            {isRefining && (
              <div className="p-4 bg-purple-50 dark:bg-purple-900/20 border-t border-gray-200 dark:border-gray-700">
                <TranslationWait stage={stage} compact />
              </div>
            )}

            {/* Translation Complete - Show Refine Option */}
            {translatedContent && !isTranslating && viewMode !== 'original' && (
              <div className="p-4 bg-gray-50 dark:bg-gray-800 border-t border-gray-200 dark:border-gray-700">
                <div className="flex items-center justify-between flex-wrap gap-3">
                  {/* Quality Score */}
                  {translationStats?.quality && (
                    <div className="flex items-center gap-2">
                      <span className={`px-2 py-1 rounded text-sm font-bold ${translationStats.quality.grade === 'A' ? 'bg-green-100 text-green-700' :
                        translationStats.quality.grade === 'B' ? 'bg-blue-100 text-blue-700' :
                          translationStats.quality.grade === 'C' ? 'bg-yellow-100 text-yellow-700' :
                            'bg-red-100 text-red-700'
                        }`}>
                        เกรด {translationStats.quality.grade}
                      </span>
                      <span className="text-xs text-gray-500">
                        {translationStats.quality.score}/100
                      </span>
                    </div>
                  )}

                  {/* Model Used */}
                  {translationStats && (
                    <div className="text-xs text-gray-500 dark:text-gray-400">
                      ใช้: {translationStats.model === 'google-translate' ? 'Google Translate (ไม่ใช่ AI)' : translationStats.model}
                      {translationStats.tokens > 0 && <span className="whitespace-nowrap"> ({translationStats.tokens} tokens)</span>}
                    </div>
                  )}

                  {/* Refine Button */}
                  <button
                    onClick={() => setShowRefineModal(true)}
                    disabled={isRefining}
                    className="disabled:opacity-60 px-4 py-2 bg-purple-600 text-white text-sm rounded-lg hover:bg-purple-700 transition-colors flex items-center gap-2"
                  >
                    ✨ {isRefining ? 'กำลังปรับปรุง...' : 'ปรับปรุงการแปล'}
                  </button>
                </div>

                {/* What the checks found, and what the AI model did not translate */}
                {translationStats && translationStats.warnings.length > 0 && (
                  <div
                    role="status"
                    className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-900/30 dark:text-amber-100"
                  >
                    <ul className="space-y-1">
                      {translationStats.warnings.map(warning => (
                        <li key={warning}>{warning}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* No key, so no AI: say why the text reads oddly and what helps. A new tab: this text may not be saved. */}
                {translationStats?.model === 'google-translate' && translationStats.warnings.length === 0 && (
                  <p className="mt-3 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900 dark:border-blue-800 dark:bg-blue-900/30 dark:text-blue-100">
                    บทนี้แปลด้วย Google Translate สำนวนและสรรพนามจึงอาจแปลก ถ้าต้องการให้ AI แปล{' '}
                    <Link href="/app/settings" target="_blank" className="font-medium underline">ใส่คีย์ AI ในหน้าตั้งค่า</Link>{' '}
                    แล้วกลับมากด “ปรับปรุงการแปล”
                  </p>
                )}

                {/* New: Star Rating & Translation Feedback */}
                <div className="mt-4 pt-4 border-t border-gray-200 dark:border-gray-700 space-y-4">
                  <StarRating
                    rating={qualityScore?.avg_rating ? Math.round(qualityScore.avg_rating) : 0}
                    onRate={(rating) => submitFeedback({ rating, comment: undefined })}
                    size="sm"
                    label="ให้คะแนนบทนี้"
                  />
                  {qualityScore && qualityScore.feedback_count > 0 && (
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      คะแนนเฉลี่ย: {qualityScore.avg_rating.toFixed(1)}/5 ({qualityScore.feedback_count} คะแนน)
                    </p>
                  )}

                  <details className="group">
                    <summary className="cursor-pointer text-sm text-blue-600 dark:text-blue-400 hover:underline font-medium">
                      <MessageSquare size={14} className="inline mr-1" /> แสดงความคิดเห็นเกี่ยวกับบทนี้
                    </summary>
                    <div className="mt-3">
                      <TranslationFeedbackForm
                        novelId={novelData.novelId || ''}
                        chapterNumber={currentChapter.chapter_number}
                        onSubmit={handleFeedbackSubmit}
                      />
                    </div>
                  </details>
                </div>
              </div>
            )}

            {/* Bottom Navigation */}
            <div className="p-4 bg-gray-50 dark:bg-gray-800 border-t border-gray-200 dark:border-gray-700">
              <div className="flex items-center justify-between">
                <button
                  onClick={handlePreviousChapter}
                  disabled={place === 1}
                  className="flex items-center gap-2 px-4 py-2 text-sm text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white disabled:opacity-50"
                >
                  ← บทก่อนหน้า
                </button>
                <span className="text-sm text-gray-500 dark:text-gray-400">
                  {place} / {chapterCount}
                </span>
                <button
                  onClick={handleNextChapter}
                  disabled={place >= chapterCount}
                  className="flex items-center gap-2 px-4 py-2 text-sm text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white disabled:opacity-50"
                >
                  บทถัดไป →
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Chapter List Modal */}
      {showChapterList && novelData && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white dark:bg-gray-800 rounded-2xl w-full max-w-2xl mx-4 max-h-[80vh] overflow-hidden">
            <div className="p-4 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
                <BookOpen size={20} className="inline mr-2" /> {novelData.chapters.length < chapterCount
                  ? `บท ${novelData.chapters[0].chapter_number} - ${novelData.chapters[novelData.chapters.length - 1].chapter_number} (ทั้งหมด ${chapterCount} บท)`
                  : `บททั้งหมด (${chapterCount} บท)`}
              </h3>
              <button
                onClick={() => setShowChapterList(false)}
                className="p-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg"
              >
                ✕
              </button>
            </div>

            {/* Quick Jump */}
            <div className="p-3 bg-gray-50 dark:bg-gray-700 border-b border-gray-200 dark:border-gray-600">
              <div className="flex items-center gap-2">
                <span className="text-sm text-gray-500 dark:text-gray-400">กระโดดไปบท:</span>
                <input
                  type="number"
                  min={1}
                  placeholder={String(currentChapter?.chapter_number || 1)}
                  className="w-20 px-2 py-1 text-sm border border-gray-300 dark:border-gray-600 rounded-lg dark:bg-gray-800 dark:text-white"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      jumpToChapter(parseInt(e.currentTarget.value));
                    }
                  }}
                />
              </div>
            </div>

            <div className="overflow-y-auto max-h-[60vh]">
              {novelData.chapters.map((chapter, index) => (
                <button
                  key={index}
                  onClick={() => handleChapterChange(index)}
                  className={`w-full p-3 text-left hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors border-b border-gray-100 dark:border-gray-700 last:border-b-0 ${index === novelData.currentChapterIndex ? 'bg-blue-50 dark:bg-blue-900/20' : ''}`}
                >
                  <div className="flex items-center gap-3">
                    <span className="text-sm font-medium text-gray-500 dark:text-gray-400 w-16">
                      บท {chapter.chapter_number}
                    </span>
                    <span className={`text-sm flex-1 truncate ${index === novelData.currentChapterIndex ? 'text-blue-600 dark:text-blue-400 font-medium' : 'text-gray-700 dark:text-gray-300'}`}>
                      {chapter.original_title}
                    </span>
                    {chapter.translated && (
                      <span className="text-xs text-green-500">✓ แปลแล้ว</span>
                    )}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Refine Translation Modal */}
      {showRefineModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white dark:bg-gray-800 rounded-2xl w-full max-w-lg mx-4 overflow-hidden">
            <div className="p-4 border-b border-gray-200 dark:border-gray-700">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
                ✨ ปรับปรุงการแปล
              </h3>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                เลือกวิธีที่ต้องการปรับปรุงการแปล
              </p>
            </div>

            <div className="p-4 space-y-4">
              {/* Model Selection */}
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  เปลี่ยนโมเดล AI
                </label>
                <select
                  value={selectedProvider}
                  onChange={(e) => setSelectedProvider(e.target.value as AIProvider)}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white"
                >
                  <option value="openai">OpenAI GPT (แนะนำ)</option>
                  <option value="gemini">Google Gemini</option>
                </select>
              </div>

              {/* Current Quality */}
              {translationStats?.quality && (
                <div className="p-3 bg-gray-50 dark:bg-gray-700 rounded-lg">
                  <div className="text-sm text-gray-600 dark:text-gray-300">
                    คุณภาพปัจจุบัน:
                    <span className={`ml-2 font-bold ${translationStats.quality.grade === 'A' ? 'text-green-600' :
                      translationStats.quality.grade === 'B' ? 'text-blue-600' :
                        translationStats.quality.grade === 'C' ? 'text-yellow-600' :
                          'text-red-600'
                      }`}>
                      {translationStats.quality.grade} ({translationStats.quality.score}/100)
                    </span>
                  </div>
                </div>
              )}

              {/* Quick Options */}
              <div className="grid grid-cols-2 gap-3">
                <button
                  onClick={() => handleRefine({ provider: selectedProvider })}
                  className="p-3 bg-blue-50 dark:bg-blue-900/30 rounded-lg border border-blue-200 dark:border-blue-700 hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors text-left"
                >
                  <div className="font-medium text-blue-700 dark:text-blue-300">🔄 แปลใหม่</div>
                  <div className="text-xs text-blue-600 dark:text-blue-400 mt-1">
                    ใช้โมเดลที่เลือกแปลใหม่ทั้งหมด
                  </div>
                </button>

                <button
                  onClick={() => handleRefine({ provider: 'openai' })}
                  className="p-3 bg-purple-50 dark:bg-purple-900/30 rounded-lg border border-purple-200 dark:border-purple-700 hover:bg-purple-100 dark:hover:bg-purple-900/50 transition-colors text-left"
                >
                  <div className="font-medium text-purple-700 dark:text-purple-300">✨ แปลด้วย GPT</div>
                  <div className="text-xs text-purple-600 dark:text-purple-400 mt-1">
                    ใช้ OpenAI GPT แปลใหม่ทั้งหมด
                  </div>
                </button>
              </div>
            </div>

            <div className="p-4 border-t border-gray-200 dark:border-gray-700 flex gap-3">
              <button
                onClick={() => setShowRefineModal(false)}
                className="flex-1 px-4 py-2 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700"
              >
                ยกเลิก
              </button>
              <button
                onClick={() => handleRefine({ provider: selectedProvider })}
                className="flex-1 px-4 py-2 bg-purple-600 text-white rounded-lg hover:bg-purple-700"
              >
                ✨ เริ่มปรับปรุง
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
