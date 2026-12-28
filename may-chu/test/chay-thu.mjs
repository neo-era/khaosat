// Máy chủ thử (thay Caddy): tĩnh + /api + /anh, cùng CSP với bản thật.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import { taoApp } from '../server/app.mjs'; import { csdl, BM, MK, TK, tieuDe } from './_chung.mjs'; import { nhap } from '../sync/nhap.mjs';
const P = 8790, goc = 'http://localhost:' + P, D = path.resolve('dist');
export const CSP = fs.readFileSync('deploy/Caddyfile.kehoach', 'utf8').match(/Content-Security-Policy "([^"]+)"/)[1];
const app = await taoApp({ dsn: await csdl(), biMat: BM, goc, thuMucAnh: fs.mkdtempSync(path.join(os.tmpdir(), 'a')), nhatKy: console.error });
await app.chay(ctx => { const ss = ctx.SpreadsheetApp.openById(); const t = (n, r) => { const s = ss.insertSheet(n); r.forEach(x => s.appendRow(x)); }; t('taikhoan', TK); tieuDe(ctx).forEach(([n, h]) => t(n, [h])); for (const [u, p] of Object.entries(MK)) ctx.__goi('setPassword', [u, p, false]); });
const H = ['STT', 'ngày khảo sát', 'Tuyến đường', 'Phường', 'Tủ điều khiển', 'Số lượng', 'Username', 'Submitted At'];
const dg = n => ['TCN-261101-A1B2', new Date('2026-11-01T02:00:00Z'), 'Nguyễn Huệ', 'Phường Sài Gòn', 'PE02', n, 'ktv01', '2026-11-01T02:00:00.000Z'];
await nhap(app.pool, [{ ten: '5. TCNoi', hang: [H, dg(4)] }]); await nhap(app.pool, [{ ten: '5. TCNoi', hang: [H, dg(6)] }]);
await new Promise(r => app.may.listen(8791, r));
const L = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.geojson': 'application/json' };
http.createServer((q, r) => { const u = new URL(q.url, goc);
  if (/^\/(api|anh)$/.test(u.pathname)) { const x = http.request({ port: 8791, path: q.url, method: q.method, headers: q.headers }, y => { r.writeHead(y.statusCode, y.headers); y.pipe(r); }); return q.pipe(x); }
  const f = path.join(D, u.pathname === '/' ? 'index.html' : path.normalize(u.pathname)); if (!f.startsWith(D) || !fs.existsSync(f)) { r.statusCode = 404; return r.end(); }
  r.writeHead(200, { 'Content-Type': L[path.extname(f)] || 'application/octet-stream', 'Content-Security-Policy': CSP }); fs.createReadStream(f).pipe(r); }).listen(P, () => console.log('SAN SANG'));
