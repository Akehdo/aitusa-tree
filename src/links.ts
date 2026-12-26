import { linksOf, type LinkKind, type Tree } from './data';
import { h, s } from './dom';

interface Link { kind: LinkKind; title: string; example: string; host: RegExp; nick: RegExp; url(nick: string): string; icon: string }

export const LINKS: Link[] = [
  {
    kind: 'telegram', title: 'Telegram', example: '@nickname', host: /^(t\.me|telegram\.me)\//i, nick: /^\w{4,32}$/,
    url: (n) => `https://t.me/${n}`,
    icon: 'M21 4 3 11.2l5.6 2L18 7l-7 7.6V20l3-3.4 4 3Z',
  },
  {
    kind: 'instagram', title: 'Instagram', example: '@nickname', host: /^instagram\.com\//i, nick: /^[\w.]{1,30}$/,
    url: (n) => `https://www.instagram.com/${n}/`,
    icon: 'M8 3.5h8A4.5 4.5 0 0 1 20.5 8v8a4.5 4.5 0 0 1-4.5 4.5H8A4.5 4.5 0 0 1 3.5 16V8A4.5 4.5 0 0 1 8 3.5ZM12 8.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6ZM16.8 7.2v.01',
  },
  {
    kind: 'linkedin', title: 'LinkedIn', example: 'linkedin.com/in/имя', host: /^([a-z]{2}\.)?linkedin\.com\/in\//i, nick: /^[\p{L}\d%-]{3,120}$/u,
    url: (n) => `https://www.linkedin.com/in/${n}/`,
    icon: 'M6 10.5V19M6 5.5v.01M11.5 19v-8.5M11.5 14.5c0-5 7-5 7 0V19',
  },
];

/** Из ника или ссылки собирает адрес только на сам сервис; непонятное значение даёт пустую строку. */
export function linkUrl(link: Link, value: string): string {
  const nick = value.trim().replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(link.host, '')
    .replace(/[?#].*$/, '').replace(/\/+$/, '').replace(/^@/, '');
  return link.nick.test(nick) ? link.url(nick) : '';
}

const icon = (d: string) => s('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, s('path', { d }));

/** Есть ли у человека хоть одна рабочая ссылка: от этого зависит высота карточки. */
export const hasLinks = (tree: Tree, key: string) => {
  const links = linksOf(tree, key);
  return LINKS.some((l) => linkUrl(l, links[l.kind] ?? '') !== '');
};

/** Ссылки человека. add есть только в редакторе: там видно и незаполненные. */
export function socials(tree: Tree, key: string, person: string, compact = false, add?: () => void) {
  const links = linksOf(tree, key);
  const items = LINKS.map((l) => {
    const href = linkUrl(l, links[l.kind] ?? '');
    if (href) {
      return h('a', { className: 'social', href, target: '_blank', draggable: false, rel: 'noopener noreferrer', title: l.title, 'aria-label': `${l.title}: ${person}` },
        icon(l.icon), !compact && l.title);
    }
    return add && !compact && h('button', { type: 'button', className: 'social none', title: 'Видно только в редакторе', onclick: add }, icon(l.icon), `+ ${l.title}`);
  }).filter((x) => x);
  return items.length > 0 && h('div', { className: compact ? 'socials compact' : 'socials' }, ...items);
}
