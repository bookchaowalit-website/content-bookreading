import { AI_PROXY_PATH, storyApi, type ChapterStory, type Story } from './api';

/** The story up to the closest chapter before this one, from the server or made on this page. */
export async function storyBefore(
  novelId: string,
  chapterNumber: number,
  made: ChapterStory[],
): Promise<{ story?: Story; warning?: string }> {
  let warning: string | undefined;
  // Without AI_PROXY_PATH there is no backend (scripts/read-local.sh) and so no stored story.
  const stored = AI_PROXY_PATH
    ? await storyApi.before(novelId, chapterNumber).catch(() => {
        warning = 'อ่านบันทึกเรื่องของบทก่อนไม่ได้ สรรพนามและคำเรียกญาติอาจไม่ตรงกับบทก่อน';
        return null;
      })
    : null;
  // The one made on this page is the newer of two for the same chapter.
  const closest = [...(stored ? [stored] : []), ...made]
    .filter(known => known.chapter_number < chapterNumber)
    .reduce<ChapterStory | null>((best, known) => (best && best.chapter_number > known.chapter_number ? best : known), null);
  return { story: closest?.story, warning };
}

/**
 * What to translate a chapter with: its own people, but only the story before it. A retelling of the chapter itself is a
 * second, hasty translation of it, and its mistakes would end up in the real one (story_notes.for_translating does the same).
 */
export const storyForTranslating = (before?: Story, after?: Story): Story | undefined =>
  after ? { people: after.people, so_far: before?.so_far ?? '' } : before;
