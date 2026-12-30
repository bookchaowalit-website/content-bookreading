import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), delete: vi.fn(), error: vi.fn(), success: vi.fn() }));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/lib/api', () => ({ AI_PROXY_PATH: '/api/ai', apiClient: mocks, authApi: {}, libraryApi: {} }));
vi.mock('@/providers/ThemeProvider', () => ({ useTheme: () => ({ darkMode: false, toggleDarkMode: vi.fn() }) }));
vi.mock('@/providers/ToastProvider', () => ({ useToast: () => ({ success: mocks.success, error: mocks.error, warning: vi.fn(), info: vi.fn() }) }));

import SettingsPage from '../page';

const store = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
    clear: () => store.clear(),
  },
});

const settings = () => JSON.parse(store.get('appSettings') ?? '{}');
const account = (...providers: string[]) =>
  mocks.get.mockResolvedValue({ data: { data: providers.map(provider => ({ provider, key_prefix: 'example' })) } });
const save = () => fireEvent.click(screen.getByRole('button', { name: /บันทึกการตั้งค่า/ }));

describe('AI keys in settings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    store.clear();
    mocks.post.mockResolvedValue({});
    mocks.delete.mockResolvedValue({});
  });
  afterEach(cleanup);

  it('moves a key from this browser to the account when asked', async () => {
    account();
    store.set('appSettings', JSON.stringify({ openaiApiKey: 'kept-here-before', fontSize: 'large' }));
    render(<SettingsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'ย้ายคีย์ OpenAI เข้าบัญชีนี้' }));
    await screen.findByText('✓ เก็บในบัญชีแล้ว');
    expect(mocks.post).toHaveBeenCalledExactlyOnceWith('/api/settings/api-keys', { provider: 'openai', api_key: 'kept-here-before' });
    expect(settings()).toMatchObject({ fontSize: 'large' });
    expect(store.get('appSettings')).not.toContain('kept-here-before');
    expect(screen.queryByDisplayValue('kept-here-before')).toBeNull();
  });

  it('keeps it in this browser when the account did not take it', async () => {
    account();
    mocks.post.mockRejectedValue({ response: { status: 500 } });
    store.set('appSettings', JSON.stringify({ openaiApiKey: 'kept-here-before' }));
    render(<SettingsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'ย้ายคีย์ OpenAI เข้าบัญชีนี้' }));
    await waitFor(() => expect(mocks.error).toHaveBeenCalled());
    expect(settings().openaiApiKey).toBe('kept-here-before');
    expect(mocks.success).not.toHaveBeenCalled();
  });

  it('leaves it alone when other settings are saved: it may be another reader\'s', async () => {
    account();
    store.set('appSettings', JSON.stringify({ openaiApiKey: 'kept-here-before' }));
    render(<SettingsPage />);
    await screen.findByText(/อยู่ในเครื่องนี้เท่านั้น/);
    save();
    await waitFor(() => expect(mocks.success).toHaveBeenCalled());
    expect(mocks.post).not.toHaveBeenCalled();
    expect(settings().openaiApiKey).toBe('kept-here-before');
  });

  it('never puts an old key over the one in the account', async () => {
    account('openai');
    store.set('appSettings', JSON.stringify({ openaiApiKey: 'older' }));
    render(<SettingsPage />);
    await screen.findByText('✓ เก็บในบัญชีแล้ว');
    save();
    await waitFor(() => expect(mocks.success).toHaveBeenCalled());
    expect(mocks.post).not.toHaveBeenCalled();
  });

  it('removes a key from the account', async () => {
    account('openai');
    vi.stubGlobal('confirm', () => true);
    render(<SettingsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'ลบคีย์ OpenAI' }));
    await waitFor(() => expect(screen.queryByText('✓ เก็บในบัญชีแล้ว')).toBeNull());
    expect(mocks.delete).toHaveBeenCalledWith('/api/settings/api-keys', { params: { provider: 'openai' } });
  });
});
