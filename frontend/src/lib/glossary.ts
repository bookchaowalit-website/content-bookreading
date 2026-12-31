import { AI_PROXY_PATH, aiApi, novelTermsApi, type GlossaryTerm, type Story, type Terminology } from './api';
import type { AIProvider } from './translationResult';

export const TERM_TYPES: { value: string; label: string }[] = [
  { value: 'character', label: 'ตัวละคร' },
  { value: 'location', label: 'สถานที่' },
  { value: 'organization', label: 'สำนัก/องค์กร' },
  { value: 'item', label: 'สิ่งของ' },
  { value: 'technique', label: 'วิชา' },
  { value: 'other', label: 'อื่นๆ' },
];

export const termTypeLabel = (type: string) => TERM_TYPES.find(t => t.value === type)?.label ?? 'อื่นๆ';

const toGlossaryTerm = (term: Terminology): GlossaryTerm => ({
  original: term.original_term,
  translation: term.translation,
  type: term.term_type,
  description: term.description,
  suggested: term.is_auto_generated,
});

// Later terms win.
function merge(...lists: GlossaryTerm[][]): GlossaryTerm[] {
  return [...new Map(lists.flat().map(term => [term.original, term])).values()];
}

export interface ChapterGlossary {
  terms: GlossaryTerm[]; // those that occur in the chapter
  found: GlossaryTerm[]; // those the novel's stored glossary does not have
  story?: Story; // the story with this chapter added; undefined when the AI could not add it
  tokens: number;
  warnings: string[];
}

/**
 * The glossary to translate one chapter with: what the novel has, plus the new names of this chapter.
 * New names are agreed on before the translation, because the parts of a chapter are translated side by side.
 */
export async function chapterGlossary(options: {
  text: string;
  novelId: string;
  canSave: boolean; // an admin, and the novel is in the shared catalog
  found: GlossaryTerm[]; // names found earlier on this page, by someone who cannot store them
  storyBefore?: Story;
  ai?: { provider: AIProvider; openaiApiKey?: string; geminiApiKey?: string };
}): Promise<ChapterGlossary> {
  const { text, novelId, ai } = options;
  // Without AI_PROXY_PATH there is no backend (scripts/read-local.sh) and so no stored glossary.
  // Without the stored names a chapter would get other ones, so a failure here stops the translation.
  const stored = AI_PROXY_PATH ? (await novelTermsApi.list(novelId)).map(toGlossaryTerm) : [];
  const terms = merge(options.found, stored);
  // A long novel has thousands of terms; all of them would be too much for one request.
  // Only letters count: the page may have invisible characters or line breaks inside a name.
  const letters = (value: string) => value.replace(/[^\p{L}\p{N}]/gu, '');
  const chapter = letters(text);
  const inText = (names: GlossaryTerm[]) => names.filter(term => chapter.includes(letters(term.original)));
  const missing = (names: GlossaryTerm[]) => names.filter(name => !stored.some(term => term.original === name.original));
  if (!ai) return { terms: inText(terms), found: missing(options.found), tokens: 0, warnings: [] };

  // The names of this chapter, and enough others to show the model how this novel spells them.
  const known = merge(inText(terms), terms).slice(0, 500).map(({ original, translation, suggested }) => ({ original, translation, suggested }));
  const asked = { novelId, story: options.storyBefore, ...ai };
  const [answer, told] = await Promise.all([
    aiApi.findNames(text, known, asked).catch(() => null),
    aiApi.updateStory(text, known, asked).catch(() => null),
  ]);
  const story = told?.story ?? undefined;
  const tokens = (answer?.tokens_used ?? 0) + (told?.tokens_used ?? 0);
  const warnings: string[] = [];
  if (!story) warnings.push('จดบันทึกเรื่องของบทนี้ไม่สำเร็จ สรรพนามและคำเรียกญาติอาจไม่ตรงกับเรื่อง');
  if (!answer || answer.failed_reason) {
    warnings.push('หาชื่อใหม่ในบทนี้ไม่สำเร็จ ชื่อที่ยังไม่อยู่ในคลังคำอาจสะกดไม่ตรงกับบทอื่น');
  }
  const found = missing(merge(answer?.names ?? [], options.found));
  const all = merge(found, stored);
  if (!found.length || !options.canSave) return { terms: inText(all), found, story, tokens, warnings };
  // Someone may have stored one of these names meanwhile; the answer has the spelling that counts. A failure stops the
  // translation: a chapter saved for everyone must not have names the glossary does not know.
  const saved = (await novelTermsApi.save(novelId, found, true)).map(toGlossaryTerm);
  return { terms: inText(merge(all, saved)), found: [], story, tokens, warnings };
}
