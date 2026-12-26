import '@fontsource-variable/golos-text';
import './style.css';
import { Canvas } from './canvas';
import { entries, load, norm, roles, type Entry, type Tree } from './data';
import { h } from './dom';
import type { Editor } from './editor';
import { entryPanel, personPanel, type PanelOptions } from './panel';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const PERSON = '#/person/';
const panel = $('panel'), statusLine = $('status');

function status(text: string, bad = false) {
  statusLine.textContent = text;
  statusLine.classList.toggle('bad', bad);
}

async function start() {
  const tree: Tree = await load();
  document.title = $('title').textContent = tree.title;
  let editing = false;
  let editor: Editor | undefined;

  const find = (id: string): Entry | undefined => entries(tree).find((e) => e.id === id);
  const selection = () => {
    const hash = location.hash;
    try {
      if (hash.startsWith(PERSON)) return { id: '', person: decodeURIComponent(hash.slice(PERSON.length)) };
      return { id: decodeURIComponent(hash.replace(/^#\/?/, '')), person: '' };
    } catch { return { id: '', person: '' }; }
  };
  const go = (hash: string) => {
    if (location.hash === hash || (!hash && !location.hash)) return show();
    if (hash) location.hash = hash;
    else { history.pushState(null, '', location.pathname + location.search); show(); }
  };
  const open = (id: string, edit = false) => { editing = edit; go(`#/${encodeURIComponent(id)}`); };
  const close = () => {
    const { id } = selection();
    const inside = panel.contains(document.activeElement);
    editing = false;
    go('');
    if (inside) document.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
  };

  const canvas = new Canvas({
    root: $('canvas'), years: $('years'), open: (id) => open(id, editing),
    addTerm: import.meta.env.DEV ? (where) => editor?.addTerm(where) : undefined,
    inset: () => {
      const narrow = innerWidth <= 760;
      return {
        left: narrow ? 0 : 144, top: 64,
        right: narrow || panel.hidden ? 0 : panel.offsetWidth,
        bottom: !narrow ? 0 : panel.hidden ? 112 : panel.offsetHeight,
      };
    },
  });

  function redraw() {
    const { id, person } = selection();
    const e = find(id);
    canvas.render(tree, id, norm(person || (e && (e.kind === 'president' || e.kind === 'vice') ? e.node.person : '')));
  }

  const options: PanelOptions = {
    tree, open, close,
    openPerson: (name) => { editing = false; go(PERSON + encodeURIComponent(name)); },
    edit: import.meta.env.DEV ? (id) => open(id, true) : undefined,
  };

  function show(instant = false) {
    const { id, person } = selection();
    const e = find(id);
    const content = person ? personPanel(options, person) : e ? (editing && editor ? editor.form(e) : entryPanel(options, e)) : [];
    const scroll = panel.dataset.key === id + person ? panel.querySelector('.body')?.scrollTop ?? 0 : 0;
    const hadFocus = panel.contains(document.activeElement);
    panel.dataset.key = id + person;
    panel.hidden = !content.length;
    document.body.classList.toggle('with-panel', !panel.hidden);
    panel.replaceChildren(...content);
    panel.querySelector('.body')?.scrollTo(0, scroll);
    if (!panel.hidden && (hadFocus || editing)) panel.focus({ preventScroll: true });
    redraw();
    if (e?.kind === 'term') canvas.toTerm(id, instant);
    else if (e) instant ? canvas.center(id, true) : canvas.reveal(id);
    else if (person) {
      const last = roles(tree).find((r) => norm(r.person) === norm(person));
      if (last) canvas.center(last.entry.id, instant);
    }
  }

  if (import.meta.env.DEV) {
    const { Editor } = await import('./editor');
    editor = new Editor({ tree, status, redraw, open, close });
    status(import.meta.env.MODE === 'demo' ? 'Демо с выдуманными людьми' : 'Режим редактора');
  }

  addEventListener('hashchange', () => show());
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !panel.hidden && !$<HTMLDialogElement>('box').open && e.target !== $('search')) close();
  });
  $('zoom-in').onclick = () => canvas.zoom(1.3);
  $('zoom-out').onclick = () => canvas.zoom(1 / 1.3);
  $('zoom-fit').onclick = () => canvas.fit();
  search(tree, options);

  redraw();
  if (tree.terms[0]) canvas.toTerm(tree.terms[0].id, true);
  show(true);
}

function search(tree: Tree, o: PanelOptions) {
  const input = $<HTMLInputElement>('search'), list = $('found');
  let active = -1;
  const mark = (i: number) => {
    const items = [...list.querySelectorAll<HTMLElement>('[role=option]')];
    if (!items.length) return;
    active = (i + items.length) % items.length;
    items.forEach((el, n) => el.setAttribute('aria-selected', String(n === active)));
    items[active].scrollIntoView({ block: 'nearest' });
    input.setAttribute('aria-activedescendant', items[active].id);
  };
  const hide = () => {
    list.hidden = true;
    active = -1;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  };
  const update = () => {
    const q = norm(input.value);
    if (!q) return hide();
    const people = new Map<string, { name: string; roles: string[] }>();
    for (const r of roles(tree)) {
      if (!norm(r.person).includes(q)) continue;
      const item = people.get(norm(r.person)) ?? { name: r.person, roles: [] };
      item.roles.push(`${r.role}, ${r.entry.term.years}`);
      people.set(norm(r.person), item);
    }
    const found = [
      ...[...people.values()].map((p) => ({ title: p.name, note: p.roles[0] + (p.roles.length > 1 ? ` и ещё ${p.roles.length - 1}` : ''), run: () => o.openPerson(p.name) })),
      ...entries(tree).flatMap((e) => e.kind === 'committee' && norm(e.node.name).includes(q)
        ? [{ title: e.node.name, note: `Комитет, ${e.term.years}`, run: () => o.open(e.id) }] : []),
    ].slice(0, 12);
    list.replaceChildren(...(found.length
      ? found.map((f, i) => h('li', { id: `found-${i}`, role: 'option', 'aria-selected': 'false', onpointerdown: (e: Event) => e.preventDefault(), onclick: () => { f.run(); input.value = ''; hide(); input.blur(); } }, h('span', {}, f.title), h('small', {}, f.note)))
      : [h('li', { className: 'none' }, 'Никого не нашлось. Попробуйте только фамилию.')]));
    list.hidden = false;
    active = -1;
    input.setAttribute('aria-expanded', 'true');
  };
  input.oninput = update;
  input.onfocus = update;
  input.onblur = hide;
  input.onkeydown = (e) => {
    if (e.key === 'Escape') { input.value = ''; hide(); }
    if (list.hidden) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); mark(active + 1); }
    if (e.key === 'ArrowUp') { e.preventDefault(); mark(active < 0 ? -1 : active - 1); }
    if (e.key === 'Enter') list.querySelectorAll<HTMLElement>('[role=option]')[Math.max(active, 0)]?.click();
  };
}

start().catch((e: Error) => status(`Древо не загрузилось: ${e.message}`, true));
