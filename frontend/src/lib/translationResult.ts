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
  incomplete?: boolean; // part of the source is probably missing
  unpolished?: boolean; // the second pass failed for some part
  total_chunks?: number;
  fallback_chunks?: number;
  fallback_reason?: string | null;
}

// Only the report: the service answers with the text and the terms as well. `glossary` is what preparing the names took.
export function toReport(answer: AgenticReport, glossary: { tokens: number; warnings: string[] } = { tokens: 0, warnings: [] }): AgenticReport {
  return {
    model_used: answer.model_used,
    tokens_used: answer.tokens_used + glossary.tokens,
    quality_score: answer.quality_score,
    grade: answer.grade,
    issues: [...(answer.issues ?? []), ...glossary.warnings],
    incomplete: answer.incomplete,
    unpolished: answer.unpolished,
    total_chunks: answer.total_chunks,
    fallback_chunks: answer.fallback_chunks,
    fallback_reason: answer.fallback_reason,
  };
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
