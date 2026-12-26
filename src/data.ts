export interface Photo { src: string; caption: string }
export interface Story { was: string; changed: string; photos: Photo[] }
export type LinkKind = 'telegram' | 'instagram' | 'linkedin';
export type Links = Partial<Record<LinkKind, string>>;
export interface Person {
  person: string;
  portrait: string;
  links: Links;
  /** Должность главы, если она называется иначе, например «Староста курса» */
  post?: string;
}
export interface Seat extends Story, Person { id: string }
export interface Vice extends Seat {
  /** Направление, например «Социальная деятельность»; пусто, если неизвестно */
  area: string;
}
export interface Committee extends Story {
  id: string;
  name: string;
  heads: Person[];
  members: Person[];
  /** Направление: по нему комитет встаёт под своих вице-президентов; пусто, если неизвестно */
  area: string;
}
export interface Term extends Story {
  id: string;
  years: string;
  president: Seat;
  /** Помощники президента */
  secretaries: Seat[];
  vices: Vice[];
  committees: Committee[];
}
export interface Tree { title: string; terms: Term[] }

export type Entry =
  | { kind: 'term'; id: string; term: Term; node: Term }
  | { kind: 'president'; id: string; term: Term; node: Seat }
  | { kind: 'secretary'; id: string; term: Term; node: Seat }
  | { kind: 'vice'; id: string; term: Term; node: Vice }
  | { kind: 'committee'; id: string; term: Term; node: Committee };

export interface Role { entry: Entry; person: string; role: string; key: string }

export const UNKNOWN = 'Имя пока неизвестно';

export async function load(): Promise<Tree> {
  const tree: Tree = import.meta.env.DEV
    ? await fetch('/api/tree').then((r) => r.json())
    : ((await import('../content/tree.json')).default as Tree);
  for (const term of tree.terms) term.secretaries ??= [];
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
    ...term.secretaries.map((node): Entry => ({ kind: 'secretary', id: node.id, term, node })),
    ...term.vices.map((node): Entry => ({ kind: 'vice', id: node.id, term, node })),
    ...term.committees.map((node): Entry => ({ kind: 'committee', id: node.id, term, node })),
  ]);
}

export const same = (a: string, b: string) => norm(a) === norm(b);
export const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLocaleLowerCase('ru').replace(/ё/g, 'е');

/**
 * Ключ человека. По имени и фамилии он один во всех созывах; одно имя без фамилии
 * действует только внутри своей карточки, чтобы не склеивать тёзок.
 */
export const keyOf = (person: string, entryId: string) => {
  const name = norm(person);
  return !name || name.includes(' ') ? name : `${name}@${entryId}`;
};

export const vicesOf = (term: Term, area: string) => (area.trim() ? term.vices.filter((v) => same(v.area, area)) : []);
export const committeesOf = (term: Term, area: string) => (area.trim() ? term.committees.filter((c) => same(c.area, area)) : []);

export function roles(tree: Tree): Role[] {
  return entries(tree).flatMap((entry): Omit<Role, 'key'>[] => {
    if (entry.kind === 'term') return [];
    if (entry.kind === 'president') return [{ entry, person: entry.node.person, role: 'Президент' }];
    if (entry.kind === 'secretary') return [{ entry, person: entry.node.person, role: 'Секретарь, помощник президента' }];
    if (entry.kind === 'vice') return [{ entry, person: entry.node.person, role: entry.node.area.trim() ? `Вице-президент, ${lower(entry.node.area.trim())}` : 'Вице-президент' }];
    const name = entry.node.name || 'Комитет';
    return [
      ...entry.node.heads.map(({ person, post }) => ({ entry, person, role: `${name}, ${post?.trim() ? lower(post.trim()) : 'глава'}` })),
      ...entry.node.members.map(({ person }) => ({ entry, person, role: `${name}, участник` })),
    ];
  }).filter((r) => r.person.trim()).map((r) => ({ ...r, key: keyOf(r.person, r.entry.id) }));
}

const lower = (s: string) => s[0].toLocaleLowerCase('ru') + s.slice(1);

/** Те, у кого в карточке свой портрет: президент, секретарь, вице-президент или главы комитета. */
export const peopleIn = (e: Entry): Person[] => (e.kind === 'term' ? [] : e.kind === 'committee' ? e.node.heads : [e.node]);

/** То же и участники комитета. */
export const everyoneIn = (e: Entry): Person[] => (e.kind === 'committee' ? [...e.node.heads, ...e.node.members] : peopleIn(e));

/** Соцсети достаточно указать один раз: они видны во всех созывах человека. */
export function linksOf(tree: Tree, key: string): Links {
  const own = entries(tree).flatMap((e) => everyoneIn(e).filter((p) => key && keyOf(p.person, e.id) === key));
  const pick = (kind: LinkKind) => own.map((p) => p.links[kind]?.trim()).find(Boolean);
  return { telegram: pick('telegram'), instagram: pick('instagram'), linkedin: pick('linkedin') };
}

export const headNames = (c: Committee) => c.heads.map((p) => p.person.trim()).filter(Boolean);

export function portraitOf(tree: Tree, person: string, entryId: string): string {
  const key = keyOf(person, entryId);
  if (!key) return '';
  for (const e of entries(tree)) {
    const found = everyoneIn(e).find((p) => p.portrait && keyOf(p.person, e.id) === key);
    if (found) return found.portrait;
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

/** Должность тех, у кого своя карточка. */
export const POST = { president: 'Президент', secretary: 'Секретарь', vice: 'Вице-президент' };

const uid = () => Math.random().toString(36).slice(2, 8);
const story = (): Story => ({ was: '', changed: '', photos: [] });
export const newPerson = (): Person => ({ person: '', portrait: '', links: {} });
export const newSeat = (): Seat => ({ id: uid(), ...newPerson(), ...story() });
export const newVice = (): Vice => ({ ...newSeat(), area: '' });
export const newCommittee = (): Committee => ({ id: uid(), name: '', heads: [newPerson()], members: [], area: '', ...story() });
export const newTerm = (start: number): Term => ({
  id: uid(), years: `${start}–${start + 1}`, ...story(), president: newSeat(), secretaries: [], vices: [], committees: [],
});
export const startYear = (term?: Term) => Number(term?.years.match(/\d{4}/)?.[0]) || new Date().getFullYear();
