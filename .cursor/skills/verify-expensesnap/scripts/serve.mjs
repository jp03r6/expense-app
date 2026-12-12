// Static server that behaves like Firebase Hosting for this repo: sends the headers from firebase.json
// and returns 404 for anything in hosting.ignore. (The Firebase emulator does NOT apply hosting.ignore.)
// Usage: node serve.mjs <port> <repoDir>
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const [port, root] = [Number(process.argv[2]), path.resolve(process.argv[3])];
const hosting = JSON.parse(fs.readFileSync(path.join(root, 'firebase.json'), 'utf8')).hosting;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.txt': 'text/plain' };

// Firebase glob -> RegExp. "**/" = any folders, "**" = anything, "*" = within one folder.
function glob(g) {
  const re = g
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*\//g, '<ANYDIRS>')
    .replace(/\*\*/g, '<ANY>')
    .replace(/\*/g, '[^/]*')
    .replaceAll('<ANYDIRS>', '(?:.*/)?')
    .replaceAll('<ANY>', '.*');
  return new RegExp('^' + re + '$');
}
const ignore = (hosting.ignore || []).map(glob);
const headerRules = (hosting.headers || []).map((r) => ({ re: glob(r.source.replace(/^\//, '')), headers: r.headers }));
// A path is ignored if it, or any parent folder, matches.
const isIgnored = (rel) => rel.split('/').some((_, i, a) => ignore.some((re) => re.test(a.slice(0, i + 1).join('/'))));

http.createServer((req, res) => {
  const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\//, '') || 'index.html';
  const file = path.join(root, rel);
  const notFound = () => { res.writeHead(404, { 'content-type': 'text/html' }); res.end('Page Not Found'); };
  if (path.relative(root, file).startsWith('..') || isIgnored(rel) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return notFound();
  const headers = { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' };
  const urlPath = req.url.split('?')[0].replace(/^\//, '');
  for (const r of headerRules) if (r.re.test(urlPath)) for (const h of r.headers) headers[h.key.toLowerCase()] = h.value;
  // Only difference from live: allow the two local emulator origins in connect-src, or the CSP blocks them.
  if (headers['content-security-policy']) headers['content-security-policy'] = headers['content-security-policy'].replace('connect-src', 'connect-src http://127.0.0.1:9099 http://127.0.0.1:8181');
  res.writeHead(200, headers);
  fs.createReadStream(file).pipe(res);
}).listen(port, '127.0.0.1', () => console.log('serving', root, 'on', port));
