/**
 * Test setup file for vitest.
 */
import '@testing-library/jest-dom/vitest';

// jsdom has no layout, so it cannot scroll; the reading room does.
window.scrollBy = () => {};

// Newer Node versions have a localStorage of their own that is undefined without a file, and hides the one of jsdom.
if (!globalThis.localStorage) {
  const items = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, String(value)),
      removeItem: (key: string) => void items.delete(key),
      clear: () => items.clear(),
      key: (index: number) => [...items.keys()][index] ?? null,
      get length() {
        return items.size;
      },
    },
  });
}
