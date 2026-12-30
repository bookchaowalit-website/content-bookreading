import { beforeEach, describe, expect, it, vi } from 'vitest';

const post = vi.fn();
vi.mock('@/lib/api', () => ({ apiClient: { post: (...args: unknown[]) => post(...args) } }));

const kept = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => kept.set(key, value),
    removeItem: (key: string) => kept.delete(key),
    clear: () => kept.clear(),
  },
  configurable: true,
});

import { currentUserId, signOut } from '../session';

describe('session', () => {
  beforeEach(() => {
    localStorage.clear();
    post.mockReset();
  });

  it('knows the reader from what sign-in stores', () => {
    expect(currentUserId()).toBeUndefined();
    localStorage.setItem('user', JSON.stringify({ id: 'u1', name: 'A' }));
    expect(currentUserId()).toBe('u1');
    localStorage.setItem('user', 'not json');
    expect(currentUserId()).toBeUndefined();
  });

  it('ends the session on the server and forgets the reader, but keeps the settings', async () => {
    localStorage.setItem('user', '{"id":"u1"}');
    localStorage.setItem('isLoggedIn', 'true');
    localStorage.setItem('appSettings', '{}');
    post.mockResolvedValue({});
    await signOut();
    expect(post).toHaveBeenCalledWith('/api/auth/logout');
    expect(localStorage.getItem('user')).toBeNull();
    expect(localStorage.getItem('isLoggedIn')).toBeNull();
    expect(localStorage.getItem('appSettings')).toBe('{}');
  });

  it('forgets the reader even when the server does not answer', async () => {
    localStorage.setItem('user', '{"id":"u1"}');
    post.mockRejectedValue(new Error('offline'));
    await expect(signOut()).rejects.toThrow('offline');
    expect(localStorage.getItem('user')).toBeNull();
  });
});
