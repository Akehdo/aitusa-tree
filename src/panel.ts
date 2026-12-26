import { avatar } from './canvas';
import { POST, UNKNOWN, committeesOf, headNames, hue, keyOf, plural, roles, same, startYear, vicesOf, type Entry, type Person, type Photo, type Role, type Tree } from './data';
import { h } from './dom';
import { socials } from './links';

export interface PanelOptions {
  tree: Tree;
  open(id: string): void;
  openPerson(key: string): void;
  close(): void;
  edit?(id: string): void;
}

const closeButton = (o: PanelOptions) =>
  h('button', { type: 'button', className: 'icon', 'aria-label': 'Закрыть', onclick: o.close }, '×');

function path(o: PanelOptions, list: Role[], current = '') {
  return h('ol', { className: 'path' }, ...list.map((r) =>
    h('li', { style: `--h:${hue(o.tree, r.entry.term)}` },
      h('button', { type: 'button', 'aria-current': String(r.entry.id === current), onclick: () => o.open(r.entry.id) },
        h('span', {}, r.role), h('small', {}, r.entry.term.years)))));
}

const rolesOf = (tree: Tree, key: string) =>
  roles(tree).filter((r) => r.key === key).sort((a, b) => startYear(a.entry.term) - startYear(b.entry.term));

const text = (title: string, value: string) => value.trim() !== '' && h('section', {}, h('h3', {}, title),
  ...value.trim().split(/\n\s*\n/).map((p) => h('p', {}, p)));

function gallery(photos: Photo[], label: string) {
  return photos.length > 0 && h('section', {}, h('h3', {}, 'Фото'), h('div', { className: 'gallery' }, ...photos.map((p, i) =>
    h('button', { type: 'button', 'aria-label': p.caption || `${label}, фото ${i + 1}`, onclick: () => lightbox(photos, i) },
      h('img', { src: p.src, alt: '', loading: 'lazy' })))));
}

export function lightbox(photos: Photo[], index: number) {
  const box = document.querySelector<HTMLDialogElement>('#box')!;
  const show = (i: number) => {
    index = (i + photos.length) % photos.length;
    const p = photos[index];
    const many = photos.length > 1;
    const nav = (step: number, label: string, sign: string) =>
      many && h('button', { type: 'button', className: `icon turn ${step < 0 ? 'prev' : 'next'}`, 'aria-label': label, onclick: () => show(index + step) }, sign);
    box.replaceChildren(
      h('figure', {}, h('img', { src: p.src, alt: p.caption || `Фото ${index + 1}` }),
        h('figcaption', {}, p.caption, many && h('small', {}, `${index + 1} из ${photos.length}`))),
      nav(-1, 'Предыдущее фото', '‹') || '', nav(1, 'Следующее фото', '›') || '',
      h('button', { type: 'button', className: 'icon shut', 'aria-label': 'Закрыть фото', onclick: () => box.close() }, '×'));
    // кнопки пересозданы: возвращаем фокус в окно, иначе стрелки перестанут работать
    if (box.open) box.focus();
  };
  box.onkeydown = (e) => {
    if (e.key === 'ArrowLeft') show(index - 1);
    if (e.key === 'ArrowRight') show(index + 1);
  };
  box.onclick = (e) => { if (e.target === box || (e.target as HTMLElement).tagName === 'FIGURE') box.close(); };
  show(index);
  if (!box.open) { box.tabIndex = -1; box.showModal(); box.focus(); }
}

