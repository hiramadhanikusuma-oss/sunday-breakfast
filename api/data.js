// Backend API Admin (Vercel Functions)
// Database: Google Sheets via Apps Script + JWT Token

const SPREADSHEET_ID = '1JdzwS0NfOqtA9saQu1FCVHUssM9Jc3kX6rkybkO7dAc';
const PIN_ADMIN = '800008';
const JWT_SECRET = 'sunday_admin_secret_2026';
import { google } from 'googleapis';

// Helper: Baca sheets
async function bacaSheets() {
  const auth = new google.auth.GoogleAuth({
    credentials: JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT || '{}'),
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
  const sheets = google.sheets({ version: 'v4', auth });
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: 'db!A:C'
  });
  const hasil = { settings: {}, menu: [], bahan: [], transaksi: [], pesanan: [], counter_nota: 0 };
  for (let i = 1; i < (res.data.values?.length || 0); i++) {
    const [col, id, teks] = res.data.values[i] || [];
    if (!col) continue;
    try {
      const v = JSON.parse(teks || '{}');
      if (col === 'settings') Object.assign(hasil.settings, v);
      else if (col === 'menu') hasil.menu.push(v);
      else if (col === 'bahan') hasil.bahan.push(v);
      else if (col === 'transaksi') hasil.transaksi.push(v);
      else if (col === 'pesanan') hasil.pesanan.push(v);
      else if (id === 'counter_nota') hasil.counter_nota = Number(teks) || 0;
    } catch (e) {}
  }
  return hasil;
}

// Helper: Simpan ke sheets
async function tulisSheets(d) {
  const auth = new google.auth.GoogleAuth({
    credentials: JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT || '{}'),
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
  const sheets = google.sheets({ version: 'v4', auth });
  const rows = [];
  rows.push(['meta', 'counter_nota', d.counter_nota || 0]);
  Object.entries(d.settings || {}).forEach(([k, v]) => {
    rows.push(['settings', k, JSON.stringify(v)]);
  });
  (d.menu || []).forEach(m => rows.push(['menu', m.id, JSON.stringify(m)]));
  (d.bahan || []).forEach(b => rows.push(['bahan', b.id || '', JSON.stringify(b)]));
  (d.transaksi || []).forEach(t => rows.push(['transaksi', t.id, JSON.stringify(t)]));
  (d.pesanan || []).forEach(p => rows.push(['pesanan', p.id, JSON.stringify(p)]));
  return sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID,
    range: 'db!A:C',
    valueInputOption: 'RAW',
    requestBody: { values: rows }
  });
}

// Helper: JWT
function decodeToken(token) {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(atob(parts[1]));
    return payload;
  } catch (e) { return null; }
}

// Handler utama
export default async function handler(req, res) {
  // CORS
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const { r, token, ...body } = req.method === 'GET' ? req.query : await req.json();

  // ROUTES
  if (r === '/login' && body.pin === PIN_ADMIN) {
    const id = Date.now();
    const payload = btoa(JSON.stringify({ id, exp: Date.now() + 86400000 }));
    const sig = btoa(payload + '.' + JWT_SECRET);
    return res.json({ ok: true, token: `${payload}.${sig}` });
  }

  const user = decodeToken(token || '');
  if (!user) return res.status(401).json({ error: 'Belum login' });
  if (Date.now() > user.exp) return res.status(401).json({ error: 'Token expired' });

  if (r === '/data') {
    const d = await bacaSheets();
    return res.json(d);
  }

  if (r === '/save' && body.menu) {
    const d = await bacaSheets();
    d.menu = body.menu;
    await tulisSheets(d);
    return res.json({ ok: true });
  }

  if (r === '/save' && body.settings && body.settings.rekap_mingguan) {
    const d = await bacaSheets();
    d.settings.rekap_mingguan = body.settings.rekap_mingguan;
    await tulisSheets(d);
    return res.json({ ok: true });
  }

  res.status(404).json({ error: 'Route tidak dikenal' });
}