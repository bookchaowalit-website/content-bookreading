'use client';

import { authApi, libraryApi } from '@/lib/api';
import { accountKeysApi, browserKeys, HAS_ACCOUNT_KEYS, setBrowserKey } from '@/lib/aiKeys';
import { signOut } from '@/lib/session';
import type { AIProvider } from '@/lib/translationResult';
import { useTheme } from '@/providers/ThemeProvider';
import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useToast } from '@/providers/ToastProvider';
import { Settings as SettingsIcon, AlertTriangle, Bell, Trash2, XCircle, Save } from 'lucide-react';

export default function SettingsPage() {
  const router = useRouter();
  const { success, error, warning, info } = useToast();
  const [user, setUser] = useState<{ name: string; email: string } | null>(null);
  const { darkMode, toggleDarkMode } = useTheme();
  const [defaultFontSize, setDefaultFontSize] = useState('medium');
  const [defaultViewMode, setDefaultViewMode] = useState('translated');
  const [autoTranslate, setAutoTranslate] = useState(false);
  const [dailyReminder, setDailyReminder] = useState(false);

  // Translation settings
  const [translationProvider, setTranslationProvider] = useState<'openai' | 'gemini' | 'google'>('openai');
  const [twoStepTranslation, setTwoStepTranslation] = useState(true);
  const [pronounStyle, setPronounStyle] = useState<'traditional' | 'modern'>('traditional');
  const [defaultGenre, setDefaultGenre] = useState('fantasy');
  const [defaultTone, setDefaultTone] = useState('dark');

  // New: Notification settings
  const [autoUpdateNotifications, setAutoUpdateNotifications] = useState(true);
  const [updateCheckInterval, setUpdateCheckInterval] = useState(6);

  // API Keys
  const [openaiApiKey, setOpenaiApiKey] = useState('');
  const [geminiApiKey, setGeminiApiKey] = useState('');
  const [showOpenaiKey, setShowOpenaiKey] = useState(false);
  const [showGeminiKey, setShowGeminiKey] = useState(false);

  const [accountKeys, setAccountKeys] = useState<Partial<Record<AIProvider, string>>>({});
  // Kept in this browser before. Moved only when asked: the browser may be shared, and the key someone else's.
  const [keysHere, setKeysHere] = useState<Partial<Record<AIProvider, string>>>({});
  const setKeyField = { openai: setOpenaiApiKey, gemini: setGeminiApiKey };

  const loadKeys = async () => {
    try {
      const account = await accountKeysApi.list();
      const { openaiApiKey, geminiApiKey } = browserKeys();
      setAccountKeys(account);
      setKeysHere({ openai: account.openai ? undefined : openaiApiKey, gemini: account.gemini ? undefined : geminiApiKey });
      return account;
    } catch {
      error('โหลด API Key ที่บันทึกไว้ไม่สำเร็จ กรุณาโหลดหน้านี้ใหม่');
    }
  };

  useEffect(() => {
    loadKeys();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSaveApiKey = async (provider: AIProvider, value: string) => {
    const key = value.trim();
    try {
      await accountKeysApi.save(provider, key);
    } catch (err: any) {
      const name = provider === 'openai' ? 'OpenAI' : 'Gemini';
      error(err.response?.status === 400 ? `API Key ของ ${name} ไม่ถูกต้อง กรุณาตรวจแล้วใส่ใหม่` : `บันทึก API Key ของ ${name} ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง`);
      return false;
    }
    setKeyField[provider]('');
    await loadKeys();
    return true;
  };

  const handleMoveApiKey = async (provider: AIProvider) => {
    const account = await loadKeys(); // another device may have saved a newer key since
    if (!account) return;
    if (account[provider]) info('บัญชีนี้มีคีย์อยู่แล้ว จึงไม่ได้ย้ายคีย์เดิมมาทับ');
    else if (await handleSaveApiKey(provider, keysHere[provider]!)) success('ย้ายคีย์เข้าบัญชีแล้ว ใช้ได้ทุกเครื่อง');
  };

  const handleForgetApiKeyHere = (provider: AIProvider) => {
    if (!confirm('ลบคีย์นี้ออกจากเครื่องนี้? คีย์นี้ไม่ได้เก็บอยู่ในบัญชี')) return;
    setBrowserKey(provider);
    setKeysHere(here => ({ ...here, [provider]: undefined }));
  };

  const handleRemoveApiKey = async (provider: AIProvider) => {
    if (!confirm('ลบ API Key นี้ออกจากบัญชี? ทุกเครื่องจะใช้คีย์นี้แปลไม่ได้อีก')) return;
    try {
      await accountKeysApi.remove(provider);
    } catch {
      error('ลบ API Key ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
      return;
    }
    await loadKeys();
    success('ลบ API Key แล้ว');
  };

  const keyStatus = (provider: AIProvider) => (
    <>
      {accountKeys[provider] && (
        <>
          <span className="text-green-700 dark:text-green-400">✓ เก็บในบัญชีแล้ว</span>
          <button
            type="button"
            onClick={() => handleRemoveApiKey(provider)}
            aria-label={`ลบคีย์ ${provider === 'openai' ? 'OpenAI' : 'Gemini'}`}
            className="inline-flex min-h-11 items-center px-2 text-red-700 hover:underline dark:text-red-400"
          >
            ลบคีย์
          </button>
        </>
      )}
      {keysHere[provider] && (
        <>
          <span className="text-amber-800 dark:text-amber-300">คีย์อยู่ในเครื่องนี้เท่านั้น</span>
          {HAS_ACCOUNT_KEYS && (
            <button
              type="button"
              onClick={() => handleMoveApiKey(provider)}
              aria-label={`ย้ายเข้าบัญชีนี้ คีย์ ${provider === 'openai' ? 'OpenAI' : 'Gemini'}`}
              className="inline-flex min-h-11 items-center px-2 text-blue-700 hover:underline dark:text-blue-400"
            >
              ย้ายเข้าบัญชีนี้
            </button>
          )}
          <button
            type="button"
            onClick={() => handleForgetApiKeyHere(provider)}
            aria-label={`ลบจากเครื่องนี้ คีย์ ${provider === 'openai' ? 'OpenAI' : 'Gemini'}`}
            className="inline-flex min-h-11 items-center px-2 text-red-700 hover:underline dark:text-red-400"
          >
            ลบจากเครื่องนี้
          </button>
        </>
      )}
    </>
  );

  useEffect(() => {
    const userData = localStorage.getItem('user');
    if (userData) {
      setUser(JSON.parse(userData));
    }

    // Load settings
    const settings = localStorage.getItem('appSettings');
    if (settings) {
      const parsed = JSON.parse(settings);
      setDefaultFontSize(parsed.defaultFontSize || 'medium');
      setDefaultViewMode(parsed.defaultViewMode || 'translated');
      setAutoTranslate(parsed.autoTranslateOnOpen === true);
      setDailyReminder(parsed.dailyReminder === true);
      setTranslationProvider(parsed.translationProvider || 'openai');
      setTwoStepTranslation(parsed.twoStepTranslation !== false);
      setPronounStyle(parsed.pronounStyle || 'traditional');
      setDefaultGenre(parsed.defaultGenre || 'fantasy');
      setDefaultTone(parsed.defaultTone || 'dark');
      setAutoUpdateNotifications(parsed.autoUpdateNotifications !== false);
      setUpdateCheckInterval(parsed.updateCheckInterval || 6);
    }
  }, []);

  const askToNotify = async () => {
    const { canNotify, requestNotificationPermission } = await import('@/lib/notifications');
    if ((await requestNotificationPermission()) === 'granted') success('เบราว์เซอร์อนุญาตการแจ้งเตือนแล้ว อย่าลืมกดบันทึกการตั้งค่า');
    else error(canNotify()
      ? 'เบราว์เซอร์ไม่อนุญาตการแจ้งเตือน จะแจ้งเป็นข้อความในหน้าเว็บแทน เปิดได้ในการตั้งค่าของเบราว์เซอร์'
      : 'เบราว์เซอร์นี้แจ้งเตือนนอกหน้าเว็บไม่ได้ จะแจ้งเป็นข้อความในหน้าเว็บแทน');
  };

  const handleSaveSettings = async () => {
    // The reader page and old keys share this entry
    localStorage.setItem('appSettings', JSON.stringify({
      ...JSON.parse(localStorage.getItem('appSettings') || '{}'),
      defaultFontSize,
      defaultViewMode,
      autoTranslateOnOpen: autoTranslate, // `autoTranslate` was saved as on for everyone, and did nothing
      translationProvider,
      twoStepTranslation,
      pronounStyle,
      defaultGenre,
      defaultTone,
      autoUpdateNotifications,
      dailyReminder,
      updateCheckInterval,
    }));

    const saved = [
      !openaiApiKey.trim() || (await handleSaveApiKey('openai', openaiApiKey)),
      !geminiApiKey.trim() || (await handleSaveApiKey('gemini', geminiApiKey)),
    ];
    if (saved.includes(false)) return;

    success('บันทึกการตั้งค่าแล้ว');
  };

  const handleLogout = async () => {
    try {
      await signOut();
    } catch {
      error('ออกจากระบบไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
      return;
    }
    router.push('/');
  };

  const handleDeleteAccount = async () => {
    if (confirm('คุณแน่ใจหรือไม่ที่จะลบบัญชี? การกระทำนี้ไม่สามารถย้อนกลับได้')) {
      try {
        await authApi.deleteUser();
      } catch (err: any) {
        error(err.response?.status === 409 ? 'ยังมีแผนแบบเสียเงินอยู่ กรุณายกเลิกแผนก่อนลบบัญชี' : 'ลบบัญชีไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
        return;
      }
      const { offlineStorage } = await import('@/lib/offline-storage');
      await offlineStorage.deleteAll().catch(err => console.error('Failed to delete the kept chapters:', err));
      await signOut().catch(() => {});
      localStorage.clear();
      success('ลบบัญชีเรียบร้อยแล้ว');
      router.push('/');
    }
  };

  const handleClearData = async () => {
    if (!confirm('ล้างไลบรารีของบัญชีนี้ทุกเครื่อง และคำศัพท์ที่ตั้งไว้ในเบราว์เซอร์นี้?')) return;
    localStorage.removeItem('novelLibrary');
    try {
      await libraryApi.clear();
    } catch {
      error('ล้างไลบรารีไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
      return;
    }
    localStorage.removeItem('customTerminology');
    success('ล้างข้อมูลแล้ว');
  };

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <h1 className="text-2xl font-bold text-gray-900 dark:text-white"><SettingsIcon size={24} className="inline" /> การตั้งค่า</h1>

      {/* Profile Section */}
      {user && (
        <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 p-6">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">โปรไฟล์</h2>
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 bg-gradient-to-br from-blue-500 to-purple-500 rounded-full flex items-center justify-center text-white text-2xl font-semibold">
              {user.name.charAt(0).toUpperCase()}
            </div>
            <div>
              <p className="font-medium text-gray-900 dark:text-white">{user.name}</p>
              <p className="text-sm text-gray-500 dark:text-gray-400">{user.email}</p>
            </div>
          </div>
        </div>
      )}

      {/* Reading Settings */}
      <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 p-6">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">การอ่าน</h2>

        <div className="space-y-4">
          <div>
            <label className="block text-sm text-gray-600 dark:text-gray-300 mb-2">
              ขนาดตัวอักษรเริ่มต้น
            </label>
            <select
              aria-label="ขนาดตัวอักษรเริ่มต้น"
              value={defaultFontSize}
              onChange={(e) => setDefaultFontSize(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg dark:bg-gray-800 dark:text-white"
            >
              <option value="small">เล็ก</option>
              <option value="medium">กลาง</option>
              <option value="large">ใหญ่</option>
              <option value="xlarge">ใหญ่มาก</option>
            </select>
          </div>

          <div>
            <label className="block text-sm text-gray-600 dark:text-gray-300 mb-2">
              มุมมองเริ่มต้น
            </label>
            <select
              aria-label="มุมมองเริ่มต้น"
              value={defaultViewMode}
              onChange={(e) => setDefaultViewMode(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg dark:bg-gray-800 dark:text-white"
            >
              <option value="original">🇨🇳 ต้นฉบับ</option>
              <option value="translated">🇹🇭 แปลไทย</option>
              <option value="sideBySide">⚖️ เทียบกัน</option>
            </select>
          </div>

          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="font-medium text-gray-900 dark:text-white">แปลอัตโนมัติ</p>
              <p className="text-sm text-gray-500 dark:text-gray-400">เปิดบทที่ยังไม่มีคำแปลแล้วเริ่มแปลให้เลย ใช้โควตาจากคีย์ AI ของคุณทุกบทที่เปิด ถ้าไม่มีคีย์จะใช้ Google Translate</p>
            </div>
            <button
              onClick={() => setAutoTranslate(!autoTranslate)}
              role="switch"
              aria-checked={autoTranslate}
              aria-label="แปลอัตโนมัติ"
              className={`w-12 h-6 flex-shrink-0 rounded-full transition-colors ${autoTranslate ? 'bg-blue-600' : 'bg-gray-300 dark:bg-gray-600'}`}
            >
              <div className={`w-5 h-5 bg-white rounded-full shadow transition-transform ${autoTranslate ? 'translate-x-6' : 'translate-x-0.5'}`} />
            </button>
          </div>
        </div>
      </div>

      {/* Translation Settings */}
      <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 p-6">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">🤖 การแปล AI</h2>

        <div className="space-y-4">
          <div>
            <label className="block text-sm text-gray-600 dark:text-gray-300 mb-2">
              ผู้ให้บริการ AI
            </label>
            <select
              aria-label="ผู้ให้บริการ AI"
              value={translationProvider}
              onChange={(e) => setTranslationProvider(e.target.value as 'openai' | 'gemini' | 'google')}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg dark:bg-gray-800 dark:text-white"
            >
              <option value="openai">OpenAI (GPT) - ดีเรื่องตรรกะและศัพท์เฉพาะ</option>
              <option value="gemini">Google Gemini - ดีเรื่อง context ยาวและหลายภาษา</option>
              <option value="google">Google Translate - ฟรี แต่คุณภาพต่ำกว่า</option>
            </select>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
              <AlertTriangle size={12} className="inline" /> ต้องตั้งค่า API Key ด้านล่างก่อนใช้งาน
            </p>
          </div>

          {/* OpenAI API Key */}
          <div className={`p-4 rounded-lg border ${translationProvider === 'openai' ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/20' : 'border-gray-200 dark:border-gray-700'}`}>
            <div className="flex items-center justify-between mb-2">
              <label className="text-sm font-medium text-gray-900 dark:text-white">
                🔑 OpenAI API Key
              </label>
              <a
                href="https://platform.openai.com/api-keys"
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
              >
                รับ API Key →
              </a>
            </div>
            <div className="relative">
              <input
                type={showOpenaiKey ? 'text' : 'password'}
                value={openaiApiKey}
                autoComplete="off"
                onChange={(e) => setOpenaiApiKey(e.target.value)}
                placeholder={accountKeys.openai ? `${accountKeys.openai}...` : 'sk-...'}
                className="w-full px-3 py-2 pr-14 border border-gray-300 dark:border-gray-600 rounded-lg dark:bg-gray-800 dark:text-white font-mono text-sm"
              />
              <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setShowOpenaiKey(!showOpenaiKey)}
                  aria-label={showOpenaiKey ? 'ซ่อนคีย์ OpenAI' : 'แสดงคีย์ OpenAI'}
                  className="-my-3 inline-flex h-11 w-11 items-center justify-center text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
                >
                  {showOpenaiKey ? '🙈' : '👁️'}
                </button>
              </div>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-gray-600 dark:text-gray-400">
              ใช้สำหรับโมเดล OpenAI GPT
              {keyStatus('openai')}
            </div>
          </div>

          {/* Gemini API Key */}
          <div className={`p-4 rounded-lg border ${translationProvider === 'gemini' ? 'border-purple-500 bg-purple-50 dark:bg-purple-900/20' : 'border-gray-200 dark:border-gray-700'}`}>
            <div className="flex items-center justify-between mb-2">
              <label className="text-sm font-medium text-gray-900 dark:text-white">
                🔑 Google Gemini API Key
              </label>
              <a
                href="https://aistudio.google.com/app/apikey"
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-purple-600 dark:text-purple-400 hover:underline"
              >
                รับ API Key →
              </a>
            </div>
            <div className="relative">
              <input
                type={showGeminiKey ? 'text' : 'password'}
                value={geminiApiKey}
                autoComplete="off"
                onChange={(e) => setGeminiApiKey(e.target.value)}
                placeholder={accountKeys.gemini ? `${accountKeys.gemini}...` : 'AIza...'}
                className="w-full px-3 py-2 pr-14 border border-gray-300 dark:border-gray-600 rounded-lg dark:bg-gray-800 dark:text-white font-mono text-sm"
              />
              <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setShowGeminiKey(!showGeminiKey)}
                  aria-label={showGeminiKey ? 'ซ่อนคีย์ Gemini' : 'แสดงคีย์ Gemini'}
                  className="-my-3 inline-flex h-11 w-11 items-center justify-center text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
                >
                  {showGeminiKey ? '🙈' : '👁️'}
                </button>
              </div>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-gray-600 dark:text-gray-400">
              ใช้สำหรับโมเดล Google Gemini
              {keyStatus('gemini')}
            </div>
          </div>

          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="font-medium text-gray-900 dark:text-white">แปลสองขั้นตอน</p>
              <p className="text-sm text-gray-500 dark:text-gray-400">แปลตรงตัว → ขัดเกลาสำนวน</p>
            </div>
            <button
              onClick={() => setTwoStepTranslation(!twoStepTranslation)}
              role="switch"
              aria-checked={twoStepTranslation}
              aria-label="แปลสองขั้นตอน"
              className={`w-12 h-6 flex-shrink-0 rounded-full transition-colors ${twoStepTranslation ? 'bg-blue-600' : 'bg-gray-300 dark:bg-gray-600'}`}
            >
              <div className={`w-5 h-5 bg-white rounded-full shadow transition-transform ${twoStepTranslation ? 'translate-x-6' : 'translate-x-0.5'}`} />
            </button>
          </div>

          <div>
            <label className="block text-sm text-gray-600 dark:text-gray-300 mb-2">
              รูปแบบสรรพนาม
            </label>
            <select
              aria-label="รูปแบบสรรพนาม"
              value={pronounStyle}
              onChange={(e) => setPronounStyle(e.target.value as 'traditional' | 'modern')}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg dark:bg-gray-800 dark:text-white"
            >
              <option value="traditional">แบบดั้งเดิม (ข้า/เจ้า) - เหมาะกับนิยายแฟนตาซี</option>
              <option value="modern">แบบสมัยใหม่ (ฉัน/คุณ) - เหมาะกับนิยายร่วมสมัย</option>
            </select>
          </div>

          <div>
            <label className="block text-sm text-gray-600 dark:text-gray-300 mb-2">
              ประเภทนิยายเริ่มต้น
            </label>
            <select
              aria-label="ประเภทนิยายเริ่มต้น"
              value={defaultGenre}
              onChange={(e) => setDefaultGenre(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg dark:bg-gray-800 dark:text-white"
            >
              <option value="fantasy">แฟนตาซี</option>
              <option value="romance">รักโรแมนติก</option>
              <option value="scifi">ไซไฟ</option>
              <option value="action">แอ็คชั่น</option>
              <option value="mystery">สืบสวน</option>
              <option value="comedy">ตลก</option>
            </select>
          </div>

          <div>
            <label className="block text-sm text-gray-600 dark:text-gray-300 mb-2">
              โทนเรื่องเริ่มต้น
            </label>
            <select
              aria-label="โทนเรื่องเริ่มต้น"
              value={defaultTone}
              onChange={(e) => setDefaultTone(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg dark:bg-gray-800 dark:text-white"
            >
              <option value="dark">มืด จริงจัง</option>
              <option value="light">สบายๆ อ่านสนุก</option>
              <option value="dramatic">ดราม่า อารมณ์</option>
              <option value="comedic">ตลกขบขัน</option>
            </select>
          </div>
        </div>
      </div>

      {/* Appearance */}
      <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 p-6">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">รูปลักษณ์</h2>

        <div className="flex items-center justify-between">
          <div>
            <p className="font-medium text-gray-900 dark:text-white">โหมดมืด</p>
            <p className="text-sm text-gray-500 dark:text-gray-400">เปลี่ยนธีมเป็นโหมดมืด</p>
          </div>
          <button
            onClick={toggleDarkMode}
            role="switch"
            aria-checked={darkMode}
            aria-label="โหมดมืด"
            className={`w-12 h-6 flex-shrink-0 rounded-full transition-colors ${darkMode ? 'bg-blue-600' : 'bg-gray-300 dark:bg-gray-600'}`}
          >
            <div className={`w-5 h-5 bg-white rounded-full shadow transition-transform ${darkMode ? 'translate-x-6' : 'translate-x-0.5'}`} />
          </button>
        </div>
      </div>

      {/* New: Notification Settings */}
      <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 p-6">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4"><Bell size={20} className="inline" /> การแจ้งเตือนอัพเดทอัตโนมัติ</h2>

        <div className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="font-medium text-gray-900 dark:text-white">แจ้งเตือนอัพเดทนิยาย</p>
              <p className="text-sm text-gray-500 dark:text-gray-400">แจ้งเมื่อนิยายที่ติดตามมีบทใหม่ ขณะเปิด BookReading ค้างไว้ หรือเมื่อกลับมาเปิดอีกครั้ง</p>
            </div>
            <button
              role="switch"
              aria-checked={autoUpdateNotifications}
              aria-label="แจ้งเตือนอัพเดทนิยาย"
              onClick={() => {
                setAutoUpdateNotifications(!autoUpdateNotifications);
                if (!autoUpdateNotifications) askToNotify();
              }}
              className={`w-12 h-6 flex-shrink-0 rounded-full transition-colors ${autoUpdateNotifications ? 'bg-blue-600' : 'bg-gray-300 dark:bg-gray-600'}`}
            >
              <div className={`w-5 h-5 bg-white rounded-full shadow transition-transform ${autoUpdateNotifications ? 'translate-x-6' : 'translate-x-0.5'}`} />
            </button>
          </div>

          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="font-medium text-gray-900 dark:text-white">แจ้งเตือนการอ่านประจำวัน</p>
              <p className="text-sm text-gray-500 dark:text-gray-400">วันละครั้ง เมื่อเปิด BookReading แล้ววันนั้นยังไม่ได้อ่าน</p>
            </div>
            <button
              role="switch"
              aria-checked={dailyReminder}
              aria-label="แจ้งเตือนการอ่านประจำวัน"
              onClick={() => {
                setDailyReminder(!dailyReminder);
                if (!dailyReminder) askToNotify();
              }}
              className={`w-12 h-6 flex-shrink-0 rounded-full transition-colors ${dailyReminder ? 'bg-blue-600' : 'bg-gray-300 dark:bg-gray-600'}`}
            >
              <div className={`w-5 h-5 bg-white rounded-full shadow transition-transform ${dailyReminder ? 'translate-x-6' : 'translate-x-0.5'}`} />
            </button>
          </div>

          <div>
            <label className="block text-sm text-gray-600 dark:text-gray-300 mb-2">
              ให้แอปดูบทใหม่ทุกกี่ชั่วโมง
            </label>
            <select
              aria-label="ให้แอปดูบทใหม่ทุกกี่ชั่วโมง"
              value={updateCheckInterval}
              onChange={(e) => setUpdateCheckInterval(Number(e.target.value))}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg dark:bg-gray-800 dark:text-white"
            >
              <option value={1}>ทุก 1 ชั่วโมง</option>
              <option value={3}>ทุก 3 ชั่วโมง</option>
              <option value={6}>ทุก 6 ชั่วโมง</option>
              <option value={12}>ทุก 12 ชั่วโมง</option>
              <option value={24}>ทุกวัน</option>
            </select>
            <p className="mt-1 text-xs text-gray-600 dark:text-gray-400">ระบบไปดูที่เว็บต้นทางทุก 12 ชั่วโมง บทใหม่จึงอาจมาช้ากว่าต้นทาง</p>
          </div>
        </div>
      </div>

      {/* Data Management */}
      <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 p-6">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">จัดการข้อมูล</h2>

        <div className="space-y-3">
          <button
            onClick={handleClearData}
            className="w-full py-2 border border-orange-300 dark:border-orange-700 text-orange-700 dark:text-orange-400 rounded-lg hover:bg-orange-50 dark:hover:bg-orange-900/20 transition-colors"
          >
            <Trash2 size={16} className="inline" /> ล้างข้อมูลนิยายและคำศัพท์
          </button>
        </div>
      </div>

      {/* Account Actions */}
      <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 p-6">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">บัญชี</h2>

        <div className="space-y-3">
          <button
            onClick={handleLogout}
            className="w-full py-2 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
          >
            🚪 ออกจากระบบ
          </button>
          <button
            onClick={handleDeleteAccount}
            className="w-full py-2 border border-red-300 dark:border-red-700 text-red-600 dark:text-red-400 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
          >
            <XCircle size={16} className="inline" /> ลบบัญชี
          </button>
        </div>
      </div>

      {/* Save Button */}
      <button
        onClick={handleSaveSettings}
        className="w-full py-3 bg-gradient-to-r from-blue-600 to-purple-600 text-white rounded-xl font-semibold hover:opacity-90 transition-opacity"
      >
        <Save size={20} className="inline" /> บันทึกการตั้งค่า
      </button>

      {/* Version */}
      <div className="text-center text-sm text-gray-500 dark:text-gray-400">
        BookReading v1.0.0
      </div>
    </div>
  );
}
