import { beforeEach, expect, it, vi } from 'vitest';

const add = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', () => ({ libraryApi: { add } }));

import { uploadOldLibrary } from '../oldLibrary';

const store = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) },
});

beforeEach(() => {
  store.clear();
  add.mockReset().mockResolvedValue(undefined);
});

it('brings the old list over once', async () => {
  store.set('novelLibrary', JSON.stringify([{ id: 'a', title: 'เรื่อง', author: 'Unknown Author', chapterNumber: 3 }, { title: 'no id' }]));
  await uploadOldLibrary();
  await uploadOldLibrary();
  expect(add.mock.calls).toEqual([[{ novel_id: 'a', title: 'เรื่อง', author: '', chapter_number: 3 }]]);
});

it('tries again after a failure, and does not stop at one the server refuses', async () => {
  store.set('novelLibrary', JSON.stringify([{ id: 'a' }, { id: 'b' }]));
  add.mockRejectedValueOnce(new Error('offline'));
  await expect(uploadOldLibrary()).rejects.toThrow('offline');
  add.mockClear();
  add.mockRejectedValueOnce({ response: { status: 400 } });
  await uploadOldLibrary();
  expect(add).toHaveBeenCalledTimes(2);
});

it('is not stopped by a list it cannot read', async () => {
  store.set('novelLibrary', '{broken');
  await uploadOldLibrary();
  expect(add).not.toHaveBeenCalled();
});
