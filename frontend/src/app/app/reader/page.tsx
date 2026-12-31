'use client';

import TranslationWait, { type TranslationStage } from '@/components/TranslationWait';
import { currentUserId } from '@/lib/session';
import { useState, useEffect, useLayoutEffect, useRef } from 'react';
import Link from 'next/link';
import { ALargeSmall, BookOpen, Bookmark as BookmarkIcon, ChevronLeft, ChevronRight, Globe, Maximize2, MessageSquare, Minimize2, Trash2, WifiOff, X } from 'lucide-react';
import { useSearchParams, useRouter } from 'next/navigation';
import api, { AI_PROXY_PATH, authHeader, aiApi, myTranslationApi, novelApi, chapterApi, storyApi, ChapterStory, GlossaryTerm, Chapter as DbChapter, Novel, libraryApi } from '@/lib/api';
import { findNovel, fromStored, getNovelById, FeaturedNovel } from '@/lib/novels';
import { useNovelCatalog } from '@/hooks/useNovelCatalog';
import Skeleton from '@/components/Skeleton';
import { useTranslationFeedback } from '@/hooks/useTranslationFeedback';
import { chapterGlossary } from '@/lib/glossary';
import { storyBefore, storyForTranslating } from '@/lib/story';
import { getErrorDisplay } from '@/lib/translationErrors';
import { usableKeys } from '@/lib/aiKeys';
import { fallbackWarning, providerWithKey, toReport, toTranslationStats, type AgenticReport, type AIProvider } from '@/lib/translationResult';
import { keepPlace, lastPlace, placeInBrowser } from '@/lib/readingPlace';
import { chapterProgress, distanceToPlace, fromPosition, keepSpot, keptSpot, placeInText, positionLabel, toPosition, type Spot } from '@/lib/readingSpot';
import { keepReaderSettings, openingView, preferredProvider, readerSettings, translatesOnOpen, type FontFamily, type FontSize, type LineSpacing, type ViewMode } from '@/lib/readerSettings';
import { offlineStorage, runAround } from '@/lib/offline-storage';
import { useBookmarks } from '@/hooks/useReadingProgress';
import ReadingProgressTracker from '@/components/ReadingProgressTracker';
import AddBookmarkButton from '@/components/AddBookmarkButton';
import TranslationFeedbackForm from '@/components/TranslationFeedbackForm';
import StarRating from '@/components/StarRating';
import { Bookmark } from '@/lib/types/features';
import { useIsAdmin } from '@/hooks/useIsAdmin';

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
const NOT_KEPT = 'ไม่มีอินเทอร์เน็ต และบทนี้ไม่ได้เก็บไว้ในเครื่อง เปิดบทที่เก็บไว้ได้จากหน้าออฟไลน์';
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
  const [settingsRead, setSettingsRead] = useState(false);
  const [readingProgress, setReadingProgress] = useState(0); // Of the open chapter, 0-100
  const [markPercent, setMarkPercent] = useState(0); // Where a bookmark made now would be
  const spot = useRef<Spot | undefined>(undefined); // Where the reader is, or is to be put once the text is there
  const arriving = useRef(false); // Another place was asked for: the window has to go there
  const [arrivals, setArrivals] = useState(0);
  const [textEl, setTextEl] = useState<HTMLDivElement | null>(null);
  const navEl = useRef<HTMLDivElement>(null);
  const [showBookmarks, setShowBookmarks] = useState(false);
  const [showTextTools, setShowTextTools] = useState(false); // Phones: they are always there on a wide screen
  const [onlyText, setOnlyText] = useState(false);
  const [fromDevice, setFromDevice] = useState(false); // Reading the chapters kept in this browser
  const autoTranslated = useRef(new Set<string>()); // Each chapter once: a failure is not tried for ever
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
    const asNumber = parseInt(chapterParam ?? '', 10);
    const fromBrowser = () => openKept(novelIdParam, Number.isNaN(asNumber) ? undefined : asNumber);
    if (!navigator.onLine) {
      fromBrowser().then(opened => {
        if (opened || stale) return;
        setIsLoading(false);
        setError(NOT_KEPT);
      });
      return () => {
        stale = true;
      };
    }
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
      .catch(async err => {
        if (stale) return;
        // No answer at all: the network is gone, whatever the browser says
        if (!err?.response && (await fromBrowser())) return;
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
    const settings = readerSettings();
    setFontSize(settings.fontSize);
    setFontFamily(settings.fontFamily);
    setLineSpacing(settings.lineSpacing);
    setTextWidth(settings.textWidth);
    setSettingsRead(true);
    // Start with the provider of the settings page, or the one that has a key; after that the reader's choice counts.
    usableKeys().then(keys => setSelectedProvider(chosen => providerWithKey(preferredProvider() ?? chosen, keys))).catch(() => {});
  }, []);

  // Save settings
  useEffect(() => {
    if (settingsRead) keepReaderSettings({ fontSize, fontFamily, lineSpacing, textWidth });
  }, [settingsRead, fontSize, fontFamily, lineSpacing, textWidth]);

  /** Opens the chapters kept in this browser. False when the one asked for is not among them. */
  const openKept = async (novelId: string, number?: number): Promise<boolean> => {
    moves.current++;
    const load = ++loads.current;
    const kept = await offlineStorage.getNovelChapters(novelId).catch(() => []);
    if (load !== loads.current) return true; // Something else was opened meanwhile
    const isKept = (chapter?: number) => kept.some(ch => ch.chapterNumber === chapter);
    if (kept.length === 0 || (number !== undefined && !isKept(number))) return false;
    const last = [placeInBrowser(novelId), keptSpot(novelId)?.chapter].find(isKept);
    const { run, index } = runAround(kept, number ?? last);
    const first = run[0];
    setSelectedNovel(getNovelById(novelId) ?? fromStored({ id: novelId, title: first.novelTitle, author: first.novelAuthor } as Novel));
    setChapterCount(first.chapterCount);
    setListStart(first.place - 1);
    spot.current = keptSpot(novelId);
    setViewMode(openingView(!!run[index].translatedContent));
    setNovelData({
      title: first.novelTitle,
      original_title: '',
      author: first.novelAuthor,
      description: '',
      cover_image_url: '',
      chapters: run.map(ch => ({
        chapter_number: ch.chapterNumber,
        title: ch.title,
        original_title: ch.originalTitle,
        url: `kept:${ch.chapterNumber}`,
        content: ch.content,
        translated: ch.translatedContent || undefined,
        isTranslated: !!ch.translatedContent,
      })),
      currentChapterIndex: index,
      novelId,
    });
    setFromDevice(true);
    setError('');
    setIsLoading(false);
    return true;
  };

  const loadNovel = async (novel: FeaturedNovel, startChapter?: number, at?: number) => {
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
    setFromDevice(false);
    spot.current = at !== undefined && startChapter !== undefined ? { chapter: startChapter, at, block: 0 } : keptSpot(novel.id);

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
          setViewMode(openingView(!!allChapters[initialChapterIndex].content));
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
      if (replaced()) return;
      if (!err?.response && (await openKept(novel.id, startChapter))) return;
      setError('ดึงนิยายจากเว็บต้นทางไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
      setIsLoading(false);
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

  // A reader's own translation is not in the chapter list, so it is asked for when the chapter opens. For an admin it is
  // everyone's, when the list had none: the queue may have made it meanwhile.
  const openChapter = novelData?.chapters[novelData.currentChapterIndex];
  const openId = useRef<string | undefined>(undefined);
  useEffect(() => {
    openId.current = openChapter?.id;
  }, [openChapter?.id]);
  useEffect(() => {
    const id = openChapter?.id;
    const asked = ownChecked.current;
    if (!id || roleLoading || (isAdmin && openChapter.translated) || !AI_PROXY_PATH || asked.has(id)) return;
    asked.add(id);
    const saved = isAdmin
      ? chapterApi.getChapter(id).then(ch => (ch.is_translated && ch.content ? ch : null))
      : myTranslationApi.get(id, reader.current);
    saved.then(own => {
      if (isAdmin && !own) asked.delete(id); // It may be there the next time the chapter opens
      if (asked === ownChecked.current) ownRead.current.add(id);
      // Translated on this page or loaded again meanwhile: that is the newer one
      if (!own || asked !== ownChecked.current || madeHere.current.has(id)) return;
      if (openChapter.translated && byGoogle(own.translation_report) && !byGoogle(openChapter.report)) return;
      showTranslation(openChapter, own.content, own.translation_report);
      if (openId.current === id && pickedView.current !== id) setViewMode(openingView(true));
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

  const handleChapterChange = async (index: number, data: NovelData | null = novelData, at = 0) => {
    if (!data || index < 0 || index >= data.chapters.length) return;

    const move = ++moves.current;
    const targetChapter = data.chapters[index];

    // The view chosen in the settings when there is a translation, otherwise the original
    setViewMode(openingView(!!(targetChapter.translated || targetChapter.isTranslated)));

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
    spot.current = { chapter: targetChapter.chapter_number, at, block: 0 };
    arriving.current = true;
    setArrivals(count => count + 1);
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

  const jumpToChapter = (number: number, at = 0) => {
    if (!novelData || !(number >= 1)) return;
    const index = novelData.chapters.findIndex(ch => ch.chapter_number === number);
    if (index >= 0) {
      handleChapterChange(index, novelData, at);
    } else if (selectedNovel && novelData.chapters.length < chapterCount) {
      setShowChapterList(false);
      loadNovel(selectedNovel, number, at);
    }
  };

  // Keyboard navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't trigger if user is typing in an input
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;

      switch (e.key) {
        case 'Escape':
          if (onlyText) showOnlyText(false);
          setShowBookmarks(false);
          break;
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
  const { addBookmark, removeBookmark, getBookmarksForNovel } = useBookmarks(userId);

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

  // The height of the window where the reader's eye is: under the bar with the chapter buttons, while it shows
  const readingLine = () => {
    const bar = navEl.current;
    return bar && bar.offsetHeight > 0 ? (parseFloat(getComputedStyle(bar).top) || 0) + bar.offsetHeight + 8 : 16;
  };

  // Keeps the spot while the reader scrolls, and the reader at the spot when the text changes its size: the text
  // arrives or is replaced by the translation, a font loads, the phone turns, another font size is chosen.
  useLayoutEffect(() => {
    const novelId = novelData?.novelId;
    if (!textEl || !novelId || openNumber === undefined) return;
    let frame = 0;
    let saving: ReturnType<typeof setTimeout> | undefined;
    const save = () => {
      clearTimeout(saving);
      saving = undefined;
      // Not under the name of someone who signed in in another tab meanwhile
      if (spot.current?.chapter === openNumber && currentUserId() === reader.current) keepSpot(novelId, spot.current);
    };
    const measure = () => {
      frame = 0;
      const line = readingLine();
      setReadingProgress(chapterProgress(textEl, line));
      const found = placeInText(textEl, line);
      if (!found) return;
      spot.current = { chapter: openNumber, ...found };
      setMarkPercent(Math.round(found.at * 100));
      saving ??= setTimeout(save, 400);
    };
    const onScroll = () => {
      frame ||= requestAnimationFrame(measure);
    };
    const settle = () => {
      const line = readingLine();
      const kept = spot.current?.chapter === openNumber ? spot.current : undefined;
      const distance = kept && kept.at > 0 ? distanceToPlace(textEl, kept, line) : undefined;
      if (distance !== undefined && Math.abs(distance) > 1) window.scrollBy(0, distance);
      setReadingProgress(chapterProgress(textEl, line));
      setMarkPercent(Math.round((kept?.at ?? 0) * 100));
    };
    const sizes = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(settle);
    sizes?.observe(textEl); // Also tells the first size
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('pagehide', save);
    return () => {
      if (saving) save();
      cancelAnimationFrame(frame);
      sizes?.disconnect();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('pagehide', save);
    };
  }, [textEl, novelData?.novelId, openNumber]);

  // Another chapter or a bookmark: to its place, or to the start of the text
  useLayoutEffect(() => {
    if (!arriving.current || !textEl) return;
    arriving.current = false;
    const line = readingLine();
    const kept = spot.current;
    const distance = kept && kept.at > 0 ? distanceToPlace(textEl, kept, line) : undefined;
    window.scrollBy(0, distance ?? textEl.getBoundingClientRect().top - line);
    if (novelData?.novelId && kept && currentUserId() === reader.current) keepSpot(novelData.novelId, kept);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arrivals, textEl]);

  // Only the text: the menus around the page go as well (globals.css)
  const showOnlyText = (only: boolean) => {
    setShowBookmarks(false);
    setOnlyText(only);
    arriving.current = true; // What is above the text changes its height
    setArrivals(count => count + 1);
  };
  const pureReading = onlyText && !!currentChapter;
  useLayoutEffect(() => {
    if (!pureReading) return;
    document.documentElement.dataset.reading = 'text';
    return () => {
      delete document.documentElement.dataset.reading;
    };
  }, [pureReading]);

  // Asked for on the settings page: a chapter without a translation is translated when it opens.
  useEffect(() => {
    const id = currentChapter?.id;
    if (!id || !originalContent || translatedContent || currentChapter.isTranslated) return;
    if (roleLoading || isLoading || isLoadingChapter || isTranslating || fromDevice || !translatesOnOpen()) return;
    if (autoTranslated.current.has(id)) return;
    autoTranslated.current.add(id);
    handleTranslate(); // Looks for a saved one first
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentChapter?.id, originalContent, translatedContent, roleLoading, isLoading, isLoadingChapter, isTranslating, fromDevice]);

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

  const novelBookmarks = novelData?.novelId
    ? getBookmarksForNovel(novelData.novelId).sort((a, b) => a.chapter_number - b.chapter_number || a.position - b.position)
    : [];

  const handleAddBookmark = async (
    _novelId: string,
    chapterNumber: number,
    _position: number, // Only to the percent, for showing it
    note?: string
  ) => {
    const here = spot.current?.chapter === chapterNumber ? spot.current.at : 0;
    return addBookmark(_novelId, chapterNumber, toPosition(here), note);
  };

  const handleGoToBookmark = (bookmark: Bookmark) => {
    setShowBookmarks(false);
    jumpToChapter(bookmark.chapter_number, fromPosition(bookmark.position));
  };

  const handleRemoveBookmark = async (bookmark: Bookmark) => {
    if (!confirm('ลบที่คั่นนี้?')) return;
    if (!(await removeBookmark(bookmark.id))) setError('ลบที่คั่นไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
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
          {error === NOT_KEPT && <Link href="/app/offline" className="mt-2 inline-flex min-h-11 items-center underline text-red-700 dark:text-red-300">ไปหน้าออฟไลน์</Link>}
          {error !== NOT_IN_CATALOG && error !== NOT_KEPT && <button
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
          {fromDevice && !pureReading && (
            <p role="status" className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-900/30 dark:text-amber-100">
              <WifiOff size={16} className="flex-shrink-0" /> กำลังอ่านบทที่เก็บไว้ในเครื่อง
            </p>
          )}

          {/* Novel Header: one line on a phone or tablet, so that the story starts on the first screen */}
          <div className={`${pureReading ? 'hidden' : ''} lg:bg-white lg:dark:bg-gray-900 lg:rounded-2xl lg:shadow-lg lg:border border-gray-200 dark:border-gray-700 lg:p-4`}>
            <div className="flex items-center lg:items-start gap-3 lg:gap-4">
              <img
                src={novelData.cover_image_url || selectedNovel?.coverUrl || undefined}
                alt={novelData.title}
                className="hidden lg:block w-20 h-28 object-cover rounded-lg shadow"
                onError={(e) => {
                  e.currentTarget.style.display = 'none';
                }}
              />
              <div className="flex-1 min-w-0">
                <h2 className="truncate lg:whitespace-normal text-base lg:text-xl font-bold text-gray-900 dark:text-white">
                  {novelData.title}
                </h2>
                <p className="hidden lg:block text-sm text-gray-500 dark:text-gray-400">
                  {novelData.author && `ผู้แต่ง: ${novelData.author}`}
                </p>
                <p className="hidden lg:block text-sm text-gray-500 dark:text-gray-400 mt-1">
                  {chapterCount} บท • {selectedNovel?.status === 'ongoing' ? 'กำลังเขียน' : 'จบ'}
                </p>
                {currentChapter.id && (
                  <Link
                    href={`/app/terminology?novel=${encodeURIComponent(novelData.novelId || '')}`}
                    className="hidden lg:inline-flex items-center min-h-11 text-sm text-blue-700 dark:text-blue-300 underline"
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
                className="flex-shrink-0 min-h-11 lg:min-h-0 px-3 py-1.5 text-sm text-gray-700 dark:text-gray-300 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800"
              >
                เปลี่ยนนิยาย
              </button>
            </div>
          </div>

          {/* Chapter Navigation Bar: stays under the top bar of a phone (h-16) while the text scrolls */}
          <div
            ref={navEl}
            className={`${pureReading ? 'hidden' : ''} sticky top-16 lg:top-0 z-10 bg-white dark:bg-gray-900 rounded-xl shadow border border-gray-200 dark:border-gray-700`}
          >
            <div className="flex items-center justify-between gap-1 p-1.5 sm:gap-4 sm:p-2">
              {/* Previous */}
              <button
                onClick={handlePreviousChapter}
                disabled={place === 1}
                aria-label="บทก่อน"
                className="flex min-h-11 min-w-11 items-center justify-center gap-1 sm:px-3 text-sm font-medium text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <ChevronLeft size={20} />
                <span className="hidden sm:inline">บทก่อน</span>
              </button>

              {/* Chapter Info */}
              <button
                onClick={() => setShowChapterList(true)}
                className="flex min-h-11 min-w-0 flex-1 items-center justify-center gap-2 px-3 py-1 bg-blue-50 dark:bg-blue-900/30 rounded-lg hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors"
              >
                <BookOpen size={18} className="hidden sm:block flex-shrink-0 text-blue-600 dark:text-blue-400" />
                <span className="min-w-0 text-left">
                  <span className="block text-sm font-semibold text-blue-700 dark:text-blue-300">
                    บท {currentChapter.chapter_number} · {readingProgress}%
                  </span>
                  <span className="block max-w-[300px] truncate text-xs text-blue-700 dark:text-blue-300">
                    {currentChapter.original_title}
                  </span>
                </span>
              </button>

              <button
                onClick={() => setShowBookmarks(shown => !shown)}
                aria-expanded={showBookmarks}
                aria-label="ที่คั่นหนังสือ"
                className="relative flex min-h-11 min-w-11 items-center justify-center text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white"
              >
                <BookmarkIcon size={20} />
                {novelBookmarks.length > 0 && (
                  <span className="absolute right-0 top-0 min-w-5 rounded-full bg-blue-600 px-1 text-center text-xs text-white">{novelBookmarks.length}</span>
                )}
              </button>

              {/* Next */}
              <button
                onClick={handleNextChapter}
                disabled={place >= chapterCount}
                aria-label="บทถัดไป"
                className="flex min-h-11 min-w-11 items-center justify-center gap-1 sm:px-3 text-sm font-medium text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <span className="hidden sm:inline">บทถัดไป</span>
                <ChevronRight size={20} />
              </button>
            </div>
            <div className="mx-2 h-1 overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700">
              <div className="h-full bg-gradient-to-r from-blue-600 to-purple-600" style={{ width: `${readingProgress}%` }} />
            </div>

            {/* Bookmarks: over the text, so that opening them moves nothing */}
            {showBookmarks && (
              <div className="absolute inset-x-0 top-full mt-1 max-h-[60vh] overflow-y-auto rounded-xl border border-gray-200 bg-white p-3 shadow-lg dark:border-gray-700 dark:bg-gray-900">
                <div className="flex items-start justify-between gap-2">
                  <AddBookmarkButton
                    key={currentChapter.chapter_number}
                    novelId={novelData.novelId || ''}
                    chapterNumber={currentChapter.chapter_number}
                    position={markPercent * 100}
                    onAddBookmark={handleAddBookmark}
                  />
                  <button
                    onClick={() => setShowBookmarks(false)}
                    aria-label="ปิดที่คั่นหนังสือ"
                    className="flex min-h-11 min-w-11 items-center justify-center text-gray-600 dark:text-gray-300"
                  >
                    <X size={18} />
                  </button>
                </div>
                {novelBookmarks.length === 0 ? (
                  <p className="px-3 py-2 text-sm text-gray-600 dark:text-gray-400">ยังไม่มีที่คั่นในเรื่องนี้</p>
                ) : (
                  <ul aria-label="ที่คั่นของเรื่องนี้">
                    {novelBookmarks.map(bookmark => (
                      <li key={bookmark.id} className="flex items-center border-t border-gray-100 dark:border-gray-800">
                        <button
                          onClick={() => handleGoToBookmark(bookmark)}
                          className="min-h-11 min-w-0 flex-1 px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-50 dark:text-gray-300 dark:hover:bg-gray-800"
                        >
                          <span className="font-medium">บทที่ {bookmark.chapter_number}</span> · {positionLabel(bookmark.position)}
                          {bookmark.note && <span className="block truncate text-xs text-gray-600 dark:text-gray-400">{bookmark.note}</span>}
                        </button>
                        <button
                          onClick={() => handleRemoveBookmark(bookmark)}
                          aria-label={`ลบที่คั่นบทที่ ${bookmark.chapter_number}`}
                          className="flex min-h-11 min-w-11 items-center justify-center text-gray-600 hover:text-red-600 dark:text-gray-400"
                        >
                          <Trash2 size={16} />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          {/* Reader Controls */}
          <div className={`${pureReading ? 'hidden' : 'flex'} flex-wrap items-center justify-between gap-2 sm:gap-x-4 bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 p-1.5 sm:p-3`}>
            {/* View Mode */}
            <div className="flex items-center bg-gray-100 dark:bg-gray-800 rounded-lg p-1">
              <button
                onClick={() => pickView('original')}
                aria-label="ดูต้นฉบับ"
                className={`min-h-9 px-2 sm:px-3 py-1 text-sm rounded-md transition-colors ${viewMode === 'original'
                  ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow'
                  : 'text-gray-600 dark:text-gray-400'
                  }`}
              >
                <span className="hidden sm:inline">🇨🇳 </span>ต้นฉบับ
              </button>
              <button
                aria-label="ดูคำแปลไทย"
                onClick={() => {
                  if (!translatedContent && !isTranslating) handleTranslate();
                  setViewMode('translated');
                }}
                className={`min-h-9 px-2 sm:px-3 py-1 text-sm rounded-md transition-colors ${viewMode === 'translated'
                  ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow'
                  : 'text-gray-600 dark:text-gray-400'
                  }`}
              >
                <span className="hidden sm:inline">🇹🇭 </span>แปลไทย
              </button>
              <button
                aria-label="ดูเทียบเคียง"
                onClick={() => {
                  if (!translatedContent && !isTranslating) handleTranslate();
                  pickView('sideBySide');
                }}
                className={`min-h-9 px-2 sm:px-3 py-1 text-sm rounded-md transition-colors ${viewMode === 'sideBySide'
                  ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow'
                  : 'text-gray-600 dark:text-gray-400'
                  }`}
              >
                <span className="hidden sm:inline">⚖️ </span>เทียบ
              </button>
            </div>

            <div className="flex items-center lg:order-last">
              <button
                onClick={() => setShowTextTools(shown => !shown)}
                aria-expanded={showTextTools}
                aria-label="ปรับตัวอักษร"
                className="flex min-h-11 min-w-11 items-center justify-center text-gray-600 dark:text-gray-300 lg:hidden"
              >
                <ALargeSmall size={22} />
              </button>
              <button
                onClick={() => showOnlyText(true)}
                aria-label="อ่านเต็มจอ"
                title="อ่านเต็มจอ"
                className="flex min-h-11 min-w-11 items-center justify-center text-gray-600 dark:text-gray-300"
              >
                <Maximize2 size={18} />
              </button>
            </div>

            <div className={`${showTextTools ? 'flex' : 'hidden'} w-full flex-wrap items-center gap-x-4 gap-y-2 px-1 pb-1 lg:flex lg:w-auto lg:p-0`}>

            {/* Font Size */}
            <div className="flex items-center gap-2">
              <span className="text-sm text-gray-500 dark:text-gray-400">ขนาด:</span>
              <select
                aria-label="ขนาดตัวอักษร"
                value={fontSize}
                onChange={(e) => setFontSize(e.target.value as FontSize)}
                className="min-h-9 px-2 py-1 text-sm border border-gray-300 dark:border-gray-600 rounded-lg dark:bg-gray-800 dark:text-white"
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
                className="min-h-9 px-2 py-1 text-sm border border-gray-300 dark:border-gray-600 rounded-lg dark:bg-gray-800 dark:text-white"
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
                className="min-h-9 px-2 py-1 text-sm border border-gray-300 dark:border-gray-600 rounded-lg dark:bg-gray-800 dark:text-white"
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
          </div>

          {/* Content */}
          <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-lg border border-gray-200 dark:border-gray-700 overflow-hidden">
            {/* Loading Chapter State */}
            {isLoadingChapter && <ReadingSkeleton />}

            {/* Translating State */}
            {isTranslating && <TranslationWait stage={stage} />}

            {/* Content Display */}
            {!isTranslating && !isLoadingChapter && (
              <div ref={setTextEl} className="px-4 py-5 md:p-8">
                {viewMode === 'sideBySide' && translatedContent ? (
                  <div className="grid md:grid-cols-2 gap-8">
                    <div className="md:border-r border-gray-200 dark:border-gray-600 md:pr-6">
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
                  <div className="md:px-8" style={{ maxWidth: `${textWidth}px`, margin: '0 auto' }}>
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
            {!pureReading && translatedContent && !isTranslating && viewMode !== 'original' && (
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

          <div className={pureReading ? 'hidden' : ''}>
            <ReadingProgressTracker
              novelId={novelData.novelId || ''}
              chapterNumber={currentChapter.chapter_number}
              place={place}
              totalChapters={chapterCount}
              hasText={hasText}
              scrollProgress={readingProgress}
            />
          </div>

          {currentChapter.id && !pureReading && (
            <Link
              href={`/app/terminology?novel=${encodeURIComponent(novelData.novelId || '')}`}
              className="inline-flex lg:hidden items-center min-h-11 text-sm text-blue-700 dark:text-blue-300 underline"
            >
              คลังคำของเรื่องนี้
            </Link>
          )}

          {pureReading && (
            <button
              onClick={() => showOnlyText(false)}
              className="fixed bottom-3 right-3 z-20 flex min-h-11 items-center gap-2 rounded-full border border-gray-300 bg-white/95 px-4 text-sm text-gray-800 shadow-lg dark:border-gray-600 dark:bg-gray-900/95 dark:text-gray-100"
            >
              {readingProgress}% <Minimize2 size={16} /> ออกจากเต็มจอ
            </button>
          )}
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
