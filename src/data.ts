export interface Photo { src: string; caption: string }
export interface Story { was: string; changed: string; photos: Photo[] }
export interface Seat extends Story { id: string; person: string; portrait: string }
export interface Committee extends Seat {
  name: string;
  members: string[];
  /** id вице-президента, который курирует комитет; пусто, если неизвестно */
  vice: string;
}
export interface Term extends Story {
  id: string;
  years: string;
  president: Seat;
  vices: Seat[];
  committees: Committee[];
}
export interface Tree { title: string; terms: Term[] }

export type Entry =
  | { kind: 'term'; id: string; term: Term; node: Term }
  | { kind: 'president'; id: string; term: Term; node: Seat }
  | { kind: 'vice'; id: string; term: Term; node: Seat }
  | { kind: 'committee'; id: string; term: Term; node: Committee };

export interface Role { entry: Entry; person: string; role: string }

export const UNKNOWN = 'Имя пока неизвестно';

export async function load(): Promise<Tree> {
  const tree: Tree = import.meta.env.DEV
    ? await fetch('/api/tree').then((r) => r.json())
    : ((await import('../content/tree.json')).default as Tree);
  sortTerms(tree);
  return tree;
}

/** Новые созывы сверху, как крона; самые ранние у корней. */
export function sortTerms(tree: Tree) {
  tree.terms.sort((a, b) => b.years.localeCompare(a.years, 'ru', { numeric: true }));
}

export function entries(tree: Tree): Entry[] {
  return tree.terms.flatMap((term): Entry[] => [
    { kind: 'term', id: term.id, term, node: term },
    { kind: 'president', id: term.president.id, term, node: term.president },
    ...term.vices.map((node): Entry => ({ kind: 'vice', id: node.id, term, node })),
    ...term.committees.map((node): Entry => ({ kind: 'committee', id: node.id, term, node })),
  ]);
}

export const same = (a: string, b: string) => norm(a) === norm(b);
export const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLocaleLowerCase('ru').replace(/ё/g, 'е');

export function roles(tree: Tree): Role[] {
  return entries(tree).flatMap((entry): Role[] => {
    if (entry.kind === 'term') return [];
    if (entry.kind === 'president') return [{ entry, person: entry.node.person, role: 'Президент' }];
    if (entry.kind === 'vice') return [{ entry, person: entry.node.person, role: 'Вице-президент' }];
    const name = entry.node.name || 'Комитет';
    return [
      { entry, person: entry.node.person, role: `${name}, глава` },
      ...entry.node.members.map((person) => ({ entry, person, role: `${name}, участник` })),
    ];
  }).filter((r) => r.person.trim());
}

export function portraitOf(tree: Tree, person: string): string {
  if (!person.trim()) return '';
  for (const e of entries(tree)) {
    if (e.kind !== 'term' && e.node.portrait && same(e.node.person, person)) return e.node.portrait;
  }
  return '';
}

export function initials(person: string) {
  const parts = person.trim().split(/\s+/).filter(Boolean);
  return parts.slice(0, 2).map((p) => p[0].toLocaleUpperCase('ru')).join('') || '?';
}

/** Корни тёплые, крона холодная: цвет показывает, насколько созыв давний. */
export function hue(tree: Tree, term: Term) {
  const n = tree.terms.length;
  const age = n < 2 ? 0 : tree.terms.indexOf(term) / (n - 1);
  return Math.round(225 - age * 175);
}

export function plural(n: number, one: string, few: string, many: string) {
  const d = n % 10, h = n % 100;
  const word = d === 1 && h !== 11 ? one : d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many;
  return `${n} ${word}`;
}

const uid = () => Math.random().toString(36).slice(2, 8);
const story = (): Story => ({ was: '', changed: '', photos: [] });
export const newSeat = (): Seat => ({ id: uid(), person: '', portrait: '', ...story() });
export const newCommittee = (): Committee => ({ ...newSeat(), name: '', members: [], vice: '' });
export const newTerm = (start: number): Term => ({
  id: uid(), years: `${start}–${start + 1}`, ...story(), president: newSeat(), vices: [], committees: [],
});
export const startYear = (term?: Term) => Number(term?.years.match(/\d{4}/)?.[0]) || new Date().getFullYear();
