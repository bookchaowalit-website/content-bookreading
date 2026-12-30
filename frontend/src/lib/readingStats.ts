/** Page/chapter number typed into a jump box: a whole number in 1..max, else null. */
export function parsePageJump(raw: string, max: number): number | null {
  const text = raw.trim();
  if (!/^\d+$/.test(text)) return null;
  const n = Number(text);
  return n >= 1 && n <= max ? n : null;
}
