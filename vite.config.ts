import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const PHOTO = /^[a-z0-9-]+\.(webp|jpg)$/;
const LIMIT = 15 * 1024 * 1024;

async function body(req: IncomingMessage): Promise<Buffer> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > LIMIT) throw new Error('Файл больше 15 МБ');
    parts.push(part);
  }
  return Buffer.concat(parts);
}

/** Редактор живёт только в dev-сервере: правки пишутся в content/, фото в public/photos/. */
function editor(mode: string): Plugin {
  const file = path.resolve('content', mode === 'demo' ? 'demo.json' : 'tree.json');
  const photos = path.resolve('public/photos');
  let queue: Promise<unknown> = Promise.resolve();

  async function handle(req: IncomingMessage, res: ServerResponse, url: URL) {
    const json = (code: number, data: unknown) => {
      res.statusCode = code;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      res.setHeader('cache-control', 'no-store');
      res.end(JSON.stringify(data));
    };
    if (req.method === 'GET') return json(200, JSON.parse(await readFile(file, 'utf8')));
    // свой заголовок не даёт чужим сайтам писать в файлы через браузер
    if (req.headers['x-tree-editor'] !== '1') return json(403, { error: 'Запись запрещена' });

    if (url.pathname === '/api/tree' && req.method === 'POST') {
      const tree = JSON.parse((await body(req)).toString('utf8'));
      if (!Array.isArray(tree?.terms)) return json(400, { error: 'Нет списка созывов' });
      const write = queue.then(async () => {
        await writeFile(file + '.tmp', JSON.stringify(tree, null, 2) + '\n');
        await rename(file + '.tmp', file);
      });
      queue = write.catch(() => {});
      await write;
      return json(200, { ok: true });
    }

    const name = url.searchParams.get('name') ?? '';
    if (url.pathname === '/api/photo' && PHOTO.test(name)) {
      if (req.method === 'POST') {
        await mkdir(photos, { recursive: true });
        await writeFile(path.join(photos, name), await body(req));
        return json(200, { src: `photos/${name}` });
      }
      if (req.method === 'DELETE') {
        await rm(path.join(photos, name), { force: true });
        return json(200, { ok: true });
      }
    }
    return json(404, { error: 'Нет такого действия' });
  }

  return {
    name: 'tree-editor',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost');
        if (url.pathname.startsWith('/api/')) {
          handle(req, res, url).catch((e: Error) => {
            res.statusCode = 500;
            res.end(JSON.stringify({ error: e.message }));
          });
          return;
        }
        // только что загруженное фото отдаём с диска сами, не дожидаясь, пока его заметит Vite
        const name = url.pathname.replace('/photos/', '');
        if (url.pathname.startsWith('/photos/') && PHOTO.test(name)) {
          readFile(path.join(photos, name)).then(
            (data) => {
              res.setHeader('content-type', name.endsWith('.webp') ? 'image/webp' : 'image/jpeg');
              res.end(data);
            },
            () => { res.statusCode = 404; res.end(); },
          );
          return;
        }
        next();
      });
    },
  };
}

// относительные пути: сайт работает и в корне домена, и в подпапке GitHub Pages
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [editor(mode)],
  server: { watch: { ignored: ['**/content/**', '**/public/photos/**'] } },
}));
