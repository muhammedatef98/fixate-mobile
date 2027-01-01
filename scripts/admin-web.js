#!/usr/bin/env node
/**
 * Opens the admin area on this computer: `pnpm admin`, or a double click on
 * "Fixate Admin.command". Builds it when the code has changed, then serves it on
 * 127.0.0.1, which no other device on the network can reach.
 */
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const path = require('path');

const PORT = 8099;
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'web-build');
const SOURCES = [
  'app', 'assets', 'components', 'constants', 'contexts', 'hooks', 'i18n', 'lib', 'services', 'utils', 'web',
  'metro.config.js', 'babel.config.js', 'app.json', 'package.json', '.env', '.env.local',
];
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff2': 'font/woff2',
};
// The map frame inherits these rules, hence the map library and tiles.
const HEADERS = {
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' https://unpkg.com/leaflet@1.9.4/",
    "style-src 'self' 'unsafe-inline' https://unpkg.com/leaflet@1.9.4/ https://fonts.googleapis.com",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data: https://fonts.gstatic.com",
    "media-src 'self' data: blob: https:",
    "connect-src 'self' data: blob: https://*.supabase.co wss://*.supabase.co https://nominatim.openstreetmap.org",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join('; '),
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cache-Control': 'no-cache',
};

const newest = (target) => {
  const stat = fs.statSync(target, { throwIfNoEntry: false });
  if (!stat) return 0;
  if (!stat.isDirectory()) return stat.mtimeMs;
  return Math.max(stat.mtimeMs, ...fs.readdirSync(target).map((name) => newest(path.join(target, name))));
};

const buildIfNeeded = () => {
  const built = fs.statSync(path.join(OUT, 'index.html'), { throwIfNoEntry: false })?.mtimeMs ?? 0;
  if (built > Math.max(...SOURCES.map((s) => newest(path.join(ROOT, s))))) return;
  console.log('بجهّز آخر نسخة، ثواني…');
  const cli = require.resolve('expo/bin/cli', { paths: [ROOT] });
  execFileSync(process.execPath, [cli, 'export', '--platform', 'web', '--output-dir', OUT], {
    cwd: ROOT, stdio: 'inherit', env: { ...process.env, CI: '1' },
  });
};

const serve = (req, res) => {
  // A foreign name pointed at this machine must not reach the page.
  if (![`localhost:${PORT}`, `127.0.0.1:${PORT}`].includes(req.headers.host)) return res.writeHead(403).end();
  const index = path.join(OUT, 'index.html');
  let file = index;
  try {
    const wanted = path.join(OUT, decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
    if (wanted.startsWith(OUT + path.sep) && fs.statSync(wanted).isFile()) file = wanted;
  } catch {
    // Not a file: the page itself handles the address.
  }
  const stream = fs.createReadStream(file);
  stream.on('error', () => (res.headersSent ? res.destroy() : res.writeHead(500).end()));
  stream.on('open', () => {
    res.writeHead(200, { ...HEADERS, 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    stream.pipe(res);
  });
};

const open = () => {
  const url = `http://localhost:${PORT}`;
  console.log(`\nالإدارة شغالة: ${url}\nسيب النافذة دي مفتوحة، ولما تخلص اقفلها.`);
  if (!process.argv.includes('--no-open') && process.platform === 'darwin') spawn('open', [url]);
};

buildIfNeeded();
http
  .createServer(serve)
  .on('error', async (e) => {
    if (e.code !== 'EADDRINUSE') throw e;
    const page = await fetch(`http://127.0.0.1:${PORT}`).then((r) => r.text()).catch(() => '');
    if (page.includes('<title>Fixate</title>')) return open();
    console.error(`المنفذ ${PORT} مستخدم من برنامج تاني. اقفله وجرّب تاني.`);
    process.exit(1);
  })
  .listen(PORT, '127.0.0.1', open);