export function entryPanel(o: PanelOptions, e: Entry): HTMLElement[] {
  const { tree } = o, { term, node } = e;
  const edit = o.edit && h('button', { type: 'button', className: 'btn', onclick: () => o.edit!(e.id) }, 'Изменить');
  const blank = !node.was.trim() && !node.changed.trim() && !node.photos.length;
  const story = [
    text('Что было', node.was), text('Что изменилось', node.changed),
    gallery(node.photos, e.kind === 'term' ? term.years : term.years),
    blank && h('p', { className: 'hint' }, 'Об этом пока ничего не записано.'),
  ];

  if (e.kind === 'term') {
    const people = new Set(roles(tree).filter((r) => r.entry.term === term).map((r) => r.key));
    return [
      h('header', {}, h('p', { className: 'kicker' }, 'Созыв'), edit || '', closeButton(o)),
      h('div', { className: 'body' }, h('h2', { className: 'big' }, term.years),
        h('p', { className: 'sub' }, `${plural(term.committees.length, 'комитет', 'комитета', 'комитетов')}, ${plural(people.size, 'человек', 'человека', 'человек')} в древе`), ...story),
    ];
  }

  const role = e.kind === 'committee' ? 'Комитет' : POST[e.kind];
  const head = [
    h('header', {},
      h('p', { className: 'kicker' }, `${role}, `, h('button', { type: 'button', className: 'link', onclick: () => o.open(term.id) }, term.years)),
      edit || '', closeButton(o)),
  ];

  if (e.kind === 'committee') {
    const heads = headNames(e.node);
    const vices = vicesOf(term, e.node.area).map((v) => v.person.trim()).filter(Boolean);
    const others = tree.terms.flatMap((t) => t.committees.filter((c) => e.node.name.trim() && same(c.name, e.node.name))
      .map((c) => (headNames(c).length ? headNames(c) : [UNKNOWN])
        .map((role): Role => ({ key: '', entry: { kind: 'committee', id: c.id, term: t, node: c }, person: '', role })))).reverse().flat();
    const people = (list: Person[], none: string) => list.some((p) => p.person.trim())
      ? h('ul', { className: 'people' }, ...list.filter((p) => p.person.trim()).map(({ person, post }) => [person.trim(), post?.trim()] as const).map(([name, post]) => h('li', {},
        h('button', { type: 'button', onclick: () => o.openPerson(keyOf(name, e.id)) }, avatar(tree, name, e.id, 'small'), h('span', {}, name), !!post && h('small', {}, post)),
        socials(tree, keyOf(name, e.id), name, true))))
      : h('p', { className: 'hint' }, none);
    return [...head, h('div', { className: 'body' }, h('h2', {}, e.node.name || 'Комитет без названия'),
      e.node.area.trim() !== '' && h('p', { className: 'sub' }, e.node.area + (vices.length ? `. ${vices.length > 1 ? 'Вице-президенты' : 'Вице-президент'}: ${vices.join(', ')}` : '')),
      h('section', {}, h('h3', {}, heads.length > 1 ? 'Главы комитета' : 'Глава комитета'), people(e.node.heads, 'Пока неизвестно, кто руководил.')),
      h('section', {}, h('h3', {}, 'Активные участники'), people(e.node.members, 'Участники пока не указаны.')),
      ...story,
      new Set(others.map((r) => r.entry.id)).size > 1 && h('section', {}, h('h3', {}, 'Кто руководил комитетом'), path(o, others, e.id)))];
  }

  const person = e.node.person.trim();
  const list = person ? rolesOf(tree, keyOf(person, e.id)) : [];
  const mine = e.kind === 'vice' ? committeesOf(term, e.node.area) : [];
  return [...head, h('div', { className: 'body' },
    h('div', { className: 'person' }, avatar(tree, person, e.id, 'huge'), h('div', {}, h('h2', {}, person || UNKNOWN),
      e.kind === 'secretary' && h('p', { className: 'area' }, 'Помощник президента'),
      e.kind === 'vice' && e.node.area.trim() !== '' && h('p', { className: 'area' }, e.node.area))),
    person !== '' && socials(tree, keyOf(person, e.id), person, false, o.edit && (() => o.edit!(e.id))),
    mine.length > 0 && h('section', {}, h('h3', {}, 'Комитеты'), h('ul', { className: 'people' }, ...mine.map((c) =>
      h('li', {}, h('button', { type: 'button', onclick: () => o.open(c.id) }, h('span', {}, c.name || 'Комитет без названия'), h('small', { className: 'lines' }, ...headNames(c).map((n) => h('span', {}, n)))))))),
    ...story,
    list.length > 1 && h('section', {}, h('h3', {}, 'Путь в правительстве'), path(o, list, e.id)))];
}

export function personPanel(o: PanelOptions, key: string): HTMLElement[] {
  const list = rolesOf(o.tree, key);
  const person = list.at(-1)?.person ?? key.split('@')[0];
  return [
    h('header', {}, h('p', { className: 'kicker' }, 'Человек'), closeButton(o)),
    h('div', { className: 'body' },
      h('div', { className: 'person' }, avatar(o.tree, person, list[0]?.entry.id ?? '', 'huge'), h('h2', {}, person)),
      list.length > 0 && socials(o.tree, key, person, false, o.edit && (() => o.edit!(list.at(-1)!.entry.id))),
      list.length ? h('section', {}, h('h3', {}, 'Путь в правительстве'), path(o, list)) : h('p', { className: 'hint' }, 'Этого человека пока нет в древе.')),
  ];
}
