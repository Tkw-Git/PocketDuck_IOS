// Month names in English and Malay, full and short, used by the importer and the bill finder.
const FULL: [string, number][] = [
  ['january', 1], ['february', 2], ['march', 3], ['april', 4], ['may', 5], ['june', 6],
  ['july', 7], ['august', 8], ['september', 9], ['october', 10], ['november', 11], ['december', 12],
  ['januari', 1], ['februari', 2], ['mac', 3], ['mei', 5], ['jun', 6], ['julai', 7],
  ['ogos', 8], ['oktober', 10], ['disember', 12],
];
const SHORT: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, mac: 3, apr: 4, may: 5, mei: 5, jun: 6, jul: 7, aug: 8, ogo: 8, ogs: 8,
  sep: 9, sept: 9, oct: 10, okt: 10, nov: 11, dec: 12, dis: 12,
};
const BY_NAME: Record<string, number> = { ...SHORT, ...Object.fromEntries(FULL) };

/**
 * 1–12 for "Nov", "November", "Mac", "Ogos", "Disember"… or null.
 * `loose` also accepts cut-off names ("Novem", "Disem") but not other words that merely start like a month ("Marie").
 */
export function monthNumber(word: string, loose = false): number | null {
  const w = word.toLowerCase().replace(/\.$/, '');
  if (BY_NAME[w]) return BY_NAME[w];
  if (loose && w.length > 3) return FULL.find(([name]) => name.startsWith(w))?.[1] ?? null;
  return null;
}
