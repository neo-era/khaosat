// Kho dữ liệu: nạp các bảng từ PostgreSQL vào bộ nhớ, cho mã nghiệp vụ dùng như "sheet",
// rồi ghi các thay đổi trong MỘT giao dịch. Lỗi giữa chừng → không ghi gì, nạp lại từ CSDL.
import { ma, giai, khoaDong } from './khoa.mjs';

/** Google Sheets tự đổi chuỗi gõ vào ô: ngày, số, TRUE/FALSE, dấu ' đứng đầu. Làm giống để dữ liệu 2 bản cùng dạng. */
export function nhanO(v, laChu) {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string') return v;
  if (v[0] === "'") return v.slice(1);
  if (laChu) return v;
  let m = v.match(/^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):(\d{2})(?::(\d{2}))?)?$/);
  if (m) {
    const [y, mo, d, h, mi, s] = m.slice(1).map(x => +(x || 0));
    const t = new Date(Date.UTC(y, mo - 1, d) + ((h * 60 + mi) * 60 + s) * 1000 - 7 * 3600e3);
    if (mo >= 1 && mo <= 12 && d >= 1 && new Date(Date.UTC(y, mo - 1, d)).getUTCDate() === d && h < 24 && mi < 60 && s < 60) return t;
    return v;
  }
  // "0123" giữ dạng chữ (Sheets bỏ số 0 đầu — bản mới không làm mất)
  if (/^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(v)) return Number(v);
  if (/^true$/i.test(v)) return true;
  if (/^false$/i.test(v)) return false;
  return v;
}

/** Bảng mà mã nghiệp vụ đọc ô bằng String(): giữ dạng chữ để ngày hiện đúng (bản cũ hiện 'Mon Nov 09 2026…'). */
const TOAN_CHU = new Set(['tailieu']);

export class Bang {
  constructor(ten, { cot = [], cotChu = [], coTieuDe = false, dong = [], moi = false } = {}) {
    this.ten = ten; this.coTieuDe = coTieuDe; this.cot = cot; this.cotChu = new Set(cotChu);
    this.dong = dong;                       // [{ thuTu, o, khoa }]
    this.moi = moi; this.doiDau = moi; this.sua = new Set(); this.doi = new Set(); this.them = new Set(); this.xoa = [];
    this.max = dong.reduce((m, r) => Math.max(m, r.thuTu), 0);
  }
  get bay() { return this.moi || this.doiDau || this.sua.size || this.doi.size || this.them.size || this.xoa.length; }
  _them(o) { const r = { thuTu: ++this.max, o, khoa: null }; this.dong.push(r); this.them.add(r); return r; }
  _chu(c) { return TOAN_CHU.has(this.ten) || this.cotChu.has(c); }
  _cham(r) { if (!this.them.has(r)) this.sua.add(r); }
  _rong() { return this.cot.length; }
  _hang() { return (this.coTieuDe ? 1 : 0) + this.dong.length; }
  _doc(r, c) { const o = r === 1 ? (this.coTieuDe ? this.cot : []) : (this.dong[r - 2] || {}).o || []; const v = o[c - 1]; return v === undefined || v === null ? '' : v; }
  _ghi(r, c, v) {
    v = nhanO(v, this._chu(c));
    if (r === 1) { while (this.cot.length < c) this.cot.push(''); this.cot[c - 1] = String(v); this.coTieuDe = true; this.doiDau = true; return; }
    while (this.dong.length < r - 1) this._them([]);
    while (this.cot.length < c) { this.cot.push(''); this.doiDau = true; }
    const d = this.dong[r - 2]; while (d.o.length < c) d.o.push('');
    d.o[c - 1] = v; this._cham(d);
  }
  _chenCot(viTri, n) {
    const f = a => { while (a.length < viTri) a.push(''); a.splice(viTri, 0, ...Array(n).fill('')); };
    const cuoi = viTri >= this.cot.length;
    f(this.cot); this.doiDau = true;
    if (cuoi) return;                       // thêm cột ở cuối: không đụng dòng nào
    this.dong.forEach(d => { f(d.o); if (!this.them.has(d)) this.doi.add(d); });   // dời cột ≠ sửa nội dung
    this.cotChu = new Set([...this.cotChu].map(c => c > viTri ? c + n : c));
  }
  _xoaHang(r, n) {
    if (r < 2) throw new Error('Không xoá dòng tiêu đề');
    this.dong.splice(r - 2, n).forEach(d => { if (!this.them.delete(d)) { this.sua.delete(d); this.doi.delete(d); this.xoa.push(d); } });
  }
  /** Mặt nạ API của Google Sheets — đủ các hàm mã nghiệp vụ gọi. */
  matNa() {
    if (this._mn) return this._mn;
    const b = this;
    const vung = (r, c, nr = 1, nc = 1) => {
      const g = {
        getRow: () => r, getColumn: () => c,
        getValue: () => b._doc(r, c),
        getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => b._doc(r + i, c + j))),
        setValue: v => { b._ghi(r, c, v); return g; },
        setValues: vs => {
          if (vs.length !== nr || vs.some(x => x.length !== nc)) throw new Error('setValues: sai kích thước vùng');
          vs.forEach((x, i) => x.forEach((v, j) => b._ghi(r + i, c + j, v))); return g;
        },
        setNumberFormat: f => { if (f === '@') for (let j = 0; j < nc; j++) if (!b.cotChu.has(c + j)) { b.cotChu.add(c + j); b.doiDau = true; } return g; },
        clearContent: () => { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) if (r + i <= b._hang()) b._ghi(r + i, c + j, ''); return g; },
        setDataValidation: () => g
      };
      return g;
    };
    return this._mn = {
      getName: () => b.ten, getSheetId: () => 0,
      getLastRow: () => b._hang(), getLastColumn: () => b._rong(),
      getMaxRows: () => b._hang() + 1000, getMaxColumns: () => Math.max(26, b._rong()),
      getRange: vung, getDataRange: () => vung(1, 1, Math.max(1, b._hang()), Math.max(1, b._rong())),
      appendRow: a => { const r = b._hang() + 1; if (!a.length) return; if (r === 1) a.forEach((v, j) => b._ghi(1, j + 1, v));
        else { while (b.cot.length < a.length) { b.cot.push(''); b.doiDau = true; } b._them(a.map((v, j) => nhanO(v, b._chu(j + 1)))); } },
      deleteRow: r => b._xoaHang(r, 1), deleteRows: (r, n) => b._xoaHang(r, n),
      insertColumnAfter: c => b._chenCot(c, 1), insertColumnsAfter: (c, n) => b._chenCot(c, n), insertColumnBefore: c => b._chenCot(c - 1, 1),
      createTextFinder: t => { const f = { matchEntireCell: () => f, findNext: () => {
        for (let i = 1; i <= b._hang(); i++) for (let j = 1; j <= b._rong(); j++) if (String(b._doc(i, j)) === String(t)) return vung(i, j);
        return null; } }; return f; },
      setFrozenRows() {}, setColumnWidth() {}, getConditionalFormatRules: () => [], setConditionalFormatRules() {}
    };
  }
}

