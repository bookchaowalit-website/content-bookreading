import { AI_PROXY_PATH, apiClient } from './api';
import type { AIProvider } from './translationResult';

/** Keys still in this browser: from before they were kept in the account, or for a local site without a backend. */
export interface BrowserKeys {
  openaiApiKey?: string;
  geminiApiKey?: string;
}

/** False on a local site without a backend, where keys stay in the browser. */
export const HAS_ACCOUNT_KEYS = Boolean(AI_PROXY_PATH);

const FIELD = { openai: 'openaiApiKey', gemini: 'geminiApiKey' } as const;

export function browserKeys(): BrowserKeys {
  try {
    const settings = JSON.parse(localStorage.getItem('appSettings') || '{}') ?? {};
    return { openaiApiKey: settings.openaiApiKey || undefined, geminiApiKey: settings.geminiApiKey || undefined };
  } catch {
    return {};
  }
}

export function setBrowserKey(provider: AIProvider, key?: string): void {
  const settings = JSON.parse(localStorage.getItem('appSettings') || '{}');
  settings[FIELD[provider]] = key; // undefined takes it out
  localStorage.setItem('appSettings', JSON.stringify(settings));
}

/** The keys kept, encrypted, in the reader's account. Only the first characters ever come back. */
export const accountKeysApi = {
  async list(): Promise<Partial<Record<AIProvider, string>>> {
    if (!HAS_ACCOUNT_KEYS) return {}; // no backend
    const { data } = await apiClient.get('/api/settings/api-keys');
    return Object.fromEntries((data.data ?? []).map((k: { provider: string; key_prefix: string }) => [k.provider, k.key_prefix]));
  },
  /** Keeps a key in the account; the same key is then taken out of this browser. Another one may be someone else's. */
  async save(provider: AIProvider, key: string): Promise<void> {
    if (!HAS_ACCOUNT_KEYS) return setBrowserKey(provider, key);
    await apiClient.post('/api/settings/api-keys', { provider, api_key: key });
    if (browserKeys()[FIELD[provider]] === key) setBrowserKey(provider);
  },
  async remove(provider: AIProvider): Promise<void> {
    await apiClient.delete('/api/settings/api-keys', { params: { provider } });
  },
};

export interface UsableKeys {
  openai: boolean;
  gemini: boolean;
  /** To send along: the backend adds the account's keys itself. */
  own: BrowserKeys;
}

/** Which providers can translate now. Throws when the account cannot be asked, so "no key" is never a guess. */
export async function usableKeys(): Promise<UsableKeys> {
  const account = await accountKeysApi.list();
  const browser = browserKeys();
  const own = {
    openaiApiKey: account.openai ? undefined : browser.openaiApiKey,
    geminiApiKey: account.gemini ? undefined : browser.geminiApiKey,
  };
  return { openai: Boolean(account.openai || own.openaiApiKey), gemini: Boolean(account.gemini || own.geminiApiKey), own };
}
