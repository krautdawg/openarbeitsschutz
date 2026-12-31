// Pictures of the landing page, taken from a running demo (DEMO_MODE=true) with the built web app.
// Run in the project's root: node docs/design/landing-shots.mjs http://localhost:3610 <folder for PNG files>
// Then turn the PNG files into src/landing/img/*.webp; page 1 and the page of the instructions come from the folder's PDF.
import { chromium } from '@playwright/test';
const [url, out] = process.argv.slice(2);
const b = await chromium.launch({ channel: 'chrome' });
for (const lang of ['de', 'en']) {
  for (const colorScheme of ['light', 'dark']) for (const [width, height, name] of [[1240, 900, ''], [390, 844, '-390']]) {
    const c = await b.newContext({ viewport: { width, height }, deviceScaleFactor: width > 400 ? 1.5 : 2, colorScheme, reducedMotion: 'reduce', baseURL: url });
    const login = await c.request.post('/api/v1/auth/login', { data: { email: 'admin@openarbeitsschutz.example', password: 'openarbeitsschutz-admin-demo' } });
    if (!login.ok()) throw new Error(await login.text());
    await c.request.put('/api/v1/language', { data: { language: lang } });
    const p = await c.newPage();
    await p.goto('/app/');
    await p.locator('.place').first().waitFor();
    await p.addStyleTag({ content: '.job-tray { display: none }' });
    await p.evaluate(() => document.fonts.ready);
    await p.screenshot({ path: `${out}/uebersicht-${lang}${name}${colorScheme === 'dark' ? '-dark' : ''}.png` });
    await c.close();
  }
  const c = await b.newContext({ viewport: { width: 1200, height: 630 }, reducedMotion: 'reduce', baseURL: url });
  const p = await c.newPage();
  await p.goto(`/?lang=${lang}`);
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: `${out}/og-${lang}.png` });
  await c.close();
}
await b.close();
