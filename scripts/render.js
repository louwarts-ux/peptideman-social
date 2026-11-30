// Zet een HTML-beeld om naar PNG. Standaard 1000x1500 (Pinterest 2:3).
// Gebruik: node scripts/render.js posts/media/<naam>.html [breedte] [hoogte]
// TikTok: node scripts/render.js posts/media/<naam>.html 1080 1920
// Veilig (audit 30-11): alleen bestanden in posts/media/, zonder JavaScript. De HTML wordt als inhoud
// op een lege pagina gezet (niet via file://), zodat Chromium geen lokale bestanden laadt, en elk
// verzoek naar buiten wordt afgebroken; alleen data:-beelden werken. De PNG gaat openbaar online,
// dus er mag geen lokaal bestand of externe bron in terechtkomen.
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const MEDIA = path.join(fs.realpathSync(ROOT), 'posts', 'media') + path.sep;

function bronPad(arg) {
  let src = path.resolve(String(arg || ''));
  // Een symlink in posts/media/ naar bijv. ~/.env mag niet: kijk waar het bestand echt staat.
  if (fs.existsSync(src)) src = fs.realpathSync(src);
  if (!src.startsWith(MEDIA) || !src.endsWith('.html')) {
    throw new Error(`Alleen HTML in posts/media/ (kreeg ${arg || 'niets'}).`);
  }
  return src;
}

module.exports = { bronPad };

if (require.main === module) {
  (async () => {
    const src = bronPad(process.argv[2]);
    const out = src.replace(/\.html$/, '.png');
    const { chromium } = require('playwright');
    const browser = await chromium.launch();
    const context = await browser.newContext({
      javaScriptEnabled: false,
      viewport: { width: Number(process.argv[3] || 1000), height: Number(process.argv[4] || 1500) },
    });
    await context.route('**/*', r => (r.request().url().startsWith('data:') ? r.continue() : r.abort()));
    const page = await context.newPage();
    await page.setContent(fs.readFileSync(src, 'utf8'), { waitUntil: 'load' });
    await page.screenshot({ path: out });
    await browser.close();
    console.log(out);
  })().catch(e => {
    console.error(e.message);
    process.exit(1);
  });
}
