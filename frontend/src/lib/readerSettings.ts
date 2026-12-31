export type ViewMode = 'original' | 'translated' | 'sideBySide';
export type FontSize = 'small' | 'medium' | 'large' | 'xlarge';
export type FontFamily = 'sarabun' | 'noto' | 'inter' | 'system';
export type LineSpacing = 'tight' | 'normal' | 'relaxed' | 'loose';

export interface ReaderSettings {
  fontSize: FontSize;
  fontFamily: FontFamily;
  lineSpacing: LineSpacing;
  textWidth: number;
}

const read = (key: string): Record<string, unknown> | undefined => {
  try {
    const value = JSON.parse(localStorage.getItem(key) || 'null');
    return value && typeof value === 'object' ? value : undefined;
  } catch {
    return undefined;
  }
};

/** What the settings page saved. */
export const appSettings = () => read('appSettings') ?? {};

/**
 * How the text looks: as the reader left the reading room. The size chosen on the settings page counts once each time
 * it changes; after that the reading room has the last word.
 */
export function readerSettings(): ReaderSettings {
  const here = read('readerSettings');
  const wanted = appSettings().defaultFontSize as FontSize | undefined;
  // Settings from before this note was kept: 'medium' was the unchanged default
  const applied = here ? here.defaultFontSize ?? 'medium' : undefined;
  return {
    fontSize: (wanted && wanted !== applied ? wanted : (here?.fontSize as FontSize)) || 'medium',
    fontFamily: (here?.fontFamily as FontFamily) || 'sarabun',
    lineSpacing: (here?.lineSpacing as LineSpacing) || 'normal',
    textWidth: (here?.textWidth as number) || 768,
  };
}

export function keepReaderSettings(settings: ReaderSettings): void {
  try {
    localStorage.setItem('readerSettings', JSON.stringify({ ...settings, defaultFontSize: appSettings().defaultFontSize }));
  } catch {
    // No room: they hold until the page is closed
  }
}

/** The view a chapter opens with. One without a translation can only show the original. */
export function openingView(translated: boolean): ViewMode {
  return translated ? (appSettings().defaultViewMode as ViewMode) || 'translated' : 'original';
}

/** Off until the reader turns it on: a translation uses the quota of their own AI key. */
export const translatesOnOpen = () => appSettings().autoTranslateOnOpen === true;

/** The AI provider of the settings page. Google Translate is no AI provider: it does the work when there is no key. */
export function preferredProvider(): 'openai' | 'gemini' | undefined {
  const provider = appSettings().translationProvider;
  return provider === 'openai' || provider === 'gemini' ? provider : undefined;
}
