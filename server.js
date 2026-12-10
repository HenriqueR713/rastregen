const http = require('http');
const fs = require('fs');
const path = require('path');
const { loadEnv } = require('./src/utils/env');
loadEnv();
const api = require('./src/services/pacotevicio');

const PUBLIC = path.join(__dirname, 'public');
const PORT = Number(process.env.PORT) || 3000;
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon' };

// limitador simples por IP (30 req/min) para proteger a cota da chave
const hits = new Map();
function limited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter(t => now - t < 60000);
  arr.push(now); hits.set(ip, arr);
  return arr.length > 30;
}

// Atrás do proxy do Render, remoteAddress é sempre o do proxy.
// O IP do visitante vem no primeiro valor de X-Forwarded-For.
function clientIp(req) {
  return String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '')
    .split(',')[0].trim();
}

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = decodeURIComponent(url.pathname);

  if (p === '/api/health') return send(res, 200, { ok: true, apiConfigured: api.isConfigured() });

  if (p.startsWith('/api/track/') && req.method === 'GET') {
    if (limited(clientIp(req))) return send(res, 429, { error: { code: 'local_rate_limited', message: 'Muitas consultas seguidas. Aguarde um minuto.' } });
    const code = p.slice('/api/track/'.length);
    const out = await api.track({ code, courier: url.searchParams.get('courier') || '', document: req.headers['x-tracking-document'] || '' });
    return send(res, out.status, out.body);
  }
  if (p.startsWith('/api/')) return send(res, 404, { error: { code: 'not_found', message: 'Rota inexistente.' } });

  // arquivos estáticos (com proteção contra path traversal)
  let file = path.normalize(path.join(PUBLIC, p === '/' ? 'index.html' : p));
  if (!file.startsWith(PUBLIC)) return send(res, 403, 'Proibido', 'text/plain');
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, 'Não encontrado', 'text/plain');
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': file.endsWith('sw.js') ? 'no-cache' : 'public, max-age=300' });
    res.end(data);
  });
});

server.listen(PORT, () => {
  console.log(`Rastreador rodando em http://localhost:${PORT}`);
  console.log(api.isConfigured() ? 'API PacoteVício: chave configurada.' : 'API PacoteVício: SEM chave (use o modo demonstração em Configurações).');
});