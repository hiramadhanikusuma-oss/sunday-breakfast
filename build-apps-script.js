/* Bangun backend admin online: Google Apps Script + Google Sheet sebagai database.
   Hasil: folder apps-script/ (Code.gs + appsscript.json) untuk di-deploy sebagai Web App. */
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const OUT = path.join(ROOT, 'apps-script');
const PUBLIC_BASE = 'https://sunday-breakfast.vercel.app';

const index = fs.readFileSync(path.join(ROOT, 'public', 'admin', 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'public', 'admin', 'admin.css'), 'utf8');
const js = fs.readFileSync(path.join(ROOT, 'public', 'admin', 'admin.js'), 'utf8');
const seed = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'db.json'), 'utf8'));

if (js.includes('</script>') || css.includes('</style>')) {
  throw new Error('Aset admin mengandung tag penutup yang tidak boleh di-inline');
}

let html = index
  .replace('<link rel="stylesheet" href="/admin/admin.css">', () => '<style>\n' + css + '\n</style>')
  .replace(/<script src="\/admin\/admin\.js"><\/script>/g, '')
  .replace(/href="\/assets\//g, 'href="' + PUBLIC_BASE + '/assets/')
  .replace(/src="\/assets\//g, 'src="' + PUBLIC_BASE + '/assets/')
  /* Link ke website pelanggan harus absolut — kalau relatif ("/"), di dalam APK
     link ini mengarah ke script.google.com (bukan website pelanggan) dan gagal. */
  .replace('href="/"', 'href="' + PUBLIC_BASE + '/"')
  .replace('href="/?brand=1"', 'href="' + PUBLIC_BASE + '/?brand=1"')
  .replace('href="/PANDUAN_GDRIVE.txt"', 'href="' + PUBLIC_BASE + '/PANDUAN_GDRIVE.txt"')
  .replace('href="/api/db"', 'href="?r=/api/public"')
  .replace('</body>', () =>
    '<script>window.CONFIG = { appsScript:true, publicBase:' + JSON.stringify(PUBLIC_BASE) + ',' +
    ' apiBase:"__SCRIPT_URL__", driveUrl:"__SCRIPT_URL__" };</script>\n' +
    '<script>(function(){\n' + js + '\n})();</script>\n</body>');

const source = `/* =========================================================
   SUNDAY BREAKFAST — ADMIN ONLINE
   Database: Google Sheet "Sunday Breakfast — Database"
   Deploy: Web app, Execute as Me, Who has access Anyone
   Dibuat otomatis oleh build-apps-script.js — jangan edit manual.
   ========================================================= */

var ADMIN_HTML = __ADMIN_HTML__;
var SEED_JSON = __SEED_JSON__;
var NAMA_SHEET = 'db';
var SHEET_REKAP = 'Rekap Mingguan';
var NAMA_FOLDER = 'Sunday Breakfast — Laporan';

function doGet(e) {
  var p = (e && e.parameter) || {};
  var r = p.r || '';
  var token = p.token || '';
  /* API langsung (tanpa redirect) — untuk APK */
  if (r === '/api/admin/session') return json_({ auth: cekToken_(token) });
  if (r === '/api/data') {
    if (!cekToken_(token)) return json_({ error: 'Belum login' });
    return json_(bacaDB_());
  }
  if (r === '/api/login') {
    var body = (e && e.postData && e.postData.contents) ? JSON.parse(e.postData.contents) : {};
    return login_(body);
  }
  if (r === '/api/admin/login') {
    var body = (e && e.postData && e.postData.contents) ? JSON.parse(e.postData.contents) : {};
    return login_(body);
  }
  if (r === '/api/public') {
    var pub = bacaDB_();
    var dataPub = { settings: settingsPublik_(pub.settings), menu: pub.menu };
    var cb = String(p.callback || '');
    if (cb && /^[A-Za-z_$][\\w$]*$/.test(cb)) return teks_(cb + '(' + JSON.stringify(dataPub) + ');');
    return json_(dataPub);
  }
  if (r.indexOf('/api/export') === 0) {
    if (!cekToken_(token)) return json_({ error: 'Belum login' });
    var q = parseQuery_(r.split('?')[1] || '');
    return teks_(eksporCSV_(bacaDB_(), q.jenis || 'transaksi', q.dari || '', q.sampai || ''));
  }
  if (r.indexOf('/api/result') === 0) {
    var rid = parseQuery_(r.split('?')[1] || '').rid || p.rid || '';
    var prop = PropertiesService.getScriptProperties();
    var val = prop.getProperty('res_' + rid);
    if (!val) return json_({ error: 'Hasil tidak ditemukan' });
    prop.deleteProperty('res_' + rid);
    var cbRes = String(p.callback || '');
    if (cbRes && /^[A-Za-z_$][\\w$]*$/.test(cbRes)) return teks_(cbRes + '(' + val + ');');
    return teks_(val);
  }
  var url = '';
  try { url = ScriptApp.getService().getUrl() || ''; } catch (err) {}
  return HtmlService.createHtmlOutput(ADMIN_HTML.replace(/__SCRIPT_URL__/g, url))
    .setTitle('Sunday Breakfast — Admin')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function doPost(e) {
  var rid = '', out = {}, direct = false;
  try {
    var b = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var p = (e && e.parameter) || {};
    rid = b.rid || p.rid || '';
    direct = !!b.direct || !!p.direct;
    out = prosesPost_(b, p);
  } catch (err) {
    out = { error: String((err && err.message) || err) };
  }
  if (rid) {
    try { PropertiesService.getScriptProperties().setProperty('res_' + rid, JSON.stringify(out)); } catch (e) {}
  }
  /* Web app meng-redirect POST; hasil diambil lewat GET /api/result?rid=...
     APK (native) memakai direct:true supaya dapat hasil langsung tanpa redirect. */
  return json_(direct ? out : { ok: true });
}
function prosesPost_(b, p) {
  var r = b.r || p.r || '';
  var token = b.token || p.token || '';
  if (r === '/api/admin/session') return { auth: cekToken_(token) };
  if (r === '/api/admin/login') return login_(b.pin);
  if (r === '/api/order') return terimaPesanan_(b);
  if (r === 'drive') return simpanDrive_(b);
  if (!cekToken_(token)) return { error: 'Belum login' };
  if (r === '/api/admin/logout') return { ok: true };
  if (r === '/api/admin/data') return bacaDB_();
  if (r === '/api/admin/pesanan') return { pesanan: bacaDB_().pesanan || [] };
  if (r === '/api/admin/pesanan/status') return statusPesanan_(b);
  if (r === '/api/admin/pesanan/konfirmasi') return konfirmasiPesanan_(b);
  if (r === '/api/admin/pesanan/hapus') return hapusPesanan_(b);
  if (r === '/api/admin/save') return simpan_(b);
  if (r === '/api/admin/sheet') return sheetInfo_();
  if (r === '/api/admin/upload') return unggah_(b);
  if (r === '/api/admin/transaksi') return transaksi_(b);
  if (r === '/api/admin/transaksi/refund') return refund_(b);
  if (r === '/api/admin/transaksi/hapus') return hapusReceipt_(b);
  return { error: 'Rute tidak dikenal: ' + r };
}

/* ---------- UTIL ---------- */
function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
function teks_(s) {
  return ContentService.createTextOutput(s).setMimeType(ContentService.MimeType.TEXT);
}
function parseQuery_(q) {
  var out = {};
  String(q || '').split('&').forEach(function (bag) {
    if (!bag) return;
    var pas = bag.split('=');
    try { out[decodeURIComponent(pas[0])] = decodeURIComponent((pas[1] || '').replace(/\\+/g, ' ')); } catch (e) {}
  });
  return out;
}
function sha256_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s))
    .map(function (x) { return ('0' + ((x & 0xFF).toString(16))).slice(-2); }).join('');
}
/* Data untuk website pelanggan: jangan pernah kirim kredensial admin. */
function settingsPublik_(s) {
  var out = Object.assign({}, s || {});
  ['pin_hash', 'pin_salt', 'pin_admin'].forEach(function (k) { delete out[k]; });
  return out;
}
function cekToken_(token) {
  if (!token) return false;
  var p = PropertiesService.getScriptProperties();
  return token === p.getProperty('sunday_token') && Date.now() < Number(p.getProperty('sunday_exp') || 0);
}
function login_(pin) {
  var s = bacaDB_().settings || {};
  var pinBenar = s.pin_hash
    ? sha256_((s.pin_salt || '') + ':' + String(pin || '')) === s.pin_hash
    : String(s.pin_admin || '') === String(pin || '');
  if (!pinBenar) return { ok: false, error: 'PIN salah' };
  var token = Utilities.getUuid() + '-' + Utilities.getUuid();
  PropertiesService.getScriptProperties().setProperties({
    sunday_token: token,
    sunday_exp: String(Date.now() + 12 * 60 * 60 * 1000)
  });
  return { ok: true, token: token };
}
function csv_(rows) {
  return '\\uFEFF' + rows.map(function (row) {
    return row.map(function (v) {
      var s = String(v === null || v === undefined ? '' : v);
      return /[",\\n\\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }).join(',');
  }).join('\\r\\n');
}
function hppOf_(m) {
  /* Kalau ada HPP bahan baku per porsi dari Rekap Laba Mingguan (Excel), itu yang dipakai. */
  if (m && m.hpp_bahan !== undefined && m.hpp_bahan !== null && Number(m.hpp_bahan) > 0) return Number(m.hpp_bahan);
  var resep = Array.isArray(m.resep) ? m.resep : [];
  if (resep.length) return resep.reduce(function (a, r) {
    return a + (Number(r.qty) || 0) * (Number(r.harga) || 0);
  }, 0);
  return Number(m.hpp) || 0;
}
function kembalikanStok_(d, trx) {
  function tambah(id, jumlah) {
    var m = (d.menu || []).find(function (x) { return x.id === id; });
    if (!m || m.stok === null || m.stok === undefined) return;
    m.stok = Number(m.stok) + Number(jumlah);
    if (m.stok > 0) m.habis = false;
  }
  (trx.items || []).forEach(function (it) {
    tambah(it.menu_id, it.qty);
    if (it.pilihan && typeof it.pilihan === 'object') {
      Object.keys(it.pilihan).forEach(function (id) {
        tambah(id, Number(it.pilihan[id]) * Number(it.qty));
      });
    }
  });
}
function kurangiStok_(d, trx) {
  function kurangi(id, jumlah) {
    var m = (d.menu || []).find(function (x) { return x.id === id; });
    if (!m || m.stok === null || m.stok === undefined) return;
    m.stok = Math.max(0, Number(m.stok) - Number(jumlah));
    if (m.stok === 0) m.habis = true;
  }
  (trx.items || []).forEach(function (it) {
    kurangi(it.menu_id, it.qty);
    if (it.pilihan && typeof it.pilihan === 'object') {
      Object.keys(it.pilihan).forEach(function (id) {
        kurangi(id, Number(it.pilihan[id]) * Number(it.qty));
      });
    }
  });
}

/* ---------- DATABASE DI GOOGLE SHEET ---------- */
function initDb_() {
  var sh = sheetDB_();
  var id = PropertiesService.getScriptProperties().getProperty('sunday_sheet_id');
  return { ok: true, spreadsheet_id: id, url: 'https://docs.google.com/spreadsheets/d/' + id + '/edit', sheet: sh.getName() };
}
function sheetDB_() {
  var prop = PropertiesService.getScriptProperties();
  var id = prop.getProperty('sunday_sheet_id');
  var ss = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.create('Sunday Breakfast — Database');
  if (!id) prop.setProperty('sunday_sheet_id', ss.getId());
  var sh = ss.getSheetByName(NAMA_SHEET);
  if (!sh) {
    sh = ss.insertSheet(NAMA_SHEET);
    var seed = JSON.parse(SEED_JSON);
    var baris = [['collection', 'id', 'json']];
    baris.push(['meta', 'counter_nota', String(seed.counter_nota || 0)]);
    baris.push(['meta', 'counter_pesanan', String(seed.counter_pesanan || 0)]);
    baris.push(['settings', 'all', JSON.stringify(seed.settings || {})]);
    baris.push(['settings', 'pin_admin', String(seed.settings && seed.settings.pin_admin || '800008')]);
    (seed.bahan || []).forEach(function (x, i) { baris.push(['bahan', x.id || ('bahan_' + i), JSON.stringify(x)]); });
    (seed.menu || []).forEach(function (x, i) { baris.push(['menu', x.id || ('menu_' + i), JSON.stringify(x)]); });
    (seed.transaksi || []).forEach(function (x, i) { baris.push(['transaksi', x.id || ('trx_' + i), JSON.stringify(x)]); });
    sh.getRange(1, 1, baris.length, 3).setValues(baris);
  }
  return sh;
}
function bacaDB_() {
  var values = sheetDB_().getDataRange().getValues();
  var out = { settings: {}, menu: [], bahan: [], transaksi: [], pesanan: [], counter_nota: 0, counter_pesanan: 0 };
  for (var i = 1; i < values.length; i++) {
    var col = values[i][0], id = values[i][1], teks = values[i][2];
    if (!col) continue;
    if (col === 'meta') {
      if (id === 'counter_nota') out.counter_nota = Number(teks) || 0;
      if (id === 'counter_pesanan') out.counter_pesanan = Number(teks) || 0;
      continue;
    }
    if (col === 'settings' && id === 'pin_admin') {
      out.settings.pin_admin = String(teks || '');
      continue;
    }
    try {
      var v = JSON.parse(teks);
      if (col === 'settings') out.settings = Object.assign(out.settings, v);
      else if (col === 'bahan') out.bahan.push(v);
      else if (col === 'menu') out.menu.push(v);
      else if (col === 'transaksi') out.transaksi.push(v);
      else if (col === 'pesanan') out.pesanan.push(v);
    } catch (e) {}
  }
  /* Sheet lama belum punya baris pin_admin: tambahkan sekali saat dibaca. */
  if (!out.settings.pin_admin) {
    out.settings.pin_admin = '800008';
    try {
      var propPin = PropertiesService.getScriptProperties();
      if (!propPin.getProperty('pin_admin_tersimpan')) {
        tulisDB_(out);
        propPin.setProperty('pin_admin_tersimpan', '1');
      }
    } catch (e) {}
  }
  /* Sheet lama belum punya ongkos kurir: pakai nilai bawaan sampai diubah di Pengaturan Toko. */
  if (out.settings.ongkos_kurir === undefined || out.settings.ongkos_kurir === null) {
    var seedOngkir = (JSON.parse(SEED_JSON).settings || {}).ongkos_kurir;
    out.settings.ongkos_kurir = Number(seedOngkir || 10000);
  }
  /* Rekap mingguan: kalau tab "Rekap Mingguan" ada di spreadsheet, itulah sumber
     kebenarannya — user bisa edit langsung di Google Sheets. Kalau belum ada,
     buat tab-nya dari data yang tersimpan. */
  try {
    var rkSheet = bacaRekapSheet_();
    if (rkSheet) out.settings.rekap_mingguan = rkSheet;
    else if (out.settings.rekap_mingguan) tulisRekapSheet_(out.settings.rekap_mingguan);
  } catch (e) {}
  out.pesanan.sort(function (a, b) { return String(b.waktu || '').localeCompare(String(a.waktu || '')); });
  return out;
}

/* ---------- TAB "REKAP MINGGUAN" DI SPREADSHEET (bisa diedit langsung) ---------- */
function bacaRekapSheet_() {
  var ss = sheetDB_().getParent();
  var sh = ss.getSheetByName(SHEET_REKAP);
  if (!sh) return null;
  var v = sh.getDataRange().getValues();
  var rk = { kemasan: 350, op: [], items: [] };
  var mode = '', adaHeader = false;
  for (var i = 0; i < v.length; i++) {
    var a = String(v[i][0] === null || v[i][0] === undefined ? '' : v[i][0]).trim();
    var A = a.toUpperCase();
    if (!a) { mode = ''; continue; } /* baris kosong menutup bagian */
    if (A.indexOf('KEMASAN') === 0) { rk.kemasan = Number(v[i][1]) || 0; continue; }
    if (A === 'PRODUK') { mode = 'items'; adaHeader = true; continue; }
    if (A.indexOf('BIAYA OPERASIONAL') === 0) { mode = 'op'; continue; }
    if (A.indexOf('REKAP MINGGUAN') === 0) continue;
    if (mode === 'items') {
      rk.items.push({
        nama: a,
        qty: Number(v[i][1]) || 0,
        satuan: String(v[i][2] === null || v[i][2] === undefined ? 'pcs' : v[i][2]).trim() || 'pcs',
        harga: Number(v[i][3]) || 0,
        bahan: Number(v[i][4]) || 0
      });
    } else if (mode === 'op') {
      rk.op.push({ nama: a, jumlah: Number(v[i][1]) || 0 });
    }
  }
  return adaHeader ? rk : null;
}
function tulisRekapSheet_(rk) {
  var ss = sheetDB_().getParent();
  var sh = ss.getSheetByName(SHEET_REKAP) || ss.insertSheet(SHEET_REKAP);
  var baris = [['REKAP MINGGUAN — SUNDAY BREAKFAST'], []];
  baris.push(['Kemasan per unit (Rp)', Number(rk.kemasan) || 0]);
  baris.push([]);
  baris.push(['PRODUK', 'Terjual/minggu', 'Satuan', 'Harga/unit', 'Bahan baku/minggu']);
  (rk.items || []).forEach(function (x) {
    baris.push([x.nama || '', Number(x.qty) || 0, x.satuan || 'pcs', Number(x.harga) || 0, Number(x.bahan) || 0]);
  });
  baris.push([]);
  baris.push(['BIAYA OPERASIONAL MINGGUAN', 'Jumlah/minggu']);
  (rk.op || []).forEach(function (x) { baris.push([x.nama || '', Number(x.jumlah) || 0]); });
  var lebar = 5;
  sh.clearContents();
  sh.getRange(1, 1, baris.length, lebar).setValues(baris.map(function (r) {
    while (r.length < lebar) r.push('');
    return r;
  }));
  sh.getRange(1, 1).setFontWeight('bold').setFontSize(12);
  sh.getRange(5, 1, 1, 5).setFontWeight('bold');
  var barisOp = 7 + (rk.items || []).length; /* 1-based: header op setelah 1 baris kosong */
  sh.getRange(barisOp, 1, 1, 2).setFontWeight('bold');
  sh.getRange(6, 4, Math.max(1, (rk.items || []).length), 2).setNumberFormat('Rp#,##0');
  sh.getRange(barisOp + 1, 2, Math.max(1, (rk.op || []).length), 1).setNumberFormat('Rp#,##0');
  sh.autoResizeColumns(1, 5);
  return true;
}
function sheetInfo_() {
  var ss = sheetDB_().getParent();
  var sh = ss.getSheetByName(SHEET_REKAP);
  return {
    ok: true,
    url: 'https://docs.google.com/spreadsheets/d/' + ss.getId() + '/edit' + (sh ? '#gid=' + sh.getSheetId() : ''),
    sheet: SHEET_REKAP
  };
}
function tulisDB_(d) {
  var baris = [['collection', 'id', 'json']];
  baris.push(['meta', 'counter_nota', String(d.counter_nota || 0)]);
  baris.push(['meta', 'counter_pesanan', String(d.counter_pesanan || 0)]);
  baris.push(['settings', 'all', JSON.stringify(d.settings || {})]);
  baris.push(['settings', 'pin_admin', String(d.settings && d.settings.pin_admin || '800008')]);
  (d.bahan || []).forEach(function (x, i) { baris.push(['bahan', x.id || ('bahan_' + i), JSON.stringify(x)]); });
  (d.menu || []).forEach(function (x, i) { baris.push(['menu', x.id || ('menu_' + i), JSON.stringify(x)]); });
  (d.transaksi || []).forEach(function (x, i) { baris.push(['transaksi', x.id || ('trx_' + i), JSON.stringify(x)]); });
  (d.pesanan || []).forEach(function (x, i) { baris.push(['pesanan', x.id || ('ps_' + i), JSON.stringify(x)]); });
  var sh = sheetDB_();
  sh.clearContents();
  sh.getRange(1, 1, baris.length, 3).setValues(baris);
  return true;
}

/* ---------- PESANAN DARI WEBSITE PELANGGAN ---------- */
function terimaPesanan_(b) {
  var items = Array.isArray(b.items) ? b.items : [];
  if (!items.length) return { error: 'Keranjang kosong' };
  items = items.slice(0, 60).map(function (it) {
    return {
      menu_id: String(it.menu_id || ''),
      nama: String(it.nama || '').slice(0, 120),
      qty: Math.max(1, Number(it.qty) || 1),
      harga: Number(it.harga) || 0,
      mix: String(it.mix || '').slice(0, 240)
    };
  });
  var lock = LockService.getScriptLock();
  try { lock.waitLock(8000); } catch (e) { return { error: 'Pesanan sedang diproses, coba lagi' }; }
  try {
    var d = bacaDB_();
    d.counter_pesanan = (Number(d.counter_pesanan) || 0) + 1;
    var pesanan = {
      id: String(b.id || ('ps_' + Date.now().toString(36) + '_' + Utilities.getUuid().slice(0, 5))).slice(0, 80),
      no_pesanan: String(b.no_pesanan || ('PS-' + String(d.counter_pesanan).padStart(5, '0'))).slice(0, 40),
      waktu: new Date().toISOString(),
      nama: String(b.nama || '').slice(0, 120),
      hp: String(b.hp || '').slice(0, 40),
      metode: b.metode === 'kurir' ? 'kurir' : 'ambil',
      alamat: String(b.alamat || '').slice(0, 500),
      catatan: String(b.catatan || '').slice(0, 500),
      jam_ambil: String(b.jam_ambil || '').slice(0, 20),
      items: items,
      subtotal: Number(b.subtotal) || 0,
      ongkos_kurir: Math.max(0, Number(b.ongkos_kurir) || 0),
      total: Number(b.total) || 0,
      dikonfirmasi: false,
      status: 'baru',
      sumber: 'website'
    };
    if (!Array.isArray(d.pesanan)) d.pesanan = [];
    d.pesanan.unshift(pesanan);
    if (d.pesanan.length > 300) d.pesanan = d.pesanan.slice(0, 300);
    tulisDB_(d);
    return { ok: true, no_pesanan: pesanan.no_pesanan, id: pesanan.id };
  } finally {
    lock.releaseLock();
  }
}
function trxDariPesanan_(d, p) {
  d.counter_nota = (Number(d.counter_nota) || 0) + 1;
  var items = (p.items || []).map(function (it) {
    var menu = (d.menu || []).find(function (m) { return m.id === it.menu_id; });
    return {
      menu_id: String(it.menu_id || ''),
      nama: String(it.nama || '').slice(0, 120),
      qty: Math.max(1, Number(it.qty) || 1),
      harga: Number(it.harga) || 0,
      mix: String(it.mix || '').slice(0, 240),
      pilihan: (it.pilihan && typeof it.pilihan === 'object') ? it.pilihan : null,
      hpp: (it.hpp !== undefined && it.hpp !== null) ? Number(it.hpp) : hppOf_(menu || {})
    };
  });
  var trx = {
    id: 'trx_ps_' + String(p.id || Date.now().toString(36)).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 50),
    no_nota: String(p.no_pesanan || ('SB-' + String(d.counter_nota).padStart(5, '0'))).slice(0, 40),
    waktu: p.waktu || new Date().toISOString(),
    items: items,
    subtotal: Number(p.subtotal) || 0,
    ongkos_kurir: Number(p.ongkos_kurir) || 0,
    total: Number(p.total) || 0,
    hpp: items.reduce(function (a, it) { return a + Number(it.hpp || 0) * Number(it.qty || 1); }, 0),
    bayar: Number(p.total) || 0,
    kembalian: 0,
    metode: 'Cash',
    kasir: 'Pesanan: ' + (p.nama || '-'),
    sumber: 'pesanan',
    no_pesanan: p.no_pesanan || '',
    pelanggan: p.nama || '',
    hp: p.hp || '',
    metode_kirim: p.metode || 'ambil',
    jam_ambil: p.jam_ambil || '',
    alamat: p.alamat || '',
    catatan: p.catatan || '',
    refunded: false
  };
  if (!Array.isArray(d.transaksi)) d.transaksi = [];
  d.transaksi.unshift(trx);
  kurangiStok_(d, trx);
  p.trx_id = trx.id;
  return trx;
}
function hapusTrxDariPesanan_(d, p) {
  var id = p.trx_id;
  if (!id) return false;
  var i = (d.transaksi || []).findIndex(function (x) { return x.id === id; });
  delete p.trx_id;
  if (i < 0) return false;
  var trx = d.transaksi[i];
  if (!trx.refunded) kembalikanStok_(d, trx);
  d.transaksi.splice(i, 1);
  return true;
}
function statusPesanan_(b) {
  var id = String(b.id || '');
  var status = (b.status === 'selesai' || b.status === 'siap') ? b.status : 'baru';
  var lock = LockService.getScriptLock();
  try { lock.waitLock(8000); } catch (e) { return { error: 'Pesanan sedang diproses' }; }
  try {
    var d = bacaDB_();
    var p = (d.pesanan || []).find(function (x) { return x.id === id; });
    if (!p) return { error: 'Pesanan tidak ditemukan' };
    var pindah = false;
    if (status === 'selesai') {
      var sudah = p.trx_id && (d.transaksi || []).some(function (x) { return x.id === p.trx_id; });
      if (!sudah) { trxDariPesanan_(d, p); pindah = true; }
    } else if (status === 'baru') {
      hapusTrxDariPesanan_(d, p);
    }
    p.status = status;
    tulisDB_(d);
    return { ok: true, masuk_history: pindah, trx_id: p.trx_id || '' };
  } finally {
    lock.releaseLock();
  }
}
function konfirmasiPesanan_(b) {
  var id = String(b.id || '');
  var ongkir = Math.max(0, Number(b.ongkos_kurir) || 0);
  var lock = LockService.getScriptLock();
  try { lock.waitLock(8000); } catch (e) { return { error: 'Pesanan sedang diproses' }; }
  try {
    var d = bacaDB_();
    var p = (d.pesanan || []).find(function (x) { return x.id === id; });
    if (!p) return { error: 'Pesanan tidak ditemukan' };
    var subtotal = (p.items || []).reduce(function (a, it) {
      return a + (Number(it.harga) || 0) * (Number(it.qty) || 1);
    }, 0);
    p.subtotal = subtotal;
    p.ongkos_kurir = ongkir;
    p.total = subtotal + ongkir;
    p.dikonfirmasi = true;
    p.waktu_konfirmasi = new Date().toISOString();
    tulisDB_(d);
    return { ok: true, total: p.total, ongkos_kurir: ongkir };
  } finally {
    lock.releaseLock();
  }
}
function hapusPesanan_(b) {
  var id = String(b.id || '');
  var lock = LockService.getScriptLock();
  try { lock.waitLock(8000); } catch (e) { return { error: 'Pesanan sedang diproses' }; }
  try {
    var d = bacaDB_();
    var sebelum = (d.pesanan || []).length;
    d.pesanan = (d.pesanan || []).filter(function (p) { return p.id !== id; });
    if (d.pesanan.length === sebelum) return { error: 'Pesanan tidak ditemukan' };
    tulisDB_(d);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

/* ---------- API ADMIN ---------- */
function simpan_(b) {
  var d = bacaDB_();
  if (b.settings && typeof b.settings === 'object') {
    var boleh = ['nama_toko', 'tagline', 'alamat', 'maps_url', 'instagram', 'wa', 'logo',
      'warna_utama', 'warna_aksen', 'kertas_nota', 'hari_buka', 'printer', 'ongkos_kurir',
      'biaya_bulanan', 'karyawan', 'target_laba', 'target_biaya', 'target_hpp', 'susut', 'pajak',
      'kemasan_per_unit', 'rekap_mingguan'];
    boleh.forEach(function (k) {
      if (b.settings[k] !== undefined) d.settings[k] = b.settings[k];
    });
    /* Tulis juga ke tab "Rekap Mingguan" supaya bisa diedit langsung di Sheets. */
    if (b.settings.rekap_mingguan) {
      try { tulisRekapSheet_(b.settings.rekap_mingguan); } catch (e) {}
    }
  }
  if (b.pin_baru) {
    if (String(b.pin_baru).length < 4) return { error: 'PIN minimal 4 karakter' };
    d.settings.pin_hash = sha256_((d.settings.pin_salt || '') + ':' + String(b.pin_baru));
    d.settings.pin_admin = String(b.pin_baru); // terlihat di Sheet db → settings → pin_admin
  }
  /* Simpan satu item saja (dipakai auto-save stok): mencegah data lama di
     perangkat lain menimpa stok terbaru seluruh menu. */
  if (b.menu_item && b.menu_item.id) {
    var mi = b.menu_item;
    if (mi.stok !== null && mi.stok !== undefined && !isNaN(Number(mi.stok))) mi.habis = Number(mi.stok) <= 0;
    if (!Array.isArray(d.menu)) d.menu = [];
    var miIdx = -1;
    for (var mi2 = 0; mi2 < d.menu.length; mi2++) {
      if (d.menu[mi2] && d.menu[mi2].id === mi.id) { miIdx = mi2; break; }
    }
    if (miIdx >= 0) d.menu[miIdx] = mi; else d.menu.push(mi);
  }
  if (b.menu_hapus) {
    d.menu = (d.menu || []).filter(function (x) { return !x || x.id !== String(b.menu_hapus); });
  }
  if (Array.isArray(b.menu)) {
    /* Stok dan status habis selalu sinkron: stok 0 = habis, stok diisi ulang = otomatis aktif lagi. */
    b.menu.forEach(function (m) {
      if (m && m.stok !== null && m.stok !== undefined && !isNaN(Number(m.stok))) {
        m.habis = Number(m.stok) <= 0;
      }
    });
    d.menu = b.menu;
  }
  if (Array.isArray(b.bahan)) d.bahan = b.bahan;
  if (Array.isArray(b.transaksi)) d.transaksi = b.transaksi;
  if (Array.isArray(b.pesanan)) d.pesanan = b.pesanan;
  if (typeof b.counter_nota === 'number') d.counter_nota = b.counter_nota;
  if (typeof b.counter_pesanan === 'number') d.counter_pesanan = b.counter_pesanan;
  tulisDB_(d);
  return { ok: true };
}
function unggah_(b) {
  var m = /^data:image\\/(png|jpeg|jpg|webp);base64,(.+)$/i.exec(b.data || '');
  if (!m) return { error: 'Format gambar tidak didukung' };
  var ext = m[1].toLowerCase() === 'jpeg' ? 'jpg' : m[1].toLowerCase();
  var bytes = Utilities.base64Decode(m[2]);
  if (bytes.length > 8 * 1024 * 1024) return { error: 'Gambar maksimal 8 MB' };
  var nama = String(b.name || 'gambar').toLowerCase()
    .replace(/\\.(png|jpe?g|webp)$/i, '').replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '').slice(0, 60) || 'gambar';
  var file = DriveApp.createFile(Utilities.newBlob(bytes, 'image/' + ext, nama + '-' + Date.now() + '.' + ext));
  try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) {}
  return { ok: true, url: 'https://drive.google.com/uc?export=view&id=' + file.getId() };
}
function transaksi_(b) {
  var d = bacaDB_();
  if (!Array.isArray(b.items) || !b.items.length) return { error: 'Keranjang kosong' };
  d.counter_nota = (d.counter_nota || 0) + 1;
  var trx = {
    id: 'trx_' + Date.now().toString(36) + '_' + Utilities.getUuid().slice(0, 5),
    no_nota: 'SB-' + String(d.counter_nota).padStart(5, '0'),
    waktu: new Date().toISOString(),
    items: b.items,
    total: Number(b.total) || 0,
    hpp: Number(b.hpp) || 0,
    bayar: Number(b.bayar) || 0,
    kembalian: Number(b.kembalian) || 0,
    metode: b.metode || 'Cash',
    kasir: b.kasir || 'Admin',
    pelanggan: String(b.pelanggan || '').slice(0, 120),
    refunded: false
  };
  d.transaksi.unshift(trx);
  kurangiStok_(d, trx);
  tulisDB_(d);
  return { ok: true, transaksi: trx };
}
function refund_(b) {
  var d = bacaDB_();
  var trx = (d.transaksi || []).find(function (x) { return x.id === b.id; });
  if (!trx) return { error: 'Receipt tidak ditemukan' };
  if (trx.refunded) return { error: 'Receipt ini sudah direfund' };
  kembalikanStok_(d, trx);
  trx.refunded = true;
  trx.refund_at = new Date().toISOString();
  trx.refund_alasan = String(b.alasan || '').slice(0, 200);
  tulisDB_(d);
  return { ok: true, transaksi: trx };
}
function hapusReceipt_(b) {
  var d = bacaDB_();
  var i = (d.transaksi || []).findIndex(function (x) { return x.id === b.id; });
  if (i < 0) return { error: 'Receipt tidak ditemukan' };
  var trx = d.transaksi[i];
  if (!trx.refunded) kembalikanStok_(d, trx);
  d.transaksi.splice(i, 1);
  tulisDB_(d);
  return { ok: true };
}

/* ---------- EKSPOR CSV ---------- */
function eksporCSV_(d, jenis, dari, sampai) {
  var rows = [];
  if (jenis === 'transaksi') {
    rows = [['No Nota', 'Waktu', 'Kasir', 'Metode', 'Status', 'Menu', 'Isi Mix', 'Qty', 'Harga', 'HPP', 'Subtotal', 'Laba', 'Total', 'Bayar', 'Kembalian']];
    (d.transaksi || []).forEach(function (t) {
      var tgl = new Date(t.waktu);
      if (dari && tgl < new Date(dari)) return;
      if (sampai && tgl > new Date(sampai + 'T23:59:59')) return;
      (t.items || []).forEach(function (it) {
        rows.push([t.no_nota, t.waktu, t.kasir, t.metode, t.refunded ? 'Refund' : 'Lancar',
          it.nama, it.mix || '', it.qty, it.harga, it.hpp || 0, it.harga * it.qty,
          (it.harga - (it.hpp || 0)) * it.qty, t.total, t.bayar, t.kembalian]);
      });
    });
  } else if (jenis === 'rekap') {
    /* Rumus sama dengan file Excel Rekap_Laba_Mingguan:
       HPP/unit = (bahan baku + alokasi operasional proporsional + kemasan) / jumlah terjual */
    var s2 = d.settings || {};
    var kemasan = Number(s2.kemasan_per_unit !== undefined ? s2.kemasan_per_unit : 350);
    var bulanan2 = (s2.biaya_bulanan || []).reduce(function (a, x) {
      return a + (Number(x.jumlah) || 0) / (x.periode === 'tahunan' ? 12 : 1);
    }, 0);
    var gaji2 = (s2.karyawan || []).reduce(function (a, x) { return a + (Number(x.gaji) || 0); }, 0);
    var opMingguan = (bulanan2 + gaji2) / 4;
    var perMenu = {};
    (d.transaksi || []).forEach(function (t) {
      if (t.refunded) return;
      var tgl = new Date(t.waktu);
      if (dari && tgl < new Date(dari)) return;
      if (sampai && tgl > new Date(sampai + 'T23:59:59')) return;
      (t.items || []).forEach(function (it) {
        var m = (d.menu || []).find(function (x) { return x.id === it.menu_id; });
        var key = it.menu_id || ('n:' + it.nama);
        var e = perMenu[key] || (perMenu[key] = {
          nama: it.nama, harga: Number(it.harga) || (m ? Number(m.harga) : 0), qty: 0, bahan: 0
        });
        var qty = Number(it.qty) || 0;
        var hppBahan = (it.hpp !== undefined && it.hpp !== null) ? Number(it.hpp) : hppOf_(m || {});
        e.qty += qty;
        e.bahan += hppBahan * qty;
      });
    });
    var totalBahan = Object.keys(perMenu).reduce(function (a, k) { return a + perMenu[k].bahan; }, 0);
    rows = [['Produk', 'Jumlah Terjual', 'Satuan', 'Harga Jual/unit', 'Bahan Baku', 'Alokasi Operasional',
      'Kemasan', 'Total Biaya', 'HPP/unit', 'Laba/unit', 'Omzet', 'Laba Mingguan']];
    var tot = { qty: 0, bahan: 0, alokasi: 0, kem: 0, biaya: 0, omzet: 0, laba: 0 };
    Object.keys(perMenu).forEach(function (k) {
      var e = perMenu[k];
      var alokasi = totalBahan > 0 ? e.bahan / totalBahan * opMingguan : 0;
      var kem = e.qty * kemasan;
      var biaya = e.bahan + alokasi + kem;
      var hppUnit = e.qty > 0 ? biaya / e.qty : 0;
      var omzet = e.qty * e.harga;
      var laba = omzet - biaya;
      rows.push([e.nama, e.qty, 'pcs', e.harga, Math.round(e.bahan), Math.round(alokasi),
        Math.round(kem), Math.round(biaya), Math.round(hppUnit), Math.round(e.harga - hppUnit),
        Math.round(omzet), Math.round(laba)]);
      tot.qty += e.qty; tot.bahan += e.bahan; tot.alokasi += alokasi; tot.kem += kem;
      tot.biaya += biaya; tot.omzet += omzet; tot.laba += laba;
    });
    rows.push(['TOTAL', tot.qty, '', '', Math.round(tot.bahan), Math.round(tot.alokasi),
      Math.round(tot.kem), Math.round(tot.biaya), '', '', Math.round(tot.omzet), Math.round(tot.laba)]);
    rows.push([]);
    rows.push(['RINGKASAN', 'Nilai (Rp)']);
    rows.push(['Total omzet', Math.round(tot.omzet)]);
    rows.push(['Total bahan baku', Math.round(tot.bahan)]);
    rows.push(['Total biaya operasional/minggu', Math.round(opMingguan)]);
    rows.push(['Total kemasan', Math.round(tot.kem)]);
    rows.push(['Total biaya', Math.round(tot.biaya)]);
    rows.push(['Estimasi laba bersih', Math.round(tot.laba)]);
    rows.push(['Kemasan per pcs', kemasan]);
  } else if (jenis === 'ringkasan') {
    rows = [['Menu', 'Kategori', 'Terjual', 'Omzet', 'HPPtotal', 'Laba Kotor', 'Margin %', 'Stok']];
    (d.menu || []).forEach(function (m) {
      var qty = 0;
      (d.transaksi || []).forEach(function (t) {
        if (t.refunded) return;
        (t.items || []).forEach(function (it) { if (it.menu_id === m.id) qty += Number(it.qty); });
      });
      var hpp = hppOf_(m), omzet = qty * Number(m.harga), laba = omzet - qty * hpp;
      rows.push([m.nama, m.kategori, qty, omzet, qty * hpp, laba,
        omzet ? Math.round(laba / omzet * 100) : 0, m.stok === undefined ? '' : m.stok]);
    });
  } else if (jenis === 'menu') {
    /* HPP Penuh = HPP bahan + alokasi op (rasio dr penjualan 7 hari) + kemasan/pcs — sama dgn panel HPP & Excel */
    var s3 = d.settings || {};
    var kemasan3 = Number(s3.kemasan_per_unit !== undefined ? s3.kemasan_per_unit : 350);
    var bulanan3 = (s3.biaya_bulanan || []).reduce(function (a, x) { return a + (Number(x.jumlah) || 0) / (x.periode === 'tahunan' ? 12 : 1); }, 0);
    var gaji3 = (s3.karyawan || []).reduce(function (a, x) { return a + (Number(x.gaji) || 0); }, 0);
    var op3 = (bulanan3 + gaji3) / 4;
    var bahan7 = 0;
    (d.transaksi || []).forEach(function (t) {
      if (t.refunded) return;
      if (Date.now() - new Date(t.waktu).getTime() > 7 * 24 * 3600 * 1000) return;
      bahan7 += Number(t.hpp || 0);
    });
    var rasio3 = bahan7 > 0 ? op3 / bahan7 : 0;
    rows = [['Nama', 'Kategori', 'Harga Jual', 'HPP Bahan', 'HPP Penuh', 'Laba/Unit', 'Margin %', 'Status', 'Stok', 'Foto']];
    (d.menu || []).forEach(function (m) {
      var hpp = hppOf_(m);
      var hppP = Math.round(hpp * (1 + rasio3) + kemasan3);
      var labaU = Math.round(Number(m.harga) - hppP);
      rows.push([m.nama, m.kategori, m.harga, hpp, hppP, labaU,
        m.harga ? Math.round(labaU / Number(m.harga) * 100) : 0,
        m.habis ? 'Habis' : 'Tersedia', m.stok === undefined ? '' : m.stok, m.foto || '']);
    });
  } else if (jenis === 'resep') {
    rows = [['Menu', 'Bahan', 'Qty', 'Satuan', 'Harga Satuan', 'Subtotal HPP']];
    (d.menu || []).forEach(function (m) {
      (m.resep || []).forEach(function (r) {
        rows.push([m.nama, r.nama || '', r.qty, r.satuan || '', Number(r.harga) || 0,
          Number(r.qty) * (Number(r.harga) || 0)]);
      });
    });
  } else if (jenis === 'biaya') {
    rows = [['Jenis', 'Nama', 'Jumlah', 'Periode', 'Per Bulan']];
    ((d.settings || {}).biaya_bulanan || []).forEach(function (x) {
      rows.push(['Biaya', x.nama || '', Number(x.jumlah) || 0, x.periode || 'bulanan',
        (Number(x.jumlah) || 0) / (x.periode === 'tahunan' ? 12 : 1)]);
    });
    ((d.settings || {}).karyawan || []).forEach(function (x) {
      rows.push(['Karyawan', x.nama || '', Number(x.gaji) || 0, 'bulanan', Number(x.gaji) || 0]);
    });
  } else if (jenis === 'target') {
    var s = d.settings || {};
    var bulanan = (s.biaya_bulanan || []).reduce(function (a, x) {
      return a + (Number(x.jumlah) || 0) / (x.periode === 'tahunan' ? 12 : 1);
    }, 0);
    var gaji = (s.karyawan || []).reduce(function (a, x) { return a + (Number(x.gaji) || 0); }, 0);
    var biaya = bulanan + gaji || Number(s.target_biaya || 0);
    var laba = Number(s.target_laba || 0), pajak = Number(s.pajak || 0);
    var aktif = (d.menu || []).filter(function (m) { return m.aktif !== false && Number(m.harga) > 0; });
    var margin = aktif.length ? aktif.reduce(function (a, m) {
      return a + (Number(m.harga) - hppOf_(m)) / Number(m.harga);
    }, 0) / aktif.length : 0.4;
    var omzet = (laba + biaya) / Math.max(0.01, margin - pajak / 100);
    var rata = aktif.length ? aktif.reduce(function (a, m) { return a + Number(m.harga); }, 0) / aktif.length : 1;
    var pcs = omzet / rata, hari = Math.max(1, Number(s.hari_buka || 30));
    rows = [
      ['Keterangan', 'Nilai'],
      ['Target laba bersih / bulan', laba],
      ['Biaya tetap / bulan', biaya],
      ['Margin rata-rata (%)', Math.round(margin * 100)],
      ['Pajak UMKM (%)', pajak],
      ['Omzet target / bulan', Math.round(omzet)],
      ['Omzet target / hari', Math.round(omzet / hari)],
      ['Estimasi penjualan / bulan (pcs)', Math.round(pcs)],
      ['Estimasi penjualan / hari (pcs)', Math.round(pcs / hari)],
      ['Laba per pcs rata-rata', Math.round(omzet * margin / Math.max(1, pcs))]
    ];
  } else if (jenis === 'rekapexcel') {
    /* Export persis seperti file Excel Rekap_Laba_Mingguan (dari tab Rekap Mingguan). */
    var rk2 = (d.settings || {}).rekap_mingguan || {};
    var items2 = rk2.items || [];
    var op2 = rk2.op || [];
    var kem2 = Number(rk2.kemasan !== undefined && rk2.kemasan !== null ? rk2.kemasan : 350);
    var totalOp2 = op2.reduce(function (a, x) { return a + (Number(x.jumlah) || 0); }, 0);
    var totalBahan2 = items2.reduce(function (a, x) { return a + (Number(x.bahan) || 0); }, 0);
    rows = [['Produk', 'Jumlah terjual/minggu', 'Satuan', 'Harga jual per unit', 'Total bahan baku/minggu',
      'Alokasi Operasional', 'Kemasan', 'Total Biaya', 'HPP per unit', 'Laba per unit', 'Omzet', 'Laba mingguan']];
    var T2 = { qty: 0, bahan: 0, alokasi: 0, kem: 0, biaya: 0, omzet: 0, laba: 0 };
    items2.forEach(function (it) {
      var qty = Number(it.qty) || 0, harga = Number(it.harga) || 0, bahan = Number(it.bahan) || 0;
      var alokasi = totalBahan2 > 0 ? bahan / totalBahan2 * totalOp2 : 0;
      var kem = qty * kem2;
      var biaya = bahan + alokasi + kem;
      var hpp = qty > 0 ? biaya / qty : 0;
      var omzet = qty * harga;
      var laba = omzet - biaya;
      rows.push([it.nama || '', qty, it.satuan || 'pcs', harga, Math.round(bahan), Math.round(alokasi), Math.round(kem),
        Math.round(biaya), Math.round(hpp), Math.round(harga - hpp), Math.round(omzet), Math.round(laba)]);
      T2.qty += qty; T2.bahan += bahan; T2.alokasi += alokasi; T2.kem += kem;
      T2.biaya += biaya; T2.omzet += omzet; T2.laba += laba;
    });
    rows.push(['TOTAL', T2.qty, '', '', Math.round(T2.bahan), Math.round(T2.alokasi), Math.round(T2.kem),
      Math.round(T2.biaya), '', '', Math.round(T2.omzet), Math.round(T2.laba)]);
    rows.push([]);
    rows.push(['RINGKASAN MINGGUAN', 'Nilai (Rp)']);
    rows.push(['Total omzet', Math.round(T2.omzet)]);
    rows.push(['Total bahan baku', Math.round(T2.bahan)]);
    rows.push(['Total biaya operasional mingguan', Math.round(totalOp2)]);
    rows.push(['Total kemasan', Math.round(T2.kem)]);
    rows.push(['Total biaya', Math.round(T2.biaya)]);
    rows.push(['Estimasi laba bersih mingguan', Math.round(T2.laba)]);
    rows.push([]);
    rows.push(['RINCIAN BIAYA OPERASIONAL MINGGUAN', 'Jumlah (Rp)']);
    op2.forEach(function (x) { rows.push([x.nama || '', Number(x.jumlah) || 0]); });
    rows.push([]);
    rows.push(['CATATAN', '']);
    rows.push(['Angka ini estimasi awal.', 'Biaya saus sachet belum dimasukkan karena harga sachet belum tersedia.']);
    rows.push(['Beberapa rincian bahan baku masih estimasi.', 'Perlu diverifikasi.']);
    rows.push(['Cheese Ball menghasilkan 345 pcs.', 'Rekap memakai 43 porsi x 8 pcs; 1 pcs belum dihitung sebagai porsi terjual.']);
    rows.push(['Kemasan per unit', kem2]);
  }
  return csv_(rows);
}

/* ---------- LAPORAN KE DRIVE ---------- */
function simpanDrive_(b) {
  var email = String(b.email || '').trim();
  var nama = String(b.name || 'Laporan').replace(/[^\\w\\s\\-—]/g, '').trim() || 'Laporan';
  var isi = '\\uFEFF' + String(b.csv || '');
  var root = DriveApp.getRootFolder();
  var cari = root.getFoldersByName(NAMA_FOLDER);
  var folder = cari.hasNext() ? cari.next() : root.createFolder(NAMA_FOLDER);
  var namaFile = nama + '.csv';
  var cariFile = folder.getFilesByName(namaFile);
  var file;
  if (cariFile.hasNext()) { file = cariFile.next(); file.setContent(isi); }
  else { file = folder.createFile(namaFile, isi, MimeType.CSV); }
  if (email) { try { folder.addEditor(email); } catch (e) {} }
  return { ok: true, url: file.getUrl(), nama: namaFile };
}
`;

const code = source
  .replace('__ADMIN_HTML__', () => JSON.stringify(html))
  .replace('__SEED_JSON__', () => JSON.stringify(JSON.stringify(seed)));

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'Code.gs'), code);
fs.writeFileSync(path.join(OUT, 'appsscript.json'), JSON.stringify({
  timeZone: 'Asia/Makassar',
  dependencies: {},
  exceptionLogging: 'STACKDRIVER',
  runtimeVersion: 'V8',
  oauthScopes: [
    'https://www.googleapis.com/auth/spreadsheets',
    'https://www.googleapis.com/auth/drive'
  ],
  webapp: {
    executeAs: 'USER_DEPLOYING',
    access: 'ANYONE_ANONYMOUS'
  }
}, null, 2));

console.log('Backend online dibuat di apps-script/');
console.log('Admin HTML:', Math.round(html.length / 1024) + ' KB, seed menu:', (seed.menu || []).length);
