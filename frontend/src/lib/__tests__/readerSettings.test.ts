import { afterEach, expect, it } from 'vitest';
import { keepReaderSettings, openingView, preferredProvider, readerSettings, translatesOnOpen } from '../readerSettings';

const app = (settings: object) => localStorage.setItem('appSettings', JSON.stringify(settings));
afterEach(() => localStorage.clear());

it('uses the size of the settings page, until the reading room changes it', () => {
  expect(readerSettings().fontSize).toBe('medium');
  app({ defaultFontSize: 'xlarge' });
  expect(readerSettings().fontSize).toBe('xlarge');
  keepReaderSettings({ ...readerSettings(), fontSize: 'small', lineSpacing: 'loose' });
  expect(readerSettings()).toMatchObject({ fontSize: 'small', lineSpacing: 'loose' });
  app({ defaultFontSize: 'large' }); // Chosen again later
  expect(readerSettings()).toMatchObject({ fontSize: 'large', lineSpacing: 'loose' });
});

it('keeps the size of a reader who never chose a default', () => {
  localStorage.setItem('readerSettings', JSON.stringify({ fontSize: 'large' })); // From before
  app({ defaultFontSize: 'medium' });
  expect(readerSettings().fontSize).toBe('large');
  app({ defaultFontSize: 'xlarge' });
  expect(readerSettings().fontSize).toBe('xlarge');
});

it('opens a chapter with the chosen view, and one without a translation with the original', () => {
  expect(openingView(true)).toBe('translated');
  app({ defaultViewMode: 'sideBySide' });
  expect(openingView(true)).toBe('sideBySide');
  expect(openingView(false)).toBe('original');
});

it('never translates by itself for a reader who did not turn that on', () => {
  expect(translatesOnOpen()).toBe(false);
  app({ autoTranslate: true }); // Was saved for everyone when it did nothing
  expect(translatesOnOpen()).toBe(false);
  app({ autoTranslateOnOpen: true });
  expect(translatesOnOpen()).toBe(true);
});

it('knows the provider of the settings page', () => {
  expect(preferredProvider()).toBeUndefined();
  app({ translationProvider: 'google' });
  expect(preferredProvider()).toBeUndefined();
  app({ translationProvider: 'gemini' });
  expect(preferredProvider()).toBe('gemini');
});

it('survives broken settings', () => {
  localStorage.setItem('appSettings', '{');
  localStorage.setItem('readerSettings', '{');
  expect(readerSettings()).toEqual({ fontSize: 'medium', fontFamily: 'sarabun', lineSpacing: 'normal', textWidth: 768 });
});
