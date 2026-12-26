import { committeesOf, headNames, keyOf, norm, vicesOf, type Committee, type Entry, type Term, type Tree, type Seat, type Vice } from './data';
import { hasLinks } from './links';

export const CARD_W = 284;
const PRES_H = 116, VICE_H = 100, COM_H = 128, YEARS_H = 64, LABEL_H = 32, HEAD_ROW = 31, LINKS_ROW = 30;
const GAP = 18, COL = 364, LEVEL_GAP = 110, YEARS_GAP = 26, R = 14;
/** Отступы: от вице-президентов до их комитетов и между направлениями. */
const UNDER = 30, GROUP = 44;
/** От президента до секретарей, которые стоят прямо на стволе. */
const AIDE = 28;
/** Вынос скобки, которая связывает вице-президентов с их комитетами. */
const BRACKET = 26;

export interface Box { entry: Entry; x: number; y: number; w: number; h: number }
export interface Edge { d: string; term: Term }
export interface Label { text: string; term: Term; x: number; y: number; w: number; h: number }
export interface Trunk { y0: number; y1: number; from: Term; to: Term }
export interface Layout {
  boxes: Box[]; edges: Edge[]; labels: Label[]; trunks: Trunk[];
  levels: { term: Term; top: number; bottom: number; cy: number }[];
  left: number; right: number; top: number; bottom: number;
}

/** Карточка растёт вместе с числом глав: каждому своя строка. */
const comHeight = (c: Committee) => COM_H + Math.max(0, headNames(c).length - 1) * HEAD_ROW;

interface Group { area: string; vices: Vice[]; committees: Committee[] }

/** Отрезок «вбок, вдоль ствола, вбок» со скруглёнными углами. */
function branch(x0: number, y0: number, bus: number, x1: number, y1: number) {
  if (Math.abs(y1 - y0) < 1) return `M${x0} ${y0}H${x1}`;
  const r = Math.min(R, Math.abs(y1 - y0) / 2);
  const out = Math.sign(bus - x0), back = Math.sign(x1 - bus), dy = Math.sign(y1 - y0);
  return `M${x0} ${y0}H${bus - out * r}Q${bus} ${y0} ${bus} ${y0 + dy * r}V${y1 - dy * r}Q${bus} ${y1} ${bus + back * r} ${y1}H${x1}`;
}

const heightOf = (g: Group) => g.vices.length * (VICE_H + GAP) + g.committees.reduce((sum, c) => sum + comHeight(c) + GAP, 0);

/** Направления делятся на две стороны ствола; вице-президенты и комитеты без направления заполняют, где свободнее. */
function split(term: Term): [Group[], Group[]] {
  const areas = new Map<string, string>();
  for (const x of [...term.vices, ...term.committees]) if (x.area.trim() && !areas.has(norm(x.area))) areas.set(norm(x.area), x.area.trim());
  const sides: [Group[], Group[]] = [[], []];
  [...areas.values()].sort((a, b) => a.localeCompare(b, 'ru')).forEach((area, i) =>
    sides[i % 2].push({ area, vices: vicesOf(term, area), committees: committeesOf(term, area) }));
  const lighter = (weight: (g: Group) => number) => {
    const [a, b] = sides.map((side) => side.reduce((sum, g) => sum + weight(g), 0));
    return sides[b < a ? 1 : 0];
  };
  for (const v of term.vices.filter((x) => !x.area.trim())) lighter((g) => g.vices.length).unshift({ area: '', vices: [v], committees: [] });
  for (const c of term.committees.filter((x) => !x.area.trim())) {
    const side = lighter(heightOf), last = side.at(-1);
    if (last && !last.area && !last.vices.length) last.committees.push(c);
    else side.push({ area: '', vices: [], committees: [c] });
  }
  return sides;
}

