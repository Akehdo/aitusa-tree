import { POST, UNKNOWN, entries, everyoneIn, keyOf, linksOf, newCommittee, newPerson, newSeat, newTerm, newVice, roles, sortTerms, startYear, type Entry, type Person, type Photo, type Term, type Tree } from './data';
import { h } from './dom';
import { LINKS, linkUrl } from './links';

/** Подключается только в dev-режиме, в собранный сайт не попадает. */
const HEAD = { 'x-tree-editor': '1' };
const SIZE = 1600;

export interface EditorHost {
  tree: Tree;
  status(text: string, bad?: boolean): void;
  /** Перерисовать холст, не трогая форму. */
  redraw(): void;
  open(id: string, edit: boolean): void;
  close(): void;
}

async function call(url: string, init: RequestInit) {
  const r = await fetch(url, { ...init, headers: HEAD });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `Ошибка ${r.status}`);
  return data;
}

/** Ужимает снимок в браузере; вместе с пересжатием пропадают геометки. */
async function shrink(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const k = Math.min(1, SIZE / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return new Promise((ok, fail) => c.toBlob((b) => (b ? ok(b) : fail(new Error('Не удалось сжать фото'))), 'image/webp', 0.84));
}

export class Editor {
  private timer = 0;
  private trash: string[] = [];

  constructor(private host: EditorHost) {
    addEventListener('beforeunload', (e) => {
      if (!this.timer) return;
      void this.save();
      e.preventDefault();
    });
  }

  private changed() {
    this.host.redraw();
    this.host.status('Сохраняю…');
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.save(), 500);
  }

  private async save() {
    clearTimeout(this.timer);
    this.timer = 0;
    try {
      await call('/api/tree', { method: 'POST', body: JSON.stringify(this.host.tree) });
      const all = JSON.stringify(this.host.tree);
      for (const src of this.trash.splice(0)) {
        if (!all.includes(src)) await call(`/api/photo?name=${src.replace('photos/', '')}`, { method: 'DELETE' });
      }
      if (!this.timer) this.host.status('Сохранено');
    } catch (e) {
      this.host.status(`Не сохранилось: ${(e as Error).message}. Проверьте, что сервер запущен.`, true);
    }
  }

  private async upload(files: Iterable<File>, term: Term, done: (src: string) => void) {
    for (const file of files) {
      try {
        this.host.status(`Загружаю ${file.name}…`);
        const blob = await shrink(file);
        const prefix = import.meta.env.MODE === 'demo' ? 'demo-' : '';
        const name = `${prefix}${startYear(term)}-${crypto.randomUUID().slice(0, 8)}.${blob.type === 'image/webp' ? 'webp' : 'jpg'}`;
        const { src } = await call(`/api/photo?name=${name}`, { method: 'POST', body: blob });
        done(src);
        this.changed();
      } catch (e) {
        this.host.status(`${file.name}: не загрузилось. ${(e as Error).message}`, true);
        return;
      }
    }
  }

  addTerm(where: 'newer' | 'older') {
    const { terms } = this.host.tree;
    const term = newTerm(!terms.length ? startYear() : where === 'newer' ? startYear(terms[0]) + 1 : startYear(terms.at(-1)) - 1);
    terms.push(term);
    sortTerms(this.host.tree);
    this.changed();
    this.host.open(term.id, true);
  }

  private remove(e: Entry, question: string) {
    if (!confirm(question)) return;
    const { tree } = this.host;
    for (const x of e.kind === 'term' ? entries(tree).filter((y) => y.term === e.term) : [e]) {
      this.trash.push(...x.node.photos.map((p) => p.src), ...everyoneIn(x).map((p) => p.portrait).filter(Boolean));
    }
    if (e.kind === 'term') tree.terms = tree.terms.filter((t) => t !== e.term);
    if (e.kind === 'secretary') e.term.secretaries = e.term.secretaries.filter((x) => x !== e.node);
    if (e.kind === 'vice') {
      e.term.vices = e.term.vices.filter((v) => v !== e.node);
    }
    if (e.kind === 'committee') e.term.committees = e.term.committees.filter((c) => c !== e.node);
    this.host.close();
    this.changed();
  }

  form(e: Entry): HTMLElement[] {
    const { host } = this, { term, node } = e;
    const reopen = () => host.open(e.id, true);
    const field = (label: string, control: HTMLElement, note = '') =>
      h('label', { className: 'field' }, h('span', {}, label), control, note !== '' && h('small', {}, note));
    const input = (label: string, value: string, set: (v: string) => void, props = {}, note = '') =>
      field(label, h('input', { value, ...props, oninput: (ev: Event) => { set((ev.target as HTMLInputElement).value); this.changed(); } }), note);
    const area = (label: string, value: string, rows: number, set: (v: string) => void, note = '') =>
      field(label, h('textarea', { value, rows, oninput: (ev: Event) => { set((ev.target as HTMLTextAreaElement).value); this.changed(); } }), note);
    const picker = (label: string, multiple: boolean, done: (src: string) => void) =>
      h('label', { className: 'btn file' }, label, h('input', {
        type: 'file', accept: 'image/*', multiple,
        onchange: async (ev: Event) => { await this.upload([...(ev.target as HTMLInputElement).files ?? []], term, done); reopen(); },
      }));

    const names = [...new Set(roles(host.tree).map((r) => r.person.trim()))].sort((a, b) => a.localeCompare(b, 'ru'));
    const areas = [...new Set(host.tree.terms.flatMap((t) => [...t.vices, ...t.committees]).map((x) => x.area.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ru'));
    const known = h('div', { hidden: true }, h('datalist', { id: 'areas' }, ...areas.map((a) => h('option', { value: a }))), h('datalist', { id: 'names' }, ...names.map((n) => h('option', { value: n }))));

    const story = [
      area('Что было', node.was, 5, (v) => { node.was = v; }, 'Пустая строка начинает новый абзац.'),
      area('Что изменилось', node.changed, 5, (v) => { node.changed = v; }),
      h('fieldset', {}, h('legend', {}, 'Фото'),
        ...node.photos.map((p) => this.photoRow(node.photos, p, reopen)),
        picker('Добавить фото', true, (src) => node.photos.push({ src, caption: '' }))),
    ];
    const portrait = (n: Person) => h('fieldset', {}, h('legend', {}, 'Портрет'), portraitRow(n));
    const portraitRow = (n: Person, choose = 'Выбрать', ...more: HTMLElement[]) =>
      h('div', { className: 'photo-row' }, n.portrait !== '' && h('img', { src: n.portrait, alt: '' }),
        picker(n.portrait ? 'Заменить' : choose, false, (src) => { if (n.portrait) this.trash.push(n.portrait); n.portrait = src; }),
        n.portrait !== '' && h('button', { type: 'button', className: 'btn', onclick: () => { this.trash.push(n.portrait); n.portrait = ''; this.changed(); reopen(); } }, 'Убрать'), ...more);
    const socials = (n: Person) => LINKS.map((l) => {
      const hint = h('small', { className: 'bad' });
      const check = () => { hint.textContent = n.links[l.kind]?.trim() && !linkUrl(l, n.links[l.kind]!) ? `Не похоже на ${l.title}. Пример: ${l.example}` : ''; };
      check();
      const known = linksOf(host.tree, keyOf(n.person, e.id))[l.kind];
      return h('label', { className: 'field' }, h('span', {}, l.title), h('input', {
        value: n.links[l.kind] ?? '', placeholder: known || l.example, autocapitalize: 'none', spellcheck: false,
        oninput: (ev: Event) => { n.links[l.kind] = (ev.target as HTMLInputElement).value.trim(); check(); this.changed(); },
      }), hint);
    });
    /** Список людей комитета: имя, портрет, соцсети. Enter в имени добавляет следующего. */
    const people = (title: string, list: Person[], one: string, posts = false) => {
      const push = () => {
        list.push(newPerson());
        this.changed();
        reopen();
        [...document.querySelectorAll<HTMLInputElement>(`[data-people="${title}"] .name-input`)].at(-1)?.focus();
      };
      return h('fieldset', { 'data-people': title }, h('legend', {}, title),
        ...list.map((p, i) => h('div', { className: 'head' },
          h('input', {
            className: 'name-input', value: p.person, list: 'names', placeholder: 'Имя и фамилия', 'aria-label': `${one} ${i + 1}, имя и фамилия`,
            oninput: (ev: Event) => { p.person = (ev.target as HTMLInputElement).value; this.changed(); },
            onkeydown: (ev: Event) => { if ((ev as KeyboardEvent).key === 'Enter') { ev.preventDefault(); push(); } },
          }),
          posts && h('input', {
            value: p.post ?? '', placeholder: 'Должность, если не глава', 'aria-label': `${one} ${i + 1}, должность`,
            oninput: (ev: Event) => { p.post = (ev.target as HTMLInputElement).value; this.changed(); },
          }),
          portraitRow(p, 'Портрет', h('button', {
            type: 'button', className: 'btn', 'aria-label': `Удалить из списка: ${p.person || one}`,
            onclick: () => { if (p.portrait) this.trash.push(p.portrait); list.splice(i, 1); this.changed(); reopen(); },
          }, 'Удалить')),
          h('details', {}, h('summary', {}, 'Соцсети'), ...socials(p)))),
        h('button', { type: 'button', className: 'btn', onclick: push }, `+ ${one}`));
    };
    const danger = (label: string, question: string) =>
      h('button', { type: 'button', className: 'btn danger', onclick: () => this.remove(e, question) }, label);
    const add = (label: string, make: () => string) =>
      h('button', { type: 'button', className: 'btn', onclick: () => { const id = make(); this.changed(); host.open(id, true); } }, label);

    let fields: (HTMLElement | false)[];
    if (e.kind === 'term') {
      fields = [
        field('Годы', h('input', {
          value: term.years, onchange: (ev: Event) => { term.years = (ev.target as HTMLInputElement).value.trim() || term.years; sortTerms(host.tree); this.changed(); },
        }), 'Например, 2024–2025. По годам созывы встают на место.'),
        h('div', { className: 'row' },
          add('+ Секретарь', () => { const n = newSeat(); term.secretaries.push(n); return n.id; }),
          add('+ Вице-президент', () => { const v = newVice(); term.vices.push(v); return v.id; }),
          add('+ Комитет', () => { const c = newCommittee(); term.committees.push(c); return c.id; })),
        ...story, danger('Удалить созыв', `Удалить созыв ${term.years} со всеми людьми, текстами и фото? Вернуть не получится.`),
      ];
    } else if (e.kind === 'committee') {
      const c = e.node;
      fields = [
        input('Название комитета', c.name, (v) => { c.name = v; }),
        input('Направление', c.area, (v) => { c.area = v; }, { list: 'areas' }, 'Комитет встанет под вице-президентов с таким же направлением.'),
        people('Главы комитета', c.heads, 'Глава', true),
        people('Активные участники', c.members, 'Участник'),
        ...story, danger('Удалить комитет', `Удалить «${c.name || 'Комитет без названия'}» вместе с текстами и фото? Вернуть не получится.`),
      ];
    } else {
      const n = e.node;
      fields = [
        input('Имя и фамилия', n.person, (v) => { n.person = v; }, { list: 'names' }),
        e.kind === 'vice' && input('Направление', e.node.area, (v) => { e.node.area = v; }, { list: 'areas', placeholder: 'Например, Социальная деятельность' }),
        portrait(n), h('fieldset', {}, h('legend', {}, 'Соцсети'), ...socials(n)), ...story,
        e.kind === 'secretary' && danger('Удалить секретаря', `Удалить: ${n.person || UNKNOWN}? Тексты и фото тоже пропадут.`),
        e.kind === 'vice' && danger('Удалить вице-президента', `Удалить: ${n.person || UNKNOWN}? Тексты и фото тоже пропадут.`),
      ];
    }
    const what = { ...POST, term: 'Созыв', committee: 'Комитет' }[e.kind];
    return [
      h('header', {}, h('p', { className: 'kicker' }, `${what}, ${term.years}`),
        h('button', { type: 'button', className: 'btn fill', onclick: () => host.open(e.id, false) }, 'Готово')),
      h('div', { className: 'body form' }, known, ...fields),
    ];
  }

  private photoRow(list: Photo[], p: Photo, reopen: () => void) {
    return h('div', { className: 'photo-row' }, h('img', { src: p.src, alt: '' }),
      h('input', { value: p.caption, placeholder: 'Подпись', 'aria-label': 'Подпись к фото', oninput: (ev: Event) => { p.caption = (ev.target as HTMLInputElement).value; this.changed(); } }),
      h('button', {
        type: 'button', className: 'icon', 'aria-label': 'Удалить фото',
        onclick: () => { if (!confirm('Удалить это фото?')) return; list.splice(list.indexOf(p), 1); this.trash.push(p.src); this.changed(); reopen(); },
      }, '×'));
  }
}
