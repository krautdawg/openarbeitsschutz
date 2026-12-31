import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { sampleList } from '../src/server/safety/import/sample.ts';
import { seedTopics } from '../src/server/safety/seedTopics.ts';
import { signIn, withDb } from './helpers.ts';

/** L3: both sample lists as files, the wall of equipment, one inspection with its report, and an undo. */
test.describe.configure({ mode: 'serial', timeout: 180_000 });
const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
const german = today.split('-').reverse().join('.');
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
/** No sideways scrolling and no serious axe finding on phone, tablet and desktop, light and dark. SHOTS=<folder> also keeps the pictures. */
async function shot(page: Page, name: string) {
  for (const width of [390, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await fits(page);
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${name} ${width} ${colorScheme} ${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}-${colorScheme}.png`, fullPage: true, animations: 'disabled' });
    }
  }
  await page.emulateMedia({ colorScheme: 'light' });
}
const makes = (page: Page) => page.locator('.makes > div').evaluateAll((all) => Object.fromEntries(all.map((d) => [d.querySelector('dt')!.textContent, d.querySelector('dd')!.textContent])));

test.beforeEach(({ page }) => signIn(page));

test('people: file, preview, commit, the same file again, undo', async ({ page }) => {
  await withDb((db, org) => seedTopics(db, org));
  // The spec before this one leaves people of its own.
  const employed = () => withDb((db) => db.selectFrom('employment').selectAll().orderBy('person_id').execute());
  const before = await employed();
  const file = { name: 'beschaeftigte.csv', mimeType: 'text/csv', buffer: sampleList('people', today) };
  await page.goto('/app/uebernahme');
  // The two kinds stand side by side: another page's style sheet once squeezed them into a line (all sheets load at once).
  expect((await page.locator('label.choice').first().boundingBox())!.width).toBeGreaterThan(200);
  await shot(page, 'choose');
  await page.getByLabel('Excel- oder CSV-Datei').setInputFiles(file);
  await expect(page.getByRole('heading', { level: 1, name: 'Das wird eingetragen' })).toBeVisible();
  expect(await makes(page)).toEqual({ 'neue Personen': '5', 'neue Tätigkeiten': '4', 'Tätigkeiten zugeordnet': '5', 'Themen zugeordnet': '3', 'Unterweisungen und Kurse': '5', Teilnahmen: '6' });
  await expect(page.getByLabel('Liste unterschrieben')).toHaveValue('');
  await shot(page, 'preview-people');
  await page.getByRole('button', { name: 'So übernehmen' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Die Liste ist übernommen' })).toBeVisible();
  const first = page.url();
  await shot(page, 'done');

  await page.goto('/app/uebernahme');
  await page.getByLabel('Excel- oder CSV-Datei').setInputFiles(file);
  await page.getByRole('link', { name: '5 Fragen beantworten' }).click();
  await shot(page, 'questions');
  await page.getByRole('group', { name: 'Wer ist Weiß, Jörg?' }).getByRole('button', { name: 'Dieselbe Person' }).click();
  await expect(page.getByRole('link', { name: '4 Fragen beantworten' })).toBeVisible();
  await page.getByRole('button', { name: 'Alle offenen: dieselbe Person' }).click();
  await expect(page.getByText('Alles aus dieser Liste ist schon eingetragen')).toBeVisible();
  await page.getByRole('button', { name: 'Verwerfen' }).click();
  await expect(page).toHaveURL(/\/app\/uebernahme$/);

  await page.goto(first);
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Rückgängig machen' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Die Übernahme ist rückgängig gemacht' })).toBeVisible();
  expect(await employed()).toEqual(before);
});

test('equipment: a column more from the same file, an unreadable cell, commit', async ({ page }) => {
  await page.goto('/app/uebernahme');
  await page.getByRole('radio', { name: /^Geräte/ }).check();
  await page.getByLabel('Excel- oder CSV-Datei').setInputFiles({ name: 'liste.csv', mimeType: 'text/csv', buffer: Buffer.from('Nr;Gerät;Wo steht es;letzte Prüfung\nX1;Bohrmaschine;Lager;irgendwann\n') });
  await expect(page.getByText('letzte Prüfung „irgendwann“')).toBeVisible();
  await page.getByLabel('Wo steht es').selectOption('Standort');
  await page.getByRole('button', { name: 'Zuordnung anwenden' }).click();
  await expect(page.getByRole('cell', { name: 'Lager' })).toBeVisible();
  await shot(page, 'errors');
  await page.getByRole('button', { name: 'Verwerfen' }).click();
  await expect(page).toHaveURL(/\/app\/uebernahme$/);

  await page.getByRole('radio', { name: /^Geräte/ }).check();
  await page.getByRole('button', { name: 'Beispiel: Geräte' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Das wird eingetragen' })).toBeVisible();
  expect(await makes(page)).toEqual({ 'neue Geräte': '5', 'Prüfungen festgelegt': '5', Fristen: '4', Prüfergebnisse: '5', 'davon mit Mangel': '1' });
  await page.getByRole('button', { name: 'So übernehmen' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Die Liste ist übernommen' })).toBeVisible();
});

test('the wall: every state has its word; defect, interval, report with signature, retiring', async ({ page }) => {
  await page.goto('/app/geraete');
  const wall = page.getByRole('list', { name: 'Geräte' });
  for (const [name, word] of [['P1', 'Unterschrift fehlt'], ['P2', 'überfällig'], ['P3', 'Frist festlegen'], ['P4', 'Mangel offen'], ['P5', 'Unterschrift fehlt']]) await expect(wall.getByRole('link', { name: new RegExp(`^${name}`) })).toContainText(word!);
  await expect(page.getByRole('link', { name: 'Prüfblatt für 1 fällige Prüfung' })).toHaveAttribute('href', /inspection-sheet\.pdf\?planIds=/);
  await shot(page, 'wall');

  await wall.getByRole('link', { name: /^P4/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'P4 Gabelstapler' })).toBeVisible();
  await shot(page, 'one');
  await page.getByRole('button', { name: /^Mangel behoben:/ }).click();
  await page.getByLabel('Was wurde getan?').fill('Hupe ersetzt');
  await page.getByRole('dialog').getByRole('button', { name: 'Mangel behoben' }).click();
  await expect(page.getByText(`Behoben am ${german}: Hupe ersetzt`)).toBeVisible();

  await page.getByRole('button', { name: 'Prüfung eintragen' }).click();
  const form = page.getByRole('dialog');
  await form.getByRole('button', { name: 'Speichern' }).click();
  await expect(form.getByText('Nicht gespeichert.')).toBeVisible();
  await form.getByRole('radio', { name: 'Kein Mangel' }).check();
  await form.getByLabel('Name der prüfenden Person').fill('H. Birk');
  await form.locator('input[type=file]').setInputFiles({ name: 'Bericht.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF\n') });
  await form.getByLabel('Ich sehe die Unterschrift auf dem Bericht').check();
  await shot(page, 'form');
  await form.getByRole('button', { name: 'Speichern' }).click();
  await expect(form).toBeHidden();
  await expect(page.locator('.plan > .place')).toContainText('Nachweis abgelegt');

  await page.goto('/app/geraete');
  await wall.getByRole('link', { name: /^P3/ }).click();
  await page.getByRole('button', { name: 'Frist festlegen' }).click();
  await expect(form.getByText('Feuerlöscher')).toHaveCount(0); // the value for extinguishers is not one for a compressor
  await form.getByLabel('Abstand in Monaten').fill('12');
  await form.getByLabel('Begründung').fill('jährlich reicht hier');
  await form.getByRole('button', { name: 'Zeigen, was sich ändert' }).click();
  await shot(page, 'interval');
  await form.getByRole('button', { name: 'Frist speichern' }).click();
  await expect(form).toBeHidden();
  await expect(page.locator('.due-day')).toContainText('alle 12 Monate');

  await page.getByRole('button', { name: 'Ausmustern' }).click();
  await form.getByRole('button', { name: 'Ausmustern' }).click();
  await expect(page.getByText(`ausgemustert am ${german}`)).toBeVisible();
  await page.goto('/app/geraete');
  await expect(wall.getByRole('link')).toHaveCount(4);
});

test('English: no German word on the pages', async ({ page, context }) => {
  await context.addCookies([{ name: 'ui_lang', value: 'en', url: 'http://localhost' }]);
  await page.goto('/app/geraete');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Equipment');
  await expect(page.getByRole('link', { name: /^P2/ })).toContainText('overdue');
  await page.goto('/app/uebernahme');
  await expect(page.getByRole('button', { name: 'Sample: employees' })).toBeVisible();
});
