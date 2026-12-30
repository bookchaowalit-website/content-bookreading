'use client';

import { usableKeys } from '@/lib/aiKeys';
import { providerWithKey } from '@/lib/translationResult';
import { currentUserId } from '@/lib/session';
import { useState, useCallback, useRef, useEffect } from 'react';
import { mangaApi, MangaTextRegion } from '@/lib/api';
import ReadingProgressTracker from '@/components/ReadingProgressTracker';
import AddBookmarkButton from '@/components/AddBookmarkButton';
import { useCurrentReadingSession, useBookmarks } from '@/hooks/useReadingProgress';
import { useToast } from '@/providers/ToastProvider';
import {
  Palette, Upload, Search, CheckCircle2, XCircle, AlertTriangle, Info,
  BookOpen, Download, Lightbulb, Link2, Loader2, Globe,
  ChevronLeft, ChevronRight, Play, Pause
} from 'lucide-react';

type SourceLanguage = 'en' | 'ko' | 'ja' | 'zh' | 'zh-TW';
type RenderStyle = 'overlay' | 'inpaint' | 'side_by_side';
type Provider = 'openai' | 'gemini';
type InputMode = 'url' | 'upload';

interface TranslatedPage {
  page_number: number;
  translated_base64: string;
  original_base64: string;
  regions_count: number;
  error?: string;
}

