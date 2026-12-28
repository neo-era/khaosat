// Dựng giao diện cho máy chủ từ mã nguồn repo neo-era/khaosat. Mỗi chỗ sửa phải khớp đúng, không thì dừng.
//   node web/build.mjs <thư mục repo> <thư mục ra> <SHA>
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const W = path.dirname(fileURLToPath(import.meta.url)), NM = path.join(W, '../node_modules');
const [src, ra, sha = 'dev'] = process.argv.slice(2);
if (!src || !ra) throw new Error('Thiếu tham số');
fs.rmSync(ra, { recursive: true, force: true }); fs.mkdirSync(ra, { recursive: true });
for (const f of fs.readdirSync(src)) if (/\.html$/.test(f) || ['js', 'css', 'assets', 'data', 'sw.js', 'manifest.json'].includes(f)) fs.cpSync(path.join(src, f), path.join(ra, f), { recursive: true });
const doc = f => fs.readFileSync(path.join(ra, f), 'utf8'), ghi = (f, s) => fs.writeFileSync(path.join(ra, f), s);
const thay = (f, a, b) => { const s = doc(f), n = typeof a === 'string' ? s.split(a).length - 1 : (s.match(new RegExp(a.source, a.flags.includes('g') ? a.flags : a.flags + 'g')) || []).length; if (n !== 1) throw new Error(`${f}: chỗ sửa khớp ${n} lần: ${String(a).slice(0, 70)}`); ghi(f, s.replace(a, () => b)); };

// Thư viện để trên máy chủ
fs.mkdirSync(path.join(ra, 'vendor/images'), { recursive: true });
const TV = { 'jspdf@2.5.1/dist/jspdf.umd.min.js': 'jspdf/dist/jspdf.umd.min.js', 'jspdf-autotable@3.7.1/dist/jspdf.plugin.autotable.min.js': 'jspdf-autotable/dist/jspdf.plugin.autotable.min.js',
  'html2canvas@1.4.1/dist/html2canvas.min.js': 'html2canvas/dist/html2canvas.min.js', 'xlsx@0.18.5/dist/xlsx.full.min.js': 'xlsx/dist/xlsx.full.min.js', 'jsqr@1.4.0/dist/jsQR.js': 'jsqr/dist/jsQR.js',
  'exceljs@4.4.0/dist/exceljs.min.js': 'exceljs/dist/exceljs.min.js', 'leaflet@1.9.4/dist/leaflet.js': 'leaflet/dist/leaflet.js', 'leaflet@1.9.4/dist/leaflet.css': 'leaflet/dist/leaflet.css',
  'leaflet.markercluster@1.5.3/dist/leaflet.markercluster.js': 'leaflet.markercluster/dist/leaflet.markercluster.js', 'leaflet.markercluster@1.5.3/dist/MarkerCluster.css': 'leaflet.markercluster/dist/MarkerCluster.css', 'leaflet.markercluster@1.5.3/dist/MarkerCluster.Default.css': 'leaflet.markercluster/dist/MarkerCluster.Default.css' };
