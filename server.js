import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { openStore, departments, stages, baseline } from './store.js';

const assets = {
  '/': ['index.html', 'text/html'],
  '/app.js': ['app.js', 'text/javascript'],
  '/style.css': ['style.css', 'text/css'],
};

async function body(req) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json')
    throw Object.assign(new Error('JSON required'), { status: 415 });
  let raw = '';
  req.setEncoding('utf8');
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 8192) throw Object.assign(new Error('Payload too large'), { status: 413 });
  }
  try {
    const obj = JSON.parse(raw);
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) return obj;
  } catch {}
  throw Object.assign(new Error('Invalid JSON object'), { status: 400 });
}

export function server(store) {
  return createServer(async (req, res) => {
    const send = (status, data, type = 'application/json') => {
      res.writeHead(status, {
        'Content-Type': type + '; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'",
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(type === 'application/json' ? JSON.stringify(data) : data);
    };
    try {
      const host = req.headers.host;
      if (
        !/^(127\.0\.0\.1|localhost):\d+$/.test(host) ||
        (req.headers.origin && req.headers.origin !== 'http://' + host)
      )
        return send(403, { error: 'Use the local application' });
      const url = new URL(req.url, 'http://' + host);
      const path = url.pathname;
      if (req.method === 'GET' && Object.hasOwn(assets, path)) {
        const [file, type] = assets[path];
        return send(200, readFileSync(new URL(file, import.meta.url)), type);
      }
      if (path === '/api/options' && req.method === 'GET')
        return send(200, { departments, stages, baseline });
      if (path === '/api/proposals') {
        if (req.method === 'GET')
          return send(200, store.report(Object.fromEntries(url.searchParams)));
        if (req.method === 'POST') return send(201, store.create(await body(req)));
      }
      const match = path.match(/^\/api\/proposals\/(\d+)$/);
      if (match) {
        const id = Number(match[1]);
        if (req.method === 'GET') return send(200, store.detail(id));
        if (req.method === 'PATCH') return send(200, store.update(id, await body(req)));
      }
      send(404, { error: 'Not found' });
    } catch (e) {
      if (!e.status) console.error(e);
      send(e.status || 500, { error: e.status ? e.message : 'Internal error' });
    }
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const store = openStore(process.env.DB_FILE || 'researchflow.sqlite');
  const app = server(store);
  app.listen(Number(process.env.PORT || 3030), '127.0.0.1', () =>
    console.log('ResearchFlow at http://127.0.0.1:' + app.address().port),
  );
  app.on('close', store.close);
}