export default function MangaTranslatorPage() {
  const { success, error: showError, warning, info: showInfo } = useToast();

  // Input mode
  const [readerReady, setReaderReady] = useState(false);
  const [inputMode, setInputMode] = useState<InputMode>('url');

  // URL mode state
  const [mangaUrl, setMangaUrl] = useState('');
  const [isFetching, setIsFetching] = useState(false);
  const [isTranslatingUrl, setIsTranslatingUrl] = useState(false);
  const [fetchedInfo, setFetchedInfo] = useState<{
    title: string;
    total_pages: number;
    site_name: string;
  } | null>(null);
  const [translatedPages, setTranslatedPages] = useState<TranslatedPage[]>([]);
  const [translationProgress, setTranslationProgress] = useState<{ current: number; total: number } | null>(null);

  // Upload mode state
  const [images, setImages] = useState<{ id: string; file: File; base64: string; preview: string }[]>([]);
  const [results, setResults] = useState<{ imageId: string; originalBase64: string; translatedBase64: string; regions: MangaTextRegion[] }[]>([]);

  // Common state
  const [isTranslating, setIsTranslating] = useState(false);
  const [currentView, setCurrentView] = useState<'original' | 'translated'>('translated');

  // Settings
  const [sourceLang, setSourceLang] = useState<SourceLanguage>('en');
  const [renderStyle, setRenderStyle] = useState<RenderStyle>('overlay');
  const [provider, setProvider] = useState<Provider>('openai');
  const [tone, setTone] = useState('casual');

  const [hasApiKeys, setHasApiKeys] = useState(false);

  // Health status
  const [healthStatus, setHealthStatus] = useState<{
    ocr_available: boolean;
    openai_configured: boolean;
    gemini_configured: boolean;
  } | null>(null);

  // New: Manga reading progress hooks
  const userId = currentUserId();
  const mangaId = fetchedInfo?.title?.replace(/\s+/g, '-').toLowerCase() || '';
  const { currentProgress } = useCurrentReadingSession(mangaId);
  const { bookmarks, addBookmark, getBookmarksForNovel } = useBookmarks(userId);
  const mangaBookmarks = mangaId ? getBookmarksForNovel(mangaId) : [];

  const handleAddBookmark = async (
    _mangaId: string,
    chapterNumber: number,
    position: number,
    note?: string
  ) => {
    return addBookmark(_mangaId, chapterNumber, position, note);
  };

  // Refs
  const fileInputRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);

  // Load settings on mount
  useEffect(() => {
    const settings = localStorage.getItem('appSettings');
    if (settings) {
      const parsed = JSON.parse(settings);
      setProvider(parsed.translationProvider || 'openai');
      setTone(parsed.defaultTone || 'casual');
    }
    usableKeys().then(keys => setHasApiKeys(keys.openai || keys.gemini)).catch(() => {});
  }, []);

  // Check health on mount
  useEffect(() => {
    const checkHealth = async () => {
      try {
        const health = await mangaApi.healthCheck();
        setHealthStatus(health);
      } catch (error) {
        console.error('Health check failed:', error);
      }
    };
    checkHealth();
  }, []);

  // Scroll to results when new page is added
  useEffect(() => {
    if (translatedPages.length > 0 && resultsRef.current) {
      resultsRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [translatedPages.length]);

  // URL Mode: Fetch manga info
  const handleFetchManga = async () => {
    if (!mangaUrl.trim()) {
      warning('กรุณาวางลิงก์มังงะ');
      return;
    }
    setIsFetching(true);
    setFetchedInfo(null);
    setTranslatedPages([]);
    setTranslationProgress(null);

    try {
      const response = await mangaApi.fetchFromUrl(mangaUrl, sourceLang);
      setFetchedInfo({
        title: response.title,
        total_pages: response.total_pages,
        site_name: response.site_name,
      });
      success(`พบ ${response.total_pages} หน้า จาก ${response.site_name}`);
    } catch (error: any) {
      console.error('Failed to fetch manga:', error);
      showError('ดึงมังงะจากลิงก์นี้ไม่สำเร็จ กรุณาตรวจลิงก์แล้วลองใหม่');
    } finally {
      setIsFetching(false);
    }
  };

  // The reader's keys, or undefined after saying what is missing
  const keysToTranslate = async () => {
    const keys = await usableKeys().catch(() => undefined);
    if (!keys) showError('ตรวจ API Key ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
    else if (!keys.openai && !keys.gemini) warning('กรุณาตั้งค่า API Key ในหน้าการตั้งค่าก่อน');
    else return keys;
  };

  // URL Mode: Translate with progress
  const handleTranslateUrl = async () => {
    if (!mangaUrl.trim()) {
      warning('กรุณาวางลิงก์มังงะ');
      return;
    }
    setIsTranslatingUrl(true); // before asking for the keys, so a second click starts nothing
    const keys = await keysToTranslate();
    if (!keys) return setIsTranslatingUrl(false);

    setReaderReady(false);
    setTranslatedPages([]);
    setTranslationProgress({ current: 0, total: fetchedInfo?.total_pages || 0 });

    try {
      const response = await mangaApi.translateFromUrl(mangaUrl, {
        sourceLang,
        renderStyle,
        tone,
        provider: providerWithKey(provider, keys),
        ...keys.own,
      });

      // Simulate progressive display for better UX
      for (let i = 0; i < response.pages.length; i++) {
        const page = response.pages[i];
        setTranslationProgress({ current: i + 1, total: response.pages.length });

        if (!page.error) {
          setTranslatedPages(prev => [...prev, page]);
        }

        await new Promise(resolve => setTimeout(resolve, 100));
      }

      // Save to sessionStorage for manga reader
      const mangaReaderData = {
        pages: response.pages.filter(page => !page.error),
        title: fetchedInfo?.title || 'มังงะที่แปลแล้ว',
        totalPages: response.pages.length,
        translatedAt: Date.now(),
      };
      try {
        sessionStorage.setItem('mangaReaderData', JSON.stringify(mangaReaderData));
        setReaderReady(true);
      } catch {
        sessionStorage.removeItem('mangaReaderData'); // Not the last manga in place of this one
        warning('รูปใหญ่เกินกว่าจะเปิดในหน้าอ่านมังงะ อ่านในหน้านี้ได้เลย');
      }

      const failed = response.pages.length - mangaReaderData.pages.length;
      if (failed) warning(`แปลได้ ${mangaReaderData.pages.length} หน้า ไม่สำเร็จ ${failed} หน้า`);
      else success(`แปลเสร็จแล้ว ${response.pages.length} หน้า`);
    } catch (error: any) {
      console.error('Translation failed:', error);
      showError('แปลไม่สำเร็จ กรุณาตรวจ API Key แล้วลองใหม่อีกครั้ง');
    } finally {
      setIsTranslatingUrl(false);
    }
  };

  // Upload Mode: File handling
  const handleFileSelect = useCallback((files: FileList | null) => {
    if (!files) return;

    const newImages: { id: string; file: File; base64: string; preview: string }[] = [];
    Array.from(files).forEach((file) => {
      if (!file.type.startsWith('image/')) return;

      const reader = new FileReader();
      reader.onload = (e) => {
        const base64 = (e.target?.result as string)?.split(',')[1];
        const preview = e.target?.result as string;

        newImages.push({
          id: `${file.name}-${Date.now()}`,
          file,
          base64,
          preview,
        });

        if (newImages.length === Array.from(files).filter(f => f.type.startsWith('image/')).length) {
          setImages((prev) => [...prev, ...newImages]);
          success(`เพิ่มแล้ว ${newImages.length} รูป`);
        }
      };
      reader.readAsDataURL(file);
    });
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    handleFileSelect(e.dataTransfer.files);
  }, [handleFileSelect]);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
  }, []);

  const translateAllImages = async () => {
    if (images.length === 0) {
      warning('กรุณาเพิ่มรูปก่อน');
      return;
    }
    setIsTranslating(true); // before asking for the keys, so a second click starts nothing
    const keys = await keysToTranslate();
    if (!keys) return setIsTranslating(false);

    const newResults: { imageId: string; originalBase64: string; translatedBase64: string; regions: MangaTextRegion[] }[] = [];

    try {
      for (let i = 0; i < images.length; i++) {
        const image = images[i];
        setTranslationProgress({ current: i + 1, total: images.length });

        const response = await mangaApi.translateImage(image.base64, {
          sourceLang,
          renderStyle,
          tone,
          provider: providerWithKey(provider, keys),
          ...keys.own,
        });

        newResults.push({
          imageId: image.id,
          originalBase64: response.original_image_base64,
          translatedBase64: response.translated_image_base64,
          regions: response.regions,
        });

        setResults([...newResults]);
      }
      success(`แปลครบ ${images.length} รูปแล้ว`);
    } catch (error: any) {
      console.error('Translation failed:', error);
      showError('แปลไม่สำเร็จ กรุณาตรวจ API Key แล้วลองใหม่อีกครั้ง');
    } finally {
      setIsTranslating(false);
      setTranslationProgress(null);
    }
  };

  const clearAll = () => {
    setImages([]);
    setResults([]);
    setMangaUrl('');
    setFetchedInfo(null);
    setTranslatedPages([]);
    setTranslationProgress(null);
  };

  const downloadImage = (base64: string, filename: string) => {
    const link = document.createElement('a');
    link.href = `data:image/png;base64,${base64}`;
    link.download = filename;
    link.click();
  };

  const languageLabels = {
    en: 'อังกฤษ',
    ko: 'เกาหลี (มันฮวา)',
    ja: 'ญี่ปุ่น (มังงะ)',
    zh: 'จีน (ม่านฮวา)',
    'zh-TW': 'จีนตัวเต็ม',
  };

  return (
    <div className="max-w-6xl mx-auto">
      {/* Header */}
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">
          <Palette size={24} className="inline mr-2" />แปลมังงะ
        </h1>
        <p className="text-gray-600 dark:text-gray-400">
          วางลิงก์มังงะเพื่ออ่านฉบับแปล หรือเพิ่มรูปเอง
        </p>

        {/* Health status */}
        {healthStatus && (
          <div className="mt-3 flex flex-wrap gap-3 text-sm">
            <span className={`px-2 py-1 rounded ${healthStatus.ocr_available ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
              อ่านตัวหนังสือในรูป: {healthStatus.ocr_available ? 'พร้อม' : 'ยังใช้ไม่ได้'}
            </span>
            <span className={`px-2 py-1 rounded ${hasApiKeys ? 'bg-green-100 text-green-700' : 'bg-yellow-100 text-yellow-700'}`}>
              API Key: {hasApiKeys ? 'พร้อม' : 'ยังไม่ได้ตั้งค่า'}
            </span>
            {!hasApiKeys && (
              <a href="/app/settings" className="px-2 py-1 rounded bg-blue-100 text-blue-700 hover:bg-blue-200">
                ไปที่การตั้งค่า →
              </a>
            )}
          </div>
        )}
      </div>

      {/* Mode Tabs */}
      <div className="flex gap-2 mb-6">
        <button
          onClick={() => setInputMode('url')}
          className={`px-6 py-3 rounded-xl font-medium transition-all ${inputMode === 'url'
            ? 'bg-blue-600 text-white shadow-lg'
            : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700'
            }`}
        >
          <Link2 size={18} className="inline mr-2" />วางลิงก์
        </button>
        <button
          onClick={() => setInputMode('upload')}
          className={`px-6 py-3 rounded-xl font-medium transition-all ${inputMode === 'upload'
            ? 'bg-blue-600 text-white shadow-lg'
            : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700'
            }`}
        >
          <Upload size={18} className="inline mr-2" />เพิ่มรูปเอง
        </button>
      </div>

      {/* Settings Panel */}
      <div className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 p-4 mb-6">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">ภาษาต้นฉบับ</label>
            <select
              value={sourceLang}
              aria-label="ภาษาต้นฉบับ"
              onChange={(e) => setSourceLang(e.target.value as SourceLanguage)}
              className="w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-800 text-gray-900 dark:text-white text-sm"
            >
              {Object.entries(languageLabels).map(([code, label]) => (
                <option key={code} value={code}>{label}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">ผู้ให้บริการ AI</label>
            <select
              value={provider}
              aria-label="ผู้ให้บริการ AI"
              onChange={(e) => setProvider(e.target.value as Provider)}
              className="w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-800 text-gray-900 dark:text-white text-sm"
            >
              <option value="openai">OpenAI (GPT)</option>
              <option value="gemini">Google Gemini</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">วิธีวางคำแปล</label>
            <select
              value={renderStyle}
              aria-label="วิธีวางคำแปล"
              onChange={(e) => setRenderStyle(e.target.value as RenderStyle)}
              className="w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-800 text-gray-900 dark:text-white text-sm"
            >
              <option value="overlay">วางทับ</option>
              <option value="inpaint">แทนที่ข้อความเดิม</option>
              <option value="side_by_side">เทียบข้างกัน</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">น้ำเสียง</label>
            <select
              value={tone}
              aria-label="น้ำเสียง"
              onChange={(e) => setTone(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-800 text-gray-900 dark:text-white text-sm"
            >
              <option value="casual">เป็นกันเอง</option>
              <option value="serious">จริงจัง</option>
              <option value="comedy">ตลก</option>
              <option value="action">แอ็กชัน</option>
            </select>
          </div>
        </div>
      </div>

      {/* URL Mode */}
      {inputMode === 'url' && (
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 p-6 mb-6">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
            <Link2 size={20} className="inline mr-2" />วางลิงก์มังงะ
          </h2>

          <div className="flex gap-3">
            <input
              type="url"
              value={mangaUrl}
              onChange={(e) => setMangaUrl(e.target.value)}
              placeholder="https://mangadex.org/chapter/..."
              aria-label="ลิงก์มังงะ"
              className="min-w-0 flex-1 px-4 py-3 rounded-xl border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-800 text-gray-900 dark:text-white"
            />
            <button
              onClick={handleFetchManga}
              aria-label="ค้นหามังงะจากลิงก์"
              disabled={isFetching || !mangaUrl.trim()}
              className="px-6 py-3 bg-gray-200 dark:bg-gray-700 hover:bg-gray-300 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-300 rounded-xl font-medium disabled:opacity-50"
            >
              {isFetching ? <Loader2 size={20} className="animate-spin" /> : <Search size={20} />}
            </button>
          </div>

          <div className="mt-3 text-sm text-gray-500 dark:text-gray-400">
            <span className="font-medium">รองรับ:</span> MangaDex, Bato.to, MangaKakalot, Toonily, Asura Scans, Webtoons และอื่นๆ
          </div>

          {fetchedInfo && (
            <div className="mt-4 p-4 bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-xl">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-semibold text-green-900 dark:text-green-100">{fetchedInfo.title}</h3>
                  <p className="text-sm text-green-700 dark:text-green-300">
                    {fetchedInfo.site_name} • {fetchedInfo.total_pages} หน้า
                  </p>
                </div>
                <button
                  onClick={handleTranslateUrl}
                  disabled={isTranslatingUrl || !hasApiKeys}
                  className={`px-6 py-3 rounded-xl font-medium transition-colors ${isTranslatingUrl || !hasApiKeys
                    ? 'bg-gray-300 dark:bg-gray-700 text-gray-500 cursor-not-allowed'
                    : 'bg-blue-600 hover:bg-blue-700 text-white'
                    }`}
                >
                  {isTranslatingUrl ? <Loader2 size={20} className="inline mr-2 animate-spin" /> : <Globe size={20} className="inline mr-2" />} {isTranslatingUrl ? 'กำลังแปล...' : 'แปลเป็นไทย'}
                </button>
              </div>
            </div>
          )}

          {translationProgress && isTranslatingUrl && (
            <div className="mt-4 p-4 bg-blue-50 dark:bg-blue-900/20 rounded-xl">
              <div className="flex items-center gap-4">
                <div className="flex-1">
                  <div className="flex justify-between mb-2">
                    <span className="font-medium text-blue-900 dark:text-blue-100">
                      กำลังแปล {translationProgress.current}/{translationProgress.total} หน้า
                    </span>
                    <span className="text-sm text-blue-700 dark:text-blue-300">
                      {Math.round((translationProgress.current / translationProgress.total) * 100)}%
                    </span>
                  </div>
                  <div className="w-full bg-blue-200 dark:bg-blue-800 rounded-full h-3">
                    <div
                      className="bg-blue-600 h-3 rounded-full transition-all duration-300"
                      style={{ width: `${(translationProgress.current / translationProgress.total) * 100}%` }}
                    />
                  </div>
                </div>
              </div>
              <p className="mt-2 text-sm text-blue-600 dark:text-blue-400">
                <Lightbulb size={14} className="inline mr-1" /> หน้าที่แปลเสร็จจะขึ้นด้านล่าง
              </p>
            </div>
          )}
        </div>
      )}

      {/* Upload Mode */}
      {inputMode === 'upload' && (
        <div
          className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 p-6 mb-6"
          onDrop={handleDrop}
          onDragOver={handleDragOver}
        >
          <div
            className="border-2 border-dashed border-gray-300 dark:border-gray-600 rounded-xl p-8 text-center hover:border-blue-500 dark:hover:border-blue-400 transition-colors cursor-pointer"
            onClick={() => fileInputRef.current?.click()}
          >
            <div className="mb-3"><Upload size={48} className="mx-auto text-gray-400" /></div>
            <p className="text-gray-600 dark:text-gray-400 mb-2">
              ลากรูปมาวางที่นี่ หรือกดเพื่อเลือกรูป
            </p>
            <p className="text-sm text-gray-500 dark:text-gray-500">
              รองรับ PNG, JPG, WEBP • เลือกได้หลายรูป
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => handleFileSelect(e.target.files)}
            />
          </div>

          {images.length > 0 && (
            <div className="mt-4">
              <div className="flex items-center justify-between mb-3">
                <span className="text-sm text-gray-600 dark:text-gray-400">
                  เพิ่มแล้ว {images.length} รูป
                </span>
                <button
                  onClick={clearAll}
                  className="text-sm text-red-600 dark:text-red-400 hover:underline"
                >
                  ล้างทั้งหมด
                </button>
              </div>

              <div className="grid grid-cols-4 md:grid-cols-6 gap-3">
                {images.map((image) => (
                  <div key={image.id} className="relative group">
                    <img
                      src={image.preview}
                      alt="รูปที่เพิ่ม"
                      className="w-full h-24 object-cover rounded-lg border border-gray-200 dark:border-gray-700"
                    />
                    <button
                      onClick={() => setImages(prev => prev.filter(img => img.id !== image.id))}
                      aria-label="เอารูปนี้ออก"
                      className="absolute top-1 right-1 bg-red-500 text-white rounded-full w-5 h-5 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity text-xs"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>

              <button
                onClick={translateAllImages}
                disabled={isTranslating || !hasApiKeys}
                className={`mt-4 px-6 py-3 rounded-xl font-medium transition-colors ${isTranslating || !hasApiKeys
                  ? 'bg-gray-300 dark:bg-gray-700 text-gray-500 cursor-not-allowed'
                  : 'bg-blue-600 hover:bg-blue-700 text-white'
                  }`}
              >
                {isTranslating ? <><Loader2 size={20} className="inline mr-2 animate-spin" />กำลังแปล {translationProgress?.current || 0}/{images.length}</> : <><Globe size={20} className="inline mr-2" />แปลเป็นไทย</>}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Reader - Translated Pages */}
      {translatedPages.length > 0 && (
        <div ref={resultsRef} className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 overflow-hidden">
          <div className="sticky top-0 z-50 bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-700 px-4 py-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-semibold text-gray-900 dark:text-white">{fetchedInfo?.title}</h2>
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  {translatedPages.length} / {fetchedInfo?.total_pages || translatedPages.length} หน้า
                  {isTranslatingUrl && <span className="ml-2 text-blue-600 dark:text-blue-400 animate-pulse">• กำลังแปล</span>}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {readerReady && <a
                  href="/app/manga-reader"
                  className="px-4 py-2 bg-gradient-to-r from-purple-600 to-blue-600 text-white rounded-lg text-sm font-medium hover:opacity-90 transition-opacity flex items-center gap-2"
                >
                  <BookOpen size={16} /> เปิดหน้าอ่าน
                </a>}
                <button
                  onClick={() => setCurrentView('original')}
                  className={`px-3 py-1 rounded-lg text-sm ${currentView === 'original' ? 'bg-blue-600 text-white' : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400'}`}
                >
                  ต้นฉบับ
                </button>
                <button
                  onClick={() => setCurrentView('translated')}
                  className={`px-3 py-1 rounded-lg text-sm ${currentView === 'translated' ? 'bg-blue-600 text-white' : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400'}`}
                >
                  คำแปล
                </button>
                {!isTranslatingUrl && translatedPages.length > 0 && (
                  <button
                    onClick={() => {
                      translatedPages.forEach(p => downloadImage(currentView === 'original' ? p.original_base64 : p.translated_base64, `page-${p.page_number}.png`));
                      showInfo(`กำลังดาวน์โหลด ${translatedPages.length} รูป`);
                    }}
                    className="px-3 py-1 rounded-lg bg-green-600 text-white text-sm hover:bg-green-700 flex items-center gap-1"
                  >
                    <Download size={14} /> ดาวน์โหลดทั้งหมด
                  </button>
                )}
              </div>
            </div>

            {/* New: Manga Reading Progress & Bookmark Bar */}
            {mangaId && translatedPages.length > 0 && (
              <div className="mt-3 pt-3 border-t border-gray-200 dark:border-gray-700 flex items-center justify-between gap-4">
                <div className="flex-1">
                  <div className="flex items-center justify-between text-xs text-gray-500 dark:text-gray-400 mb-1">
                    <span className="flex items-center gap-1"><BookOpen size={12} /> อ่านแล้ว {translatedPages.length} หน้า</span>
                    <span>{Math.round((translatedPages.length / (fetchedInfo?.total_pages || translatedPages.length)) * 100)}%</span>
                  </div>
                  <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-1.5">
                    <div
                      className="bg-gradient-to-r from-blue-600 to-purple-600 h-1.5 rounded-full transition-all"
                      style={{ width: `${(translatedPages.length / (fetchedInfo?.total_pages || translatedPages.length)) * 100}%` }}
                    />
                  </div>
                </div>
                <AddBookmarkButton
                  novelId={mangaId}
                  chapterNumber={1}
                  position={translatedPages.length}
                  onAddBookmark={handleAddBookmark}
                />
              </div>
            )}
          </div>

          <div className="flex flex-col items-center bg-gray-100 dark:bg-gray-800 py-4">
            {translatedPages.map((page, index) => (
              <div key={page.page_number || index} className="w-full max-w-3xl mb-1 relative">
                <img
                  src={`data:image/png;base64,${currentView === 'original' ? page.original_base64 : page.translated_base64}`}
                  alt={`หน้า ${page.page_number}`}
                  className="w-full"
                />
                <div className="absolute top-2 right-2 bg-black/50 text-white text-xs px-2 py-1 rounded">
                  {page.page_number}
                </div>
              </div>
            ))}

            {isTranslatingUrl && translationProgress && translationProgress.current < translationProgress.total && (
              <div className="w-full max-w-3xl py-20 flex items-center justify-center bg-gray-200 dark:bg-gray-700">
                <div className="text-center">
                  <div className="mb-3"><Loader2 size={48} className="mx-auto animate-spin text-gray-500 dark:text-gray-400" /></div>
                  <p className="text-gray-600 dark:text-gray-400">กำลังแปลหน้าถัดไป</p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Upload Results */}
      {results.length > 0 && inputMode === 'upload' && (
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">ผลการแปล</h2>
            <button
              onClick={() => {
                results.forEach((r, i) => downloadImage(r.translatedBase64, `translated-${i}.png`));
                showInfo(`กำลังดาวน์โหลด ${results.length} รูป`);
              }}
              className="px-3 py-1 rounded-lg bg-green-600 text-white text-sm flex items-center gap-1"
            >
              <Download size={14} /> ดาวน์โหลดทั้งหมด
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {results.map((result, idx) => (
              <div key={result.imageId} className="border border-gray-200 dark:border-gray-700 rounded-xl overflow-hidden">
                <img
                  src={`data:image/png;base64,${result.translatedBase64}`}
                  alt={`คำแปลหน้า ${idx + 1}`}
                  className="w-full"
                />
                <div className="p-2 bg-gray-50 dark:bg-gray-800 flex justify-between">
                  <span className="text-sm text-gray-600 dark:text-gray-400">หน้า {idx + 1}</span>
                  <button
                    onClick={() => downloadImage(result.translatedBase64, `page-${idx + 1}.png`)}
                    className="text-sm text-blue-600 dark:text-blue-400"
                  >
                    ดาวน์โหลด
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Instructions */}
      <div className="mt-6 bg-blue-50 dark:bg-blue-900/20 rounded-xl p-4">
        <h3 className="font-semibold text-blue-900 dark:text-blue-100 mb-2"><Lightbulb size={18} className="inline mr-2" />วิธีใช้</h3>
        <div className="text-sm text-blue-700 dark:text-blue-300 space-y-1">
          <p><strong>วางลิงก์:</strong> วางลิงก์มังงะ → กดแปลเป็นไทย → เปิดหน้าอ่าน</p>
          <p><strong>เพิ่มรูปเอง:</strong> เพิ่มรูป → แปล → ดาวน์โหลดผล</p>
          <p className="mt-2"><AlertTriangle size={14} className="inline mr-1" /> ต้องตั้งค่า API Key ใน<a href="/app/settings" className="underline">การตั้งค่า</a>ก่อน</p>
        </div>
      </div>
    </div>
  );
}
