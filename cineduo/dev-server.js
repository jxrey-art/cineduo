// Local development server without dependencies: static files + the /api functions.
// Usage: node --env-file=.env dev-server.js
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import config from './api/config.js';
import video from './api/video.js';

const root = fileURLToPath(new URL('.', import.meta.url));
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
const api = { '/api/config': config, '/api/video': video };
const port = Number(process.env.PORT || 3000);

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (body) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)); };
  if (api[url.pathname]) { req.query = Object.fromEntries(url.searchParams); return api[url.pathname](req, res); }
  // only the public files are served: never .env, the database or the sources of the API
  const path = normalize(url.pathname === '/' ? '/index.html' : url.pathname);
  if (path !== '/index.html' && !/^\/(css|js|assets)\//.test(path)) return res.status(404).end('Not found');
  try {
    const file = await readFile(join(root, path));
    res.setHeader('Content-Type', types[extname(path)] || 'application/octet-stream');
    res.end(file);
  } catch { res.status(404).end('Not found'); }
}).listen(port, () => console.log(`CinéDuo: http://localhost:${port}`));