for (const v of Object.values(TV)) fs.copyFileSync(path.join(NM, v), path.join(ra, 'vendor', path.basename(v)));
fs.cpSync(path.join(NM, 'leaflet/dist/images'), path.join(ra, 'vendor/images'), { recursive: true });
const tep = [...fs.readdirSync(ra).filter(f => /\.html$/.test(f)), ...fs.readdirSync(path.join(ra, 'js')).map(f => 'js/' + f)];
for (const f of tep) {
  let s = doc(f);
  s = s.replace(/https:\/\/(?:cdn\.jsdelivr\.net\/npm|unpkg\.com)\/([^'"\s`]+)/g, (_, u) => { if (!TV[u]) throw new Error(f + ': thư viện lạ ' + u); return 'vendor/' + path.basename(TV[u]); });
  if (f.endsWith('.html')) {
    if (s.includes('cdn.tailwindcss.com')) { s = s.replace(/[ \t]*<script[^>]*src="https:\/\/cdn\.tailwindcss\.com"[^>]*><\/script>\n?/, ''); s = s.replace('</head>', '  <link rel="stylesheet" href="css/tailwind.css">\n</head>'); }
    s = s.replace(/\s+(integrity|crossorigin)="[^"]*"/g, '');
  }
  ghi(f, s);
}

// Địa chỉ máy chủ + ảnh
thay('js/config.js', /appsScriptUrl: 'https:\/\/script\.google\.com[^']+'/, "appsScriptUrl: '/api'");
thay('js/config.js', "cloudinaryName: 'dmlsqbe8c'", "cloudinaryName: ''");
thay('js/api.js', "    console.warn('[upload] Drive lỗi → chuyển sang Cloudinary:', err.message);", "    throw err;   // bản máy chủ: ảnh chỉ lưu trên máy chủ, không đẩy sang dịch vụ ngoài\n    console.warn('[upload]', err.message);");
// Ảnh / tệp lớn: gửi token ở header để máy chủ kiểm trước khi nhận
thay('js/api.js', "headers: { 'Content-Type': 'text/plain;charset=utf-8' },", "headers: { 'Content-Type': 'text/plain;charset=utf-8', ...(body && body.token ? { 'X-Token': body.token } : {}) },");
thay('js/drive-url.js', "return m ? `https://lh3.googleusercontent.com/d/${m[1]}=w1600` : String(url || '');", "return m ? `/anh?id=${m[1]}` : String(url || '');");
// Bấm mở ảnh cũ (link Drive) cũng mở ảnh trên máy chủ
thay('js/utils.js', "  const u = String(url == null ? '' : url).trim();", "  const u0 = String(url == null ? '' : url).trim();\n  const dr = u0.match(/^https:\\/\\/drive\\.google\\.com\\/uc\\?export=view&id=([A-Za-z0-9_-]+)$/);\n  const u = dr ? location.origin + '/anh?id=' + dr[1] : u0;");

// Service worker: không lưu tạm /api, /anh; HTML/JS theo phiên bản mới
const pb = (doc('sw.js').match(/khaosat-(v\d+)/) || [])[1];
thay('sw.js', /const CACHE_NAME = '[^']+'/, `const CACHE_NAME = 'khaosat-${pb}-mc1-${sha.slice(0, 7)}'`);
thay('sw.js', "  if (url.includes('script.google.com') ||", "  const dg = new URL(url);\n  if (dg.origin === location.origin && (/^\\/(api|anh|healthz)\\b/.test(dg.pathname))) return;\n  if (event.request.method !== 'GET') return;\n  if (url.includes('script.google.com') ||");
thay('sw.js', "  './js/offline-queue.js'\n];", "  './js/offline-queue.js',\n  './css/tailwind.css', './css/style.css', './xungdot.html', './js/xungdot.js', './lienket.html', './js/lienket.js', './js/may-chu.js',\n" +
  [...new Set(Object.values(TV))].map(v => `  './vendor/${path.basename(v)}'`).join(',\n') + "\n];");
// Mở form.html?type=… khi mất mạng: bỏ phần ?… khi tìm trang đã lưu
thay('sw.js', "  event.respondWith(\n    caches.match(event.request).then(cached => {\n      const fetchPromise", "  event.respondWith(\n    caches.match(event.request, { ignoreSearch: event.request.mode === 'navigate' }).then(cached => {\n      const fetchPromise");
// Chữ hiện cho người dùng
for (const f of tep) { const x = doc(f); const y = x.replace(/gửi thành công vào Google Sheets/g, 'lưu vào máy chủ').replace(/Đã lưu vào Google Sheets/g, 'Đã lưu vào máy chủ'); if (x !== y) ghi(f, y); }
for (const f of ['recent.html', 'bangron.html', 'bbht.html']) ghi(f, doc(f).replace(/Google Sheets/g, 'máy chủ'));
thay('manifest.json', '"orientation": "portrait"', '"orientation": "any"');

// Trang riêng của bản máy chủ
for (const f of ['xungdot.html', 'xungdot.js', 'lienket.html', 'lienket.js', 'may-chu.js', 'may-chu-taikhoan.js']) fs.copyFileSync(path.join(W, f), path.join(ra, f.endsWith('.html') ? f : 'js/' + f));
thay('index.html', '</body>', '<script type="module" src="js/may-chu.js"></script>\n</body>');
thay('login.html', '</body>', '<p class="fixed bottom-0 inset-x-0 text-center text-xs text-gray-700 p-3">Bản máy chủ LAVIPCO. Dữ liệu nhập ở đây không hiện ở bản cũ.</p>\n</body>');
// Tài khoản dùng chung taikhoan.lavipco.com (docs/accounts-tich-hop.md của lighting-survey): không còn tài khoản riêng
const TK = 'https://taikhoan.lavipco.com', TK_CHUNG = TK + '/dang-nhap?app=kehoach&quay_ve=' + encodeURIComponent('https://kehoach.lavipco.com/login.html');
thay('login.html', "    const existing = getCurrentUser();", "    import { vaoBangMa, trangDangNhapChung } from './js/may-chu-taikhoan.js';\n    if (await vaoBangMa()) throw new Error('đang chuyển trang');\n    const existing = getCurrentUser();");
thay('login.html', "        } catch (err) {\n          showError(String(err.message || err));", "        } catch (err) {\n          if (/Mật khẩu tạm/.test(String(err && err.message))) { location.href = trangDangNhapChung(); return; }\n          showError(String(err.message || err));");
thay('login.html', 'Bản máy chủ LAVIPCO. Dữ liệu nhập ở đây không hiện ở bản cũ.</p>', `Bản máy chủ LAVIPCO. Dữ liệu nhập ở đây không hiện ở bản cũ.<br>Đăng nhập bằng tài khoản LAVIPCO (cấp tại taikhoan.lavipco.com) · <a class="underline text-blue-700" href="${TK_CHUNG}">Trang đăng nhập chung</a></p>`);
thay('index.html', '<a href="users.html" class="mi">', `<a href="${TK}/" class="mi">`);
thay('users.html', '</head>', `  <script>location.replace('${TK}/');</script>\n</head>`);
thay('sw.js', "'./js/may-chu.js',", "'./js/may-chu.js', './js/may-chu-taikhoan.js',");

fs.writeFileSync(path.join(W, '.tw.cjs'), `module.exports={content:[${JSON.stringify(ra + '/*.html')},${JSON.stringify(ra + '/js/*.js')}]}`);
fs.writeFileSync(path.join(W, '.tw.css'), '@tailwind base;@tailwind components;@tailwind utilities;');
execFileSync(path.join(NM, '.bin/tailwindcss'), ['-c', path.join(W, '.tw.cjs'), '-i', path.join(W, '.tw.css'), '-o', path.join(ra, 'css/tailwind.css'), '--minify'], { stdio: 'pipe' });
for (const f of fs.readdirSync(path.join(ra, 'js'))) execFileSync('node', ['--check', '--input-type=module'], { input: doc('js/' + f) });
const con = tep.filter(f => /script\.google\.com\/macros|cdn\.tailwindcss|lh3\.google|unpkg\.com\/|jsdelivr/.test(doc(f))); if (con.length) throw new Error('Còn gọi nguồn cũ: ' + con);
ghi('phien-ban.json', JSON.stringify({ nguon: 'neo-era/khaosat', sha }));
console.log('Đã dựng', ra);
