/** Search over everything that has a page (RAT-9). */

export interface SearchEntry {
  /** Shown and searched first. */
  name: string;
  /** Further things to find it by: addresses, MAC addresses, hostnames, serial numbers. */
  terms: readonly string[];
}

const plain = (text: string) => text.toLowerCase();
/** MAC addresses are found however they are written. */
const hex = (text: string) => text.toLowerCase().replace(/[:\-.\s]/g, "");

/** The matching entries, best first: name starts with it, name contains it, a term contains it. */
export function searchEntries<T extends SearchEntry>(entries: readonly T[], query: string): T[] {
  const needle = plain(query.trim());
  const byName = [...entries].sort((a, b) => a.name.localeCompare(b.name));
  if (!needle) return byName;
  const macNeedle = /^[0-9a-f:\-.\s]{4,}$/.test(needle) ? hex(needle) : null;
  const rank = (entry: T) => {
    const name = plain(entry.name);
    if (name.startsWith(needle)) return 0;
    if (name.includes(needle)) return 1;
    const found = entry.terms.some((term) => {
      if (plain(term).includes(needle)) return true;
      return macNeedle !== null && /^([0-9a-f]{2}:){5}/.test(term) && hex(term).includes(macNeedle);
    });
    return found ? 2 : null;
  };
  return byName
    .flatMap((entry) => {
      const value = rank(entry);
      return value === null ? [] : [{ entry, value }];
    })
    .sort((a, b) => a.value - b.value)
    .map(({ entry }) => entry);
}

/** Whether a text contains every word that was typed, in any order. */
export function matchesWords(query: string, text: string): boolean {
  const searched = plain(text);
  return plain(query)
    .split(/\s+/)
    .every((word) => searched.includes(word));
}
