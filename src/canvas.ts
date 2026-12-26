import { POST, UNKNOWN, headNames, everyoneIn, hue, initials, keyOf, newPerson, peopleIn, plural, portraitOf, type Entry, type Term, type Tree } from './data';
import { h, s } from './dom';
import { socials } from './links';
import { layout, type Box, type Layout } from './layout';

const MIN = 0.12, MAX = 1.6;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export function avatar(tree: Tree, person: string, entryId: string, size = '') {
  const src = portraitOf(tree, person, entryId);
  return h('span', { className: `avatar ${size}`, 'aria-hidden': 'true' }, src ? h('img', { src, alt: '', draggable: false }) : initials(person));
}

export interface CanvasOptions {
  root: HTMLElement;
  years: HTMLElement;
  open(id: string): void;
  /** Есть только в редакторе. */
  addTerm?(where: 'newer' | 'older'): void;
  /** Сколько пикселей с каждой стороны занято шапкой, списком лет и панелью. */
  inset(): { left: number; top: number; right: number; bottom: number };
}

export class Canvas {
  private world = h('div', { className: 'world' });
  private map: Layout = { boxes: [], edges: [], labels: [], trunks: [], levels: [], left: 0, right: 0, top: 0, bottom: 0 };
  private tx = 0; private ty = 0; private k = 1;
  private frame = 0;

  constructor(private o: CanvasOptions) {
    o.root.append(this.world);
    this.gestures();
    new ResizeObserver(() => this.apply()).observe(o.root);
  }

