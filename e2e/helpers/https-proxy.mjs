// Místní HTTPS proxy před wrangler dev: service worker se v aplikaci registruje jen na https.
// Umí „vydat novou verzi“ (přepíše číslo verze v sw.js a v index.html) a simulovat výpadek serveru.
import https from 'node:https';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export async function startProxy({ port = 8843, target = 'http://127.0.0.1:8799' } = {}) {
  const dir = path.resolve('.wrangler/e2e-cert'); fs.mkdirSync(dir, { recursive: true });
  const key = path.join(dir, 'key.pem'), cert = path.join(dir, 'cert.pem');
  if (!fs.existsSync(cert)) execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '30', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost'], { stdio: 'ignore' });
  const state = { swVer: null, appVer: null, down: false, hits: [] };
  const server = https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, (req, res) => {
    state.hits.push({ url: req.url, t: Date.now() });
    if (state.down) { req.socket.destroy(); return }
    const u = new URL(req.url, target), headers = { ...req.headers, host: u.host }; delete headers['accept-encoding']; delete headers['if-none-match']; delete headers['if-modified-since'];
    const up = http.request(u, { method: req.method, headers }, (r) => {
      const chunks = []; r.on('data', c => chunks.push(c)); r.on('end', () => {
        let body = Buffer.concat(chunks); const p = u.pathname, h = { ...r.headers }; delete h['content-length']; delete h['transfer-encoding']; delete h['content-encoding'];
        if (p === '/app/sw.js' && state.swVer) body = Buffer.from(body.toString().replace(/stihnu-v\d+/, 'stihnu-v' + state.swVer));
        if ((p === '/app/' || p === '/app/index.html') && state.appVer) body = Buffer.from(body.toString().replace(/const APP_VER='\d+'/, "const APP_VER='" + state.appVer + "'"));
        if (state.swVer || state.appVer) delete h.etag;
        res.writeHead(r.statusCode, h); res.end(body) }) });
    up.on('error', () => { res.writeHead(502); res.end() }); req.pipe(up);
  });
  await new Promise(r => server.listen(port, '127.0.0.1', r));
  return { url: 'https://localhost:' + port, state, close: () => new Promise(r => server.close(r)) };
}
