import { beforeEach, describe, expect, it, vi } from 'vitest';

const client = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), delete: vi.fn() }));
vi.mock('../api', () => ({ AI_PROXY_PATH: '/api/ai', apiClient: client }));

import { browserKeys, forgetBrowserKey, usableKeys } from '../aiKeys';

const store = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    clear: () => store.clear(),
  },
});

const account = (...providers: string[]) =>
  client.get.mockResolvedValue({ data: { data: providers.length ? providers.map(provider => ({ provider, key_prefix: 'example' })) : null } });
const inBrowser = (settings: object) => localStorage.setItem('appSettings', JSON.stringify(settings));

describe('AI keys', () => {
  beforeEach(() => localStorage.clear());

  it('has none for a new reader', async () => {
    account();
    expect(await usableKeys()).toEqual({ openai: false, gemini: false, own: {} });
  });

  it('uses the key of the account without having it', async () => {
    account('openai');
    expect(await usableKeys()).toEqual({ openai: true, gemini: false, own: {} });
  });

  it('sends a key only this browser has, but not one the account has too', async () => {
    account('openai');
    inBrowser({ openaiApiKey: 'old', geminiApiKey: 'here' });
    expect(await usableKeys()).toEqual({ openai: true, gemini: true, own: { geminiApiKey: 'here' } });
  });

  it('does not take a failed answer for no key', async () => {
    client.get.mockRejectedValue(new Error('offline'));
    await expect(usableKeys()).rejects.toThrow('offline');
  });

  it('forgets one key and leaves the other settings', () => {
    inBrowser({ fontSize: 'large', openaiApiKey: 'a', geminiApiKey: 'b' });
    forgetBrowserKey('openai');
    expect(JSON.parse(localStorage.getItem('appSettings')!)).toEqual({ fontSize: 'large', geminiApiKey: 'b' });
    localStorage.setItem('appSettings', 'broken');
    expect(browserKeys()).toEqual({});
  });
});
