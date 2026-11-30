// Bolke Sign server: zero npm dependencies, so `docker compose up` always starts.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { analyzeDocument, askDocument, provider } = require('./lib/llm');
const { samples } = require('./lib/samples');

loadDotEnv();

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_BODY = 2 * 1024 * 1024;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

// Reads .env if present. The app works without it.
function loadDotEnv() {
  const file = path.join(__dirname, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && !process.env[m[1]] && m[2] && !m[2].startsWith('your_')) {
      process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
}

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error('Body too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
      } catch (e) {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

const LANGS = ['hi', 'en', 'mr', 'ta', 'bn', 'te', 'gu', 'or', 'kn', 'pa', 'ml'];
const pickLang = (l) => (LANGS.includes(l) ? l : 'hi');

async function handleApi(req, res, url) {
  if (req.method === 'GET' && url.pathname === '/api/health') {
    return sendJson(res, 200, {
      ok: true,
      ai: provider() ? 'on' : 'off',
      provider: provider(),
      message: provider() ? 'AI key set' : 'AI key not set: running offline rule-based analysis'
    });
  }
  if (req.method === 'GET' && url.pathname === '/api/samples') {
    return sendJson(res, 200, samples);
  }
  if (req.method === 'POST' && url.pathname === '/api/analyze') {
    const body = await readBody(req);
    const text = String(body.text || '').trim();
    if (text.length < 20) return sendJson(res, 400, { error: 'too_short' });
    const result = await analyzeDocument(text, pickLang(body.lang));
    return sendJson(res, 200, result);
  }
  if (req.method === 'POST' && url.pathname === '/api/ask') {
    const body = await readBody(req);
    const question = String(body.question || '').trim();
    const text = String(body.text || '').trim();
    if (!question || !text) return sendJson(res, 400, { error: 'missing_question_or_text' });
    const result = await askDocument(question, text, pickLang(body.lang));
    return sendJson(res, 200, result);
  }
  return sendJson(res, 404, { error: 'not_found' });
}

function serveStatic(req, res, url) {
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      // Single-page app: unknown paths get the main screen.
      return fs.readFile(path.join(PUBLIC_DIR, 'index.html'), (e2, html) => {
        res.writeHead(e2 ? 404 : 200, { 'Content-Type': MIME['.html'] });
        res.end(e2 ? 'Not found' : html);
      });
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': rel === '/sw.js' ? 'no-cache' : 'public, max-age=300'
    });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    return serveStatic(req, res, url);
  } catch (err) {
    console.error('[server]', err.message);
    return sendJson(res, 500, { error: 'server_error', message: err.message });
  }
});

if (require.main === module) {
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Bolke Sign running on http://localhost:${PORT}`);
    console.log(provider() ? `AI: on (${provider()})` : 'AI: key not set, using offline rule-based analysis');
  });
}

module.exports = { server };
