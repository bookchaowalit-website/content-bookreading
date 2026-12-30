/** "120 / 130", or with gaps in the chapter numbers "120 (ลำดับ 70 / 100)". */
export function chapterPlace(number: number, place: number, total: number): string {
  return number === place ? `${number} / ${total}` : `${number} (ลำดับ ${place} / ${total})`;
}

/** Page/chapter number typed into a jump box: a whole number in 1..max, else null. */
export function parsePageJump(raw: string, max: number): number | null {
  const text = raw.trim();
  if (!/^\d+$/.test(text)) return null;
  const n = Number(text);
  return n >= 1 && n <= max ? n : null;
}
