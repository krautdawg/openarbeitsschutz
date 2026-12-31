// Pictures for the landing page, the sample PDF, the mail logo and the review shots. Run: node shoot.mjs [img|shots]
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(import.meta.url)('playwright');
const url = (f) => new URL(f, import.meta.url).href, path = (f) => fileURLToPath(new URL(f, import.meta.url));
for (const d of ['img', '../shots']) mkdirSync(path(d), { recursive: true });
const b = await chromium.launch({ channel: 'chrome' });
const open = async (file, width, height, colorScheme, deviceScaleFactor = 1) => {
  const p = await b.newPage({ viewport: { width, height }, colorScheme, deviceScaleFactor, reducedMotion: 'reduce' });
  await p.goto(url(file)); await p.evaluate(() => document.fonts.ready); return p;
};
const what = process.argv[2] ?? 'all';
if (what !== 'shots') {
  const logo = await b.newPage({ viewport: { width: 108, height: 108 } });
  await logo.setContent(`<style>body{margin:0;background:#fbfcfb;padding:12px}svg{display:block}</style>${readFileSync(new URL('../logo.svg', import.meta.url), 'utf8')}`); await logo.screenshot({ path: path('logo-mail.png') }); await logo.close();
  const pdf = await open('pdf-mappe.html', 1000, 1123, 'light', 2);
  for (const n of [1, 2, 3, 4]) await pdf.locator('.a4').nth(n - 1).screenshot({ path: path(n % 3 === 1 ? `img/mappe-${n}.png` : `../shots/pdf-${n}.png`) });
  await pdf.pdf({ path: path('mappe-beispiel.pdf'), preferCSSPageSize: true, printBackground: true, tagged: true }); await pdf.close();
  for (const c of ['light', 'dark']) for (const [w, h, n] of [[1240, 900, ''], [390, 844, '-390']]) { const p = await open('app-uebersicht.html', w, h, c, 2); await p.screenshot({ path: path(`img/uebersicht${n}${c === 'dark' ? '-dark' : ''}.png`) }); await p.close(); }
}
const pages = [['index.html', 'landing'], ['app-uebersicht.html', 'uebersicht'], ['app-unterweisung.html', 'unterweisung'], ['app-mappe.html', 'mappe'], ['mail-woche.de.html', 'mail-de'], ['mail-woche.en.html', 'mail-en']];
if (what !== 'img') for (const [f, n] of pages) for (const w of n.startsWith('mail') ? [360, 1280] : [360, 390, 768, 1280, 1920]) for (const c of ['light', 'dark']) {
  const p = await open(f, w, w < 400 ? 844 : w === 768 ? 1024 : w === 1920 ? 1080 : 800, c);
  await p.evaluate(async () => { document.querySelectorAll('img').forEach((x) => { x.loading = 'eager'; }); await Promise.all([...document.images].map((x) => x.decode().catch(() => {}))); });
  const wide = await p.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => !e.closest('.skip, .vh') && e.getBoundingClientRect().right > innerWidth + 0.6).map((e) => e.className || e.tagName).slice(0, 4).join(' | '));
  const cut = await p.evaluate(() => [...document.querySelectorAll('.on, .btn, .spot-in, h1, h2, td')].filter((e) => e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 40).map((e) => `${e.className || e.tagName}:${e.textContent.trim().slice(0, 30)}`).slice(0, 4).join(' | '));
  if (wide || cut) console.log('overflow', n, w, c, wide, cut);
  if (n === 'landing' && (await p.evaluate(() => { const h = document.querySelector('h1'); return Math.round(h.getBoundingClientRect().height / parseFloat(getComputedStyle(h).lineHeight)); })) !== 3) console.log('headline breaks', w);
  if (n === 'landing') await p.screenshot({ path: path(`../shots/${n}-${w}-${c}-fold.png`) });
  if (n === 'landing' && w === 1280) { await p.focus('.bare .btn'); await p.screenshot({ path: path(`../shots/${n}-${w}-${c}-focus.png`) }); await p.check('#t-proof'); await p.waitForTimeout(100); await p.locator('.try').screenshot({ path: path(`../shots/${n}-${w}-${c}-try.png`) }); await p.uncheck('#t-proof'); await p.evaluate(() => { document.activeElement.blur(); scrollTo(0, 0); }); }
  if (n === 'unterweisung' && (w === 390 || w === 1280)) { await p.check('#foto', { force: true }); await p.screenshot({ path: path(`../shots/${n}-${w}-${c}-foto.png`), fullPage: true }); await p.uncheck('#foto', { force: true }); await p.evaluate(() => document.activeElement.blur()); }
  await p.setViewportSize({ width: w, height: await p.evaluate(() => document.documentElement.scrollHeight) });
  await p.screenshot({ path: path(`../shots/${n}-${w}-${c}.png`) }); await p.close();
}
await b.close();