export function layout(tree: Tree): Layout {
  const boxes: Box[] = [], edges: Edge[] = [], labels: Label[] = [], trunks: Trunk[] = [], levels: Layout['levels'] = [];
  let y = 0;
  let trunkFrom: { y: number; term: Term } | null = null;

  for (const term of tree.terms) {
    // под именем нужна ещё строка, если у человека есть соцсети
    const extra = (seat: Seat) => (hasLinks(tree, keyOf(seat.person, seat.id)) ? LINKS_ROW : 0);
    const viceHeight = (v: Seat) => VICE_H + extra(v);
    const presH = PRES_H + extra(term.president);
    const presY = y + YEARS_H + YEARS_GAP, cy = presY + presH / 2;
    boxes.push({ entry: { kind: 'term', id: term.id, term, node: term }, x: -CARD_W / 2, y, w: CARD_W, h: YEARS_H });
    boxes.push({ entry: { kind: 'president', id: term.president.id, term, node: term.president }, x: -CARD_W / 2, y: presY, w: CARD_W, h: presH });
    if (trunkFrom) trunks.push({ y0: trunkFrom.y, y1: y, from: trunkFrom.term, to: term });
    trunks.push({ y0: y + YEARS_H, y1: presY, from: term, to: term });

    let bottom = presY + presH;
    trunkFrom = { y: bottom, term };
    term.secretaries.forEach((node, i) => {
      const height = viceHeight(node), top = bottom + (i ? GAP : AIDE);
      boxes.push({ entry: { kind: 'secretary', id: node.id, term, node }, x: -CARD_W / 2, y: top, w: CARD_W, h: height });
      bottom = top + height;
    });

    split(term).forEach((groups, side) => {
      const dir = side ? 1 : -1;
      const x = dir * COL - CARD_W / 2, inner = dir * (COL - CARD_W / 2), outer = dir * (COL + CARD_W / 2);
      let top = cy - (groups[0]?.vices[0] ? viceHeight(groups[0].vices[0]) : VICE_H) / 2;
      groups.forEach((g, i) => {
        if (i) top += (g.area || g.committees.length ? GROUP : GAP) - GAP;
        const viceMids = g.vices.map((node) => {
          const height = viceHeight(node), mid = top + height / 2;
          boxes.push({ entry: { kind: 'vice', id: node.id, term, node }, x, y: top, w: CARD_W, h: height });
          edges.push({ term, d: branch(dir * CARD_W / 2, cy, dir * (CARD_W / 2 + 40), inner, mid) });
          top += height + GAP;
          return mid;
        });
        if (g.vices.length && g.committees.length) top += UNDER - GAP;
        // направление подписано на карточке вице-президента; без него подпись нужна отдельно
        if (!g.vices.length && g.area) {
          labels.push({ text: g.area, term, x, y: top, w: CARD_W, h: LABEL_H });
          top += LABEL_H + 6;
        }
        const comMids = g.committees.map((node) => {
          const height = comHeight(node), mid = top + height / 2;
          boxes.push({ entry: { kind: 'committee', id: node.id, term, node }, x, y: top, w: CARD_W, h: height });
          top += height + GAP;
          return mid;
        });
        const last = comMids.at(-1);
        if (viceMids.length && last !== undefined) {
          for (const mid of viceMids) edges.push({ term, d: branch(outer, mid, outer + dir * BRACKET, outer, last) });
          for (const mid of comMids.slice(0, -1)) edges.push({ term, d: `M${outer + dir * BRACKET} ${mid}H${outer}` });
        } else {
          for (const mid of comMids) edges.push({ term, d: `M0 ${mid}H${inner}` });
        }
      });
      bottom = Math.max(bottom, top - GAP);
    });

    levels.push({ term, top: y, bottom, cy: (y + bottom) / 2 });
    y = bottom + LEVEL_GAP;
  }

  const bottom = levels.at(-1)?.bottom ?? 0;
  const last = tree.terms.at(-1);
  if (trunkFrom && last) trunks.push({ y0: trunkFrom.y, y1: bottom + 110, from: last, to: last });
  const half = Math.max(CARD_W / 2, ...boxes.map((b) => Math.abs(b.x + b.w / 2) + b.w / 2 + BRACKET));
  return { boxes, edges, labels, trunks, levels, left: -half, right: half, top: 0, bottom: bottom + 110 };
}