export class Kho {
  constructor(pool) { this.pool = pool; this.rev = -1; this.bang = new Map(); this.tt = {}; this.ttGoc = {}; this.boBang = new Set(); this.mail = []; this.tepMoi = []; this.tepDoi = new Map(); this.tep = new Map(); this.sauGhi = []; }

  async nap(c) {
    const { rows: [p] } = await c.query('SELECT rev FROM phien_ban');
    if (p.rev === this.rev) return false;
    this.bang.clear();
    const m = new Map();
    for (const b of (await c.query('SELECT * FROM bang ORDER BY thu_tu')).rows) m.set(b.ten, { ...b, dong: [] });
    for (const d of (await c.query('SELECT bang, thu_tu, khoa, o FROM dong ORDER BY bang, thu_tu')).rows) m.get(d.bang).dong.push({ thuTu: Number(d.thu_tu), khoa: d.khoa, o: giai(d.o) });
    for (const [t, b] of m) this.bang.set(t, new Bang(t, { cot: b.cot, cotChu: b.cot_chu, coTieuDe: b.co_tieu_de, dong: b.dong }));
    this.tt = Object.fromEntries((await c.query('SELECT khoa, gia_tri FROM thuoc_tinh')).rows.map(r => [r.khoa, r.gia_tri]));
    this.ttGoc = { ...this.tt };
    this.tep = new Map((await c.query('SELECT id, mime, thu_muc, da_xoa FROM tep')).rows.map(r => [r.id, r]));
    this.boBang.clear(); this.mail = []; this.tepMoi = []; this.tepDoi.clear(); this.sauGhi = [];
    this.rev = p.rev;
    return true;
  }
  get bay() {
    return this.boBang.size || this.mail.length || this.tepMoi.length || this.tepDoi.size || [...this.bang.values()].some(b => b.bay) ||
      Object.keys({ ...this.tt, ...this.ttGoc }).some(k => this.tt[k] !== this.ttGoc[k]);
  }
  async ghi(c) {
    for (const t of this.boBang) await c.query('DELETE FROM bang WHERE ten=$1', [t]);
    for (const b of this.bang.values()) {
      if (!b.bay) continue;
      if (b.moi || b.doiDau) await c.query(`INSERT INTO bang(ten, cot, cot_chu, co_tieu_de) VALUES ($1,$2,$3,$4)
        ON CONFLICT (ten) DO UPDATE SET cot=$2, cot_chu=$3, co_tieu_de=$4`, [b.ten, JSON.stringify(b.cot), JSON.stringify([...b.cotChu]), b.coTieuDe]);
      for (const d of b.xoa) {
        await c.query('DELETE FROM dong WHERE bang=$1 AND thu_tu=$2', [b.ten, d.thuTu]);
        if (d.khoa) await c.query('INSERT INTO dong_da_xoa(bang, khoa) VALUES ($1,$2) ON CONFLICT DO NOTHING', [b.ten, d.khoa]);
      }
      for (const d of b.sua) {
        d.khoa = khoaDong(b.ten, b.cot, d.o);
        await c.query('UPDATE dong SET o=$3, khoa=$4, sua_luc=now(), updated_at=now() WHERE bang=$1 AND thu_tu=$2', [b.ten, d.thuTu, JSON.stringify(ma(d.o)), d.khoa]);
      }
      for (const d of b.doi) if (!b.sua.has(d)) await c.query('UPDATE dong SET o=$3, updated_at=now() WHERE bang=$1 AND thu_tu=$2', [b.ten, d.thuTu, JSON.stringify(ma(d.o))]);
      const them = [...b.them];
      them.forEach(d => { d.khoa = khoaDong(b.ten, b.cot, d.o); });
      for (let i = 0; i < them.length; i += 1000) await c.query(`INSERT INTO dong(bang, thu_tu, khoa, o)
        SELECT $1, x.t, x.k, x.o FROM jsonb_to_recordset($2::jsonb) AS x(t bigint, k text, o jsonb)`,
        [b.ten, JSON.stringify(them.slice(i, i + 1000).map(d => ({ t: d.thuTu, k: d.khoa, o: ma(d.o) })))]);
    }
    for (const k of new Set([...Object.keys(this.tt), ...Object.keys(this.ttGoc)])) {
      if (this.tt[k] === this.ttGoc[k]) continue;
      if (this.tt[k] === undefined) await c.query('DELETE FROM thuoc_tinh WHERE khoa=$1', [k]);
      else await c.query('INSERT INTO thuoc_tinh(khoa, gia_tri) VALUES ($1,$2) ON CONFLICT (khoa) DO UPDATE SET gia_tri=$2, updated_at=now()', [k, this.tt[k]]);
    }
    for (const m of this.mail) await c.query('INSERT INTO hang_cho_mail(den, tieu_de, html) VALUES ($1,$2,$3)', [m.den, m.tieuDe, m.html]);
    for (const t of this.tepMoi) await c.query('INSERT INTO tep(id, mime, thu_muc, ten, kich_thuoc, sha256) VALUES ($1,$2,$3,$4,$5,$6)', [t.id, t.mime, t.thu_muc, t.ten, t.kich_thuoc, t.sha256]);
    for (const [id, xoa] of this.tepDoi) await c.query('UPDATE tep SET da_xoa=$2 WHERE id=$1', [id, xoa]);
    for (const [q, t] of this.sauGhi) await c.query(q, t);
    const { rows: [p] } = await c.query('UPDATE phien_ban SET rev=rev+1 RETURNING rev');
    return p.rev;
  }
  /** Gọi SAU khi COMMIT thành công. */
  xong(rev) {
    for (const b of this.bang.values()) { b.moi = b.doiDau = false; b.sua.clear(); b.doi.clear(); b.them.clear(); b.xoa = []; }
    this.ttGoc = { ...this.tt }; this.boBang.clear(); this.mail = []; this.tepMoi = []; this.tepDoi.clear(); this.sauGhi = []; this.rev = rev;
  }
  /** Bỏ mọi thay đổi trong bộ nhớ → lần sau nạp lại từ CSDL. */
  huy() { this.rev = -1; }

  soBang() {
    const k = this;
    return {
      getSheetByName: n => k.bang.has(n) ? k.bang.get(n).matNa() : null,
      insertSheet: n => { if (k.bang.has(n)) throw new Error('Đã có bảng ' + n); const b = new Bang(n, { moi: true }); k.bang.set(n, b); return b.matNa(); },
      deleteSheet: s => { const n = s.getName(); if (!k.bang.get(n)?.moi) k.boBang.add(n); k.bang.delete(n); },
      getSheets: () => [...k.bang.values()].map(b => b.matNa())
    };
  }
}
