import type { Committee, Entry, Term, Tree, Vice } from './data';

export const CARD_W = 284;
const PRES_H = 116, VICE_H = 100, COM_H = 128, YEARS_H = 64;
const GAP = 18, COL = 364, LEVEL_GAP = 130, YEARS_GAP = 26, R = 14;

export interface Box { entry: Entry; x: number; y: number; w: number; h: number }
export interface Edge { d: string; term: Term }
export interface Trunk { y0: number; y1: number; from: Term; to: Term }
export interface Layout {
  boxes: Box[]; edges: Edge[]; trunks: Trunk[];
  levels: { term: Term; top: number; bottom: number; cy: number }[];
  left: number; right: number; top: number; bottom: number;
}

/** Отрезок «вбок, вдоль ствола, вбок» со скруглёнными углами. */
function branch(x0: number, y0: number, bus: number, x1: number, y1: number) {
  if (Math.abs(y1 - y0) < 1) return `M${x0} ${y0}H${x1}`;
  const r = Math.min(R, Math.abs(y1 - y0) / 2);
  const dx = Math.sign(x1 - x0), dy = Math.sign(y1 - y0);
  return `M${x0} ${y0}H${bus - dx * r}Q${bus} ${y0} ${bus} ${y0 + dy * r}V${y1 - dy * r}Q${bus} ${y1} ${bus + dx * r} ${y1}H${x1}`;
}

const stack = (n: number, height: number) => (n ? n * height + (n - 1) * GAP : 0);

export function layout(tree: Tree): Layout {
  const boxes: Box[] = [], edges: Edge[] = [], trunks: Trunk[] = [], levels: Layout['levels'] = [];
  let y = 0;
  let trunkFrom: { y: number; term: Term } | null = null;

  for (const term of tree.terms) {
    const vices: Vice[][] = [[], []];
    term.vices.forEach((v, i) => vices[i % 2].push(v));
    const coms: Committee[][] = vices.map((side) =>
      side.flatMap((v) => term.committees.filter((c) => c.vice === v.id)));
    const placed = new Set(coms.flat());
    for (const c of term.committees) {
      if (!placed.has(c)) coms[coms[1].length < coms[0].length ? 1 : 0].push(c);
    }

    const viceH = Math.max(...vices.map((v) => stack(v.length, VICE_H)));
    const block = Math.max(PRES_H, viceH, ...coms.map((c) => stack(c.length, COM_H)));
    const cy = y + Math.max(YEARS_H + YEARS_GAP + PRES_H / 2, block / 2);
    const yearsY = cy - PRES_H / 2 - YEARS_GAP - YEARS_H;
    // свободные комитеты растут прямо из ствола, ниже ряда вице-президентов
    const forkY = cy + Math.max(PRES_H, viceH) / 2 + 24;
    const col = term.vices.length ? 2 : 1;

    boxes.push({ entry: { kind: 'term', id: term.id, term, node: term }, x: -CARD_W / 2, y: yearsY, w: CARD_W, h: YEARS_H });
    boxes.push({ entry: { kind: 'president', id: term.president.id, term, node: term.president }, x: -CARD_W / 2, y: cy - PRES_H / 2, w: CARD_W, h: PRES_H });

    if (trunkFrom) trunks.push({ y0: trunkFrom.y, y1: yearsY, from: trunkFrom.term, to: term });
    trunks.push({ y0: yearsY + YEARS_H, y1: cy - PRES_H / 2, from: term, to: term });
    trunkFrom = { y: cy + PRES_H / 2, term };

    [-1, 1].forEach((dir, side) => {
      const at = (column: number) => dir * column * COL - CARD_W / 2;
      const edgeX = (column: number) => dir * (column * COL - CARD_W / 2);
      const viceY = new Map<string, number>();
      vices[side].forEach((node, i) => {
        const top = cy - stack(vices[side].length, VICE_H) / 2 + i * (VICE_H + GAP);
        const mid = top + VICE_H / 2;
        viceY.set(node.id, mid);
        boxes.push({ entry: { kind: 'vice', id: node.id, term, node }, x: at(1), y: top, w: CARD_W, h: VICE_H });
        edges.push({ term, d: branch(dir * CARD_W / 2, cy, dir * (CARD_W / 2 + 40), edgeX(1), mid) });
      });
      coms[side].forEach((node, i) => {
        const top = cy - stack(coms[side].length, COM_H) / 2 + i * (COM_H + GAP);
        const mid = top + COM_H / 2;
        boxes.push({ entry: { kind: 'committee', id: node.id, term, node }, x: at(col), y: top, w: CARD_W, h: COM_H });
        const from = viceY.get(node.vice);
        edges.push({
          term,
          d: from === undefined
            ? branch(0, forkY, edgeX(col) - dir * 26, edgeX(col), mid)
            : branch(dir * (COL + CARD_W / 2), from, edgeX(col) - dir * 44, edgeX(col), mid),
        });
      });
    });

    const bottom = Math.max(cy + block / 2, forkY);
    levels.push({ term, top: Math.min(yearsY, cy - block / 2), bottom, cy });
    y = bottom + LEVEL_GAP;
  }

  const bottom = levels.at(-1)?.bottom ?? 0;
  const last = tree.terms.at(-1);
  if (trunkFrom && last) trunks.push({ y0: trunkFrom.y, y1: bottom + 110, from: last, to: last });
  return {
    boxes, edges, trunks, levels,
    left: Math.min(-CARD_W / 2, ...boxes.map((b) => b.x)), right: Math.max(CARD_W / 2, ...boxes.map((b) => b.x + b.w)),
    top: levels[0]?.top ?? 0, bottom: bottom + 110,
  };
}
