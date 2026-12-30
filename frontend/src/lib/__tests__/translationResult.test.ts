import { describe, expect, it } from 'vitest';
import { fallbackWarning, providerWithKey, toTranslationStats } from '../translationResult';

const report = { model_used: 'model-a', tokens_used: 12, quality_score: 100, grade: 'A', issues: [], total_chunks: 3, fallback_chunks: 0 };

describe('toTranslationStats', () => {
  it('shows the grade the service gave', () => {
    expect(toTranslationStats(report)).toEqual({
      model: 'model-a',
      tokens: 12,
      quality: { grade: 'A', score: 100 },
      warnings: [],
    });
    expect(toTranslationStats({ ...report, quality_score: 0, grade: 'D' }).quality).toEqual({ grade: 'D', score: 0 });
  });

  it('never invents a grade', () => {
    expect(toTranslationStats({ model_used: 'google-translate', tokens_used: 0, grade: null, quality_score: null }).quality).toBeUndefined();
    expect(toTranslationStats({ model_used: 'm', tokens_used: 0, quality_score: 0.9 }).quality).toBeUndefined();
  });

  it('puts the fallback before the issues found', () => {
    const { warnings } = toTranslationStats({ ...report, fallback_chunks: 1, fallback_reason: 'RATE_LIMITED', issues: ['x'] });
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain('Google Translate แทน 1 จาก 3 ช่วง');
    expect(warnings[1]).toBe('x');
  });
});

describe('fallbackWarning', () => {
  it('says when the whole chapter came from Google Translate, and why', () => {
    const text = fallbackWarning({ ...report, fallback_chunks: 3, fallback_reason: 'API_KEY_INVALID' });
    expect(text).toContain('แทนทั้งบท');
    expect(text).toContain('API Key');
  });

  it('is silent when the model did all of it', () => {
    expect(fallbackWarning(report)).toBeNull();
    expect(fallbackWarning({ model_used: 'm', tokens_used: 0 })).toBeNull();
  });
});

describe('providerWithKey', () => {
  it('uses the provider that has a key', () => {
    expect(providerWithKey('openai', { openai: false, gemini: true })).toBe('gemini');
    expect(providerWithKey('gemini', { openai: true, gemini: false })).toBe('openai');
    expect(providerWithKey('openai', { openai: true, gemini: true })).toBe('openai');
    expect(providerWithKey('openai', { openai: false, gemini: false })).toBe('openai');
  });
});