  render(tree: Tree, selected: string, person: string) {
    const focused = (document.activeElement as HTMLElement | null)?.dataset?.id;
    const m = (this.map = layout(tree));
    const color = (t: Term) => `oklch(0.72 0.11 ${hue(tree, t)})`;
    const pad = 60;
    const box = [m.left - pad, m.top - pad, m.right - m.left + pad * 2, m.bottom - m.top + pad * 3];

    const defs = s('defs', {});
    const svg = s('svg', { class: 'edges', viewBox: box.join(' '), width: box[2], height: box[3], 'aria-hidden': 'true' }, defs);
    svg.style.cssText = `left:${box[0]}px;top:${box[1]}px`;
    for (const e of m.edges) svg.append(s('path', { d: e.d, class: 'edge', stroke: color(e.term) }));
    m.trunks.forEach((t, i) => {
      defs.append(s('linearGradient', { id: `t${i}`, gradientUnits: 'userSpaceOnUse', x1: 0, x2: 0, y1: t.y0, y2: t.y1 },
        s('stop', { offset: 0, 'stop-color': color(t.from) }), s('stop', { offset: 1, 'stop-color': color(t.to) })));
      svg.append(s('path', { d: `M0 ${t.y0}V${t.y1}`, class: 'trunk', stroke: `url(#t${i})` }));
    });
    const last = tree.terms.at(-1);
    if (last) {
      for (const [x, y] of [[-150, 26], [-70, 58], [0, 74], [70, 58], [150, 26]]) {
        svg.append(s('path', { d: `M0 ${m.bottom}Q${x * 0.2} ${m.bottom + y * 0.8} ${x} ${m.bottom + y}`, class: 'root', stroke: color(last) }));
      }
    }

    this.world.replaceChildren(svg,
      ...m.labels.map((l) => h('p', { className: 'direction', style: `left:${l.x}px;top:${l.y}px;width:${l.w}px;height:${l.h}px;--h:${hue(tree, l.term)}` }, l.text)),
      ...m.boxes.map((b) => this.card(tree, b, selected, person)));
    if (this.o.addTerm) {
      const add = this.o.addTerm;
      const ghost = (y: number, text: string, where: 'newer' | 'older') =>
        h('button', { type: 'button', className: 'ghost', style: `top:${y}px`, onclick: () => add(where) }, text);
      this.world.append(ghost(m.top - 84, '+ Следующий созыв', 'newer'), ghost(m.bottom - 70, '+ Более ранний созыв', 'older'));
    }
    this.o.years.replaceChildren(...tree.terms.map((t) =>
      h('button', { type: 'button', style: `--h:${hue(tree, t)}`, 'data-term': t.id, onclick: () => this.toTerm(t.id) }, t.years)));
    if (focused) this.world.querySelector<HTMLElement>(`[data-id="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
    this.apply();
  }

  private card(tree: Tree, b: Box, selected: string, person: string) {
    const { entry: e } = b;
    const mine = person !== '' && e.kind !== 'term' && everyoneIn(e).some((p) => keyOf(p.person, e.id) === person);
    const empty = e.kind !== 'term' && !peopleIn(e).some((p) => p.person.trim());
    const cls = ['card', e.kind, empty && 'empty', e.id === selected && 'selected', mine && 'mine'].filter(Boolean).join(' ');
    const face = this.face(tree, e);
    // кнопка лежит слоем под содержимым: внутри неё ссылки на соцсети быть не могут
    const hit = h('button', {
      type: 'button', className: 'hit', 'data-id': e.id, 'aria-pressed': String(e.id === selected), 'aria-label': this.label(e),
      onclick: () => this.o.open(e.id),
      onfocus: (ev: Event) => { if ((ev.target as HTMLElement).matches(':focus-visible')) this.reveal(e.id); },
    });
    return h('div', { className: cls, style: `left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px;--h:${hue(tree, e.term)}` }, hit, ...face);
  }

  private label(e: Entry) {
    if (e.kind === 'term') return `Созыв ${e.term.years}`;
    if (e.kind === 'committee') return [e.node.name || 'Комитет без названия', headNames(e.node).join(', ') || UNKNOWN].join(': ');
    return `${POST[e.kind]}: ${e.node.person.trim() || UNKNOWN}`;
  }

  private face(tree: Tree, e: Entry): (Node | string | false)[] {
    const photos = e.node.photos.length;
    const shots = photos > 0 && h('span', { className: 'shots' }, plural(photos, 'фото', 'фото', 'фото'));
    if (e.kind === 'term') return [h('span', { className: 'years' }, e.term.years)];
    if (e.kind === 'committee') {
      const n = e.node.members.filter((p) => p.person.trim()).length, heads = e.node.heads.filter((p) => p.person.trim());
      return [
        h('strong', {}, e.node.name || 'Комитет без названия'),
        h('span', { className: 'heads' }, ...(heads.length ? heads : [newPerson()]).map(({ person, post }) => {
          const p = person.trim();
          return h('span', { className: 'who' }, avatar(tree, p, e.id, 'small'), h('span', { className: 'name' }, p || UNKNOWN),
            !!post?.trim() && h('span', { className: 'post' }, post.trim()), socials(tree, keyOf(p, e.id), p, true));
        })),
        h('span', { className: 'meta' }, n ? plural(n, 'участник', 'участника', 'участников') : 'Участники не указаны', shots),
      ];
    }
    return [
      avatar(tree, e.node.person, e.id, e.kind === 'president' ? 'large' : ''),
      h('span', { className: 'text' }, h('strong', {}, e.node.person.trim() || UNKNOWN),
        h('span', { className: 'meta' }, POST[e.kind], shots),
        e.kind === 'secretary' && h('span', { className: 'meta' }, 'Помощник президента'),
        e.kind === 'vice' && e.node.area.trim() !== '' && h('span', { className: 'meta' }, e.node.area),
        socials(tree, keyOf(e.node.person, e.id), e.node.person, true)),
    ];
  }

  private apply() {
    const { clientWidth: w, clientHeight: hh } = this.o.root;
    const m = this.map, edge = 120;
    this.tx = clamp(this.tx, edge - m.right * this.k, w - edge - m.left * this.k);
    this.ty = clamp(this.ty, edge - m.bottom * this.k, hh - edge - m.top * this.k);
    this.world.style.transform = `translate(${this.tx}px,${this.ty}px) scale(${this.k})`;
    const grid = 28 * this.k * (this.k < 0.4 ? 3 : 1);
    this.o.root.style.backgroundSize = `${grid}px ${grid}px`;
    this.o.root.style.backgroundPosition = `${this.tx}px ${this.ty}px`;
    const middle = (hh / 2 - this.ty) / this.k;
    const now = m.levels.reduce<Layout['levels'][number] | undefined>((a, l) =>
      !a || Math.abs(l.cy - middle) < Math.abs(a.cy - middle) ? l : a, undefined);
    for (const b of this.o.years.children) b.setAttribute('aria-current', String((b as HTMLElement).dataset.term === now?.term.id));
  }

  private glide(tx: number, ty: number, k: number, instant = false) {
    cancelAnimationFrame(this.frame);
    if (instant || calm.matches || document.hidden) {
      [this.tx, this.ty, this.k] = [tx, ty, k];
      return this.apply();
    }
    const from = [this.tx, this.ty, this.k], start = performance.now();
    const step = (t: number) => {
      const p = clamp((t - start) / 380, 0, 1), q = 1 - (1 - p) ** 3;
      [this.tx, this.ty, this.k] = [tx, ty, k].map((to, i) => from[i] + (to - from[i]) * q);
      this.apply();
      if (p < 1) this.frame = requestAnimationFrame(step);
    };
    this.frame = requestAnimationFrame(step);
  }

  private free() {
    const { left, top, right, bottom } = this.o.inset();
    const w = this.o.root.clientWidth - left - right, hh = this.o.root.clientHeight - top - bottom;
    return { left, top, w, h: hh, cx: left + w / 2, cy: top + hh / 2 };
  }

  /** Плавно ставит карточку в центр свободной части экрана. */
  center(id: string, instant = false) {
    const b = this.map.boxes.find((x) => x.entry.id === id);
    if (!b) return;
    const { cx, cy } = this.free();
    const k = Math.max(this.k, 0.8);
    this.glide(cx - (b.x + b.w / 2) * k, cy - (b.y + b.h / 2) * k, k, instant);
  }

  /** Двигает холст, только если карточка не видна целиком. */
  reveal(id: string) {
    this.o.root.scrollTo(0, 0);
    const b = this.map.boxes.find((x) => x.entry.id === id);
    if (!b) return;
    const f = this.free();
    const x = b.x * this.k + this.tx, y = b.y * this.k + this.ty;
    if (x < f.left || y < f.top || x + b.w * this.k > f.left + f.w - 16 || y + b.h * this.k > f.top + f.h - 16) this.center(id);
  }

  toTerm(id: string, instant = false) {
    const l = this.map.levels.find((x) => x.term.id === id);
    if (!l) return;
    const { w, h: hh, cx, cy, top } = this.free();
    const half = Math.max(this.map.right, -this.map.left);
    const k = clamp(Math.min((w - 40) / (half * 2), (hh - 24) / (l.bottom - l.top)), w < 700 ? 0.72 : 0.5, 1);
    // не помещается по высоте: показываем верх созыва, а не середину
    const y = (l.bottom - l.top) * k > hh ? top + 12 - l.top * k : cy - ((l.top + l.bottom) / 2) * k;
    this.glide(cx, y, k, instant);
  }

  fit() {
    const { w, h: hh, cx, cy } = this.free();
    const m = this.map, top = m.top - (this.o.addTerm ? 90 : 0), bottom = m.bottom + 80;
    const k = clamp(Math.min((w - 40) / (m.right - m.left), (hh - 30) / (bottom - top)), MIN, 1);
    this.glide(cx - ((m.left + m.right) / 2) * k, cy - ((top + bottom) / 2) * k, k);
  }

  zoom(factor: number, x?: number, y?: number) {
    const { cx, cy } = this.free();
    const smooth = x === undefined;
    const px = x ?? cx, py = y ?? cy;
    const k = clamp(this.k * factor, MIN, MAX), r = k / this.k;
    this.glide(px - (px - this.tx) * r, py - (py - this.ty) * r, k, !smooth);
  }

  private gestures() {
    const root = this.o.root;
    const fingers = new Map<number, { x: number; y: number }>();
    let moved = false, startX = 0, startY = 0;

    root.addEventListener('wheel', (e) => {
      e.preventDefault();
      cancelAnimationFrame(this.frame);
      const r = root.getBoundingClientRect(), unit = e.deltaMode === 1 ? 32 : 1;
      if (e.ctrlKey || e.metaKey) return this.zoom(Math.exp(-e.deltaY * unit * (Math.abs(e.deltaY) < 40 ? 0.01 : 0.0022)), e.clientX - r.left, e.clientY - r.top);
      const [dx, dy] = e.shiftKey && !e.deltaX ? [e.deltaY, 0] : [e.deltaX, e.deltaY];
      this.tx -= dx * unit;
      this.ty -= dy * unit;
      this.apply();
    }, { passive: false });

    root.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      cancelAnimationFrame(this.frame);
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.size === 1) { moved = false; startX = e.clientX; startY = e.clientY; }
    });
    addEventListener('pointermove', (e) => {
      const old = fingers.get(e.pointerId);
      if (!old) return;
      // захватываем указатель только после сдвига, иначе пропадут клики по карточкам
      if (!moved && fingers.size === 1 && Math.hypot(e.clientX - startX, e.clientY - startY) < 6) return;
      if (!moved) { moved = true; root.classList.add('dragging'); }
      const next = { x: e.clientX, y: e.clientY };
      const other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
      if (other) {
        const r = root.getBoundingClientRect();
        const before = Math.hypot(old.x - other.x, old.y - other.y), after = Math.hypot(next.x - other.x, next.y - other.y);
        this.tx += (next.x - old.x) / 2;
        this.ty += (next.y - old.y) / 2;
        this.zoom(after / Math.max(before, 1), (next.x + other.x) / 2 - r.left, (next.y + other.y) / 2 - r.top);
      } else {
        this.tx += next.x - old.x;
        this.ty += next.y - old.y;
        this.apply();
      }
      fingers.set(e.pointerId, next);
    });
    const end = (e: PointerEvent) => {
      fingers.delete(e.pointerId);
      if (!fingers.size) root.classList.remove('dragging');
    };
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
    root.addEventListener('click', (e) => {
      if (moved && e.detail !== 0) { e.stopPropagation(); e.preventDefault(); moved = false; }
    }, true);
    root.addEventListener('scroll', () => root.scrollTo(0, 0));
  }
}
