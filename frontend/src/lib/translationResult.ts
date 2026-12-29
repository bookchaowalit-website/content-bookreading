import { translationErrors } from './translationErrors';

// The server picks the model (ai-service/llm_models.py); the reader only picks the provider.
export type AIProvider = 'openai' | 'gemini';

// The fields of a /translate/agentic answer that say how it was made and what the checks found.
export interface AgenticReport {
  model_used: string;
  tokens_used: number;
  quality_score?: number | null; // 0-100
  grade?: string | null;
  issues?: string[];
  total_chunks?: number;
  fallback_chunks?: number;
  fallback_reason?: string | null;
}

export interface TranslationStats {
  model: string;
  tokens: number;
  quality?: { grade: string; score: number };
  warnings: string[];
}

// What Google Translate did because the AI model failed, or null when the model did all of it.
export function fallbackWarning(report: AgenticReport): string | null {
  const failed = report.fallback_chunks ?? 0;
  if (failed === 0) return null;
  const total = report.total_chunks ?? failed;
  const part = failed >= total ? 'ทั้งบท' : `${failed} จาก ${total} ช่วง`;
  const reason = translationErrors[report.fallback_reason ?? '']?.message;
  return `AI แปลไม่สำเร็จ จึงใช้ Google Translate แทน${part === 'ทั้งบท' ? '' : ' '}${part}${reason ? ` (${reason})` : ''}`;
}

// The checks found that text is probably missing: any other single fault still leaves a grade of C or better.
export function isIncomplete(report: AgenticReport): boolean {
  return report.grade === 'D';
}

export function toTranslationStats(report: AgenticReport): TranslationStats {
  const fallback = fallbackWarning(report);
  return {
    model: report.model_used,
    tokens: report.tokens_used,
    // No grade is shown when the service did not check the text.
    quality:
      report.grade && typeof report.quality_score === 'number'
        ? { grade: report.grade, score: Math.round(report.quality_score) }
        : undefined,
    warnings: [...(fallback ? [fallback] : []), ...(report.issues ?? [])],
  };
}

// The chosen provider, or the other one when only that one has a key.
export function providerWithKey(
  chosen: AIProvider,
  keys: { openaiApiKey?: string; geminiApiKey?: string },
): AIProvider {
  if (chosen === 'openai' && !keys.openaiApiKey && keys.geminiApiKey) return 'gemini';
  if (chosen === 'gemini' && !keys.geminiApiKey && keys.openaiApiKey) return 'openai';
  return chosen;
}
