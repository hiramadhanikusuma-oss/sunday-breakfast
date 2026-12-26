/* Bangun HTML admin mandiri untuk APK: tidak butuh memuat halaman dari
   script.google.com di WebView (yang sering "failed to fetch" di Xiaomi/MIUI).
   Semua request API lewat jembatan Android SundayFile.request (HttpURLConnection). */
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const API = 'https://script.google.com/macros/s/AKfycbxvAyP_lOttzZ88Pefu3jTOxkmcdjmKew1YQUnDWP4Ae7TbpTviRV7pxgj4vkgOwag/exec';
const PUBLIC_BASE = 'https://sunday-breakfast.vercel.app';

const index = fs.readFileSync(path.join(ROOT, 'public', 'admin', 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'public', 'admin', 'admin.css'), 'utf8');
const js = fs.readFileSync(path.join(ROOT, 'public', 'admin', 'admin.js'), 'utf8');

if (js.includes('</script>') || css.includes('</style>')) {
  throw new Error('Aset admin mengandung tag penutup yang tidak boleh di-inline');
}

const html = index
  .replace('<link rel="stylesheet" href="/admin/admin.css">', () => '<style>\n' + css + '\n</style>')
  .replace(/<script src="\/admin\/admin\.js"><\/script>/g, '')
  .replace(/href="\/assets\//g, 'href="' + PUBLIC_BASE + '/assets/')
  .replace(/src="\/assets\//g, 'src="' + PUBLIC_BASE + '/assets/')
  .replace('href="/"', 'href="' + PUBLIC_BASE + '/"')
  .replace('href="/?brand=1"', 'href="' + PUBLIC_BASE + '/?brand=1"')
  .replace('href="/PANDUAN_GDRIVE.txt"', 'href="' + PUBLIC_BASE + '/PANDUAN_GDRIVE.txt"')
  .replace('href="/api/db"', 'href="' + API + '?r=/api/public"')
  .replace('</body>', () =>
    '<script>window.CONFIG = { appsScript:true, publicBase:' + JSON.stringify(PUBLIC_BASE) + ',' +
    ' apiBase:' + JSON.stringify(API) + ', driveUrl:' + JSON.stringify(API) + ' };</script>\n' +
    '<script>(function(){\n' + js + '\n})();</script>\n</body>');

const keluar = [
  path.join(ROOT, 'android-app', 'www', 'index.html'),
  path.join(ROOT, 'android-app', 'android', 'app', 'src', 'main', 'assets', 'public', 'index.html')
];
keluar.forEach(f => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, html, 'utf8');
});
console.log('APK www siap (' + Math.round(html.length / 1024) + ' KB) -> ' + keluar.join(', '));
