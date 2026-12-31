import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { PDFDocument } from 'pdf-lib';
import { expect, test, type Page } from '@playwright/test';
import { hashPassword } from '../src/server/auth/password.ts';
import { sampleList } from '../src/server/safety/import/sample.ts';
import { createOrganization } from '../src/server/routes/auth.ts';
import { purgeTenant } from '../src/server/tenantPurge.ts';
import { formatDate } from '../src/shared/dates.ts';
import { signIn, withDb } from './helpers.ts';

/** The whole job of an owner (product.md, section 7), only through the screens: a new business, both lists, what is open, three people instructed, the missing sheet, the folder. */
const PASSWORD = 'korrekt-pferd-batterie';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
const made: string[] = [];
test.afterAll(async () => { for (const id of made) await withDb((db) => purgeTenant(db, id)); });

/** Nothing scrolls sideways, and axe finds nothing serious in either theme. SHOTS=<folder> also keeps pictures. */
async function look(page: Page, name: string) {
  await page.waitForLoadState('networkidle');
  const { width } = page.viewportSize()!;
  expect(await page.evaluate(() => document.documentElement.scrollWidth), name).toBeLessThanOrEqual(width);
  for (const colorScheme of ['dark', 'light'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${name} ${colorScheme} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`)).toEqual([]);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/job-${name}-${width}-${colorScheme}.png`, fullPage: true, animations: 'disabled' });
  }
}

for (const width of [390, 1280]) {
  test(`the whole job at ${width} px`, async ({ page: admin, browser }) => {
    test.setTimeout(240_000);
    await signIn(admin); // an install with an organisation
    const email = `birk-${width}@example.org`;
    await withDb(async (db) => {
      const { org } = await createOrganization(db, { name: 'Tischlerei Beispielholz', isDemo: false, hostname: null, admin: { email, name: 'Hanna Birk', passwordHash: await hashPassword(PASSWORD) } });
      made.push(org.id);
    });
    const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce', acceptDownloads: true });
    const page = await context.newPage();
    expect((await page.request.post('/api/v1/auth/login', { data: { email, password: PASSWORD } })).ok()).toBe(true);

    // The overview of a new business leads to the first step.
    await page.goto('/app/');
    await expect(page.getByText('Als Nächstes: Betrieb und Unfallversicherungsträger eintragen.')).toBeVisible();
    await look(page, 'start');
    await page.getByRole('link', { name: /^Fortsetzen/ }).click();
    await page.getByLabel('Welcher ist zuständig?').selectOption('bghm');
    await page.getByLabel('Üblicherweise gleichzeitig da').fill('5');
    await page.getByRole('button', { name: 'Speichern', exact: true }).click();
    await expect(page.getByText('Gespeichert', { exact: true })).toBeVisible();

    // Both lists come in as files.
    for (const [kind, label] of [['people', null], ['equipment', /^Geräte/]] as const) {
      await page.goto('/app/uebernahme');
      if (label) await page.getByRole('radio', { name: label }).check();
      await page.getByLabel('Excel- oder CSV-Datei').setInputFiles({ name: `${kind}.csv`, mimeType: 'text/csv', buffer: sampleList(kind, today) });
      await page.getByRole('button', { name: 'So übernehmen' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Die Liste ist übernommen' })).toBeVisible();
    }

    // What is open has a name, a reason and a next step.
    await page.goto('/app/');
    const now = page.getByRole('region', { name: /^Jetzt/ });
    for (const [who, state] of [['Gabelstapler', 'Mangel offen'], ['Formatkreissäge', 'überfällig'], ['Kröger, Ben', 'überfällig'], ['Weiß, Jörg', 'überfällig'], ['Demir, Ayla', 'heute fällig']] as const) await expect(now.getByRole('listitem').filter({ hasText: who })).toContainText(state);
    const clarify = page.getByRole('region', { name: /^Zu klären/ });
    await expect(clarify.getByRole('listitem').filter({ hasText: 'Kompressor' })).toContainText('Frist festlegen');
    const bare = clarify.getByRole('listitem').filter({ hasText: 'Demir, Ayla' }).filter({ hasText: 'Gefahrstoffe' });
    await expect(bare).toContainText('Unterschrift fehlt');
    await look(page, 'open');

    // Three people are instructed, on one date.
    await page.goto('/app/unterweisungen?neu=1');
    await page.getByLabel('Allgemeine Unterweisung').check();
    for (const name of ['Sommer, Lena', 'Nowak, Marek']) await page.getByLabel(name).uncheck();
    for (const name of ['Weiß, Jörg', 'Demir, Ayla', 'Kröger, Ben']) await page.getByLabel(name).check();
    await page.getByLabel('Tag', { exact: true }).fill(today);
    await look(page, 'plan');
    await page.getByRole('button', { name: 'Weiter zur Anwesenheit' }).click();
    await expect(page.getByRole('group', { name: 'Wer war dabei?' })).toBeVisible();
    for (const name of ['Weiß, Jörg', 'Demir, Ayla', 'Kröger, Ben']) await page.getByLabel(name).check();
    await page.getByLabel('Wer unterweist').fill('H. Birk');
    await page.getByLabel('Inhalt').fill('Fluchtweg, Schutzbrille, Verhalten bei einem Unfall');
    await page.getByLabel('Die Unterweisung war mündlich.').check();
    await page.getByRole('button', { name: 'Als durchgeführt eintragen' }).click();
    await expect(page.getByText(`Durchgeführt: ${formatDate(today)}. Unterwiesen hat H. Birk.`)).toBeVisible();
    /** Files the photo of the list; whose signature is on it is ticked where the topic needs one. */
    const sheet = async (names: string[], signature: boolean) => {
      const after = page.getByRole('region', { name: 'So steht es jetzt' });
      await page.locator('input[type=file]').setInputFiles({ name: 'liste.png', mimeType: 'image/png', buffer: PNG });
      if (signature) for (const name of names) await page.getByLabel(name).check();
      await page.getByRole('button', { name: 'Nachweis ablegen' }).click();
      for (const name of names) await expect(after.getByRole('link', { name: new RegExp(name) })).toContainText('Nachweis abgelegt');
    };
    await sheet(['Weiß, Jörg', 'Demir, Ayla', 'Kröger, Ben'], false);
    await look(page, 'held');

    // The bare place of the example gets its sheet.
    await page.goto('/app/');
    // Six at the start, three people covered: the forklift, the saw and the advice nobody has entered stay.
    await expect(now.getByRole('listitem')).toHaveCount(3);
    await bare.locator('.btn').click();
    await expect(page).toHaveURL(/unterweisungen\/[0-9a-f-]{36}/);
    // The own list named a day only. Hazardous substances also need what it was about, and that it was spoken.
    await page.getByRole('button', { name: 'Angaben korrigieren' }).click();
    await page.getByLabel('Wer unterweist').fill('H. Birk');
    await page.getByLabel('Inhalt').fill('Lacke, Lüftung und Atemschutz');
    await page.getByLabel('Die Unterweisung war mündlich.').check();
    await page.getByRole('button', { name: 'Speichern', exact: true }).click();
    await sheet(['Demir, Ayla'], true);

    // An inspector rings: one PDF.
    await page.goto('/app/mappe');
    await page.getByRole('button', { name: 'PDF erstellen' }).click();
    const dialog = page.getByRole('dialog', { name: 'Kurz bestätigen' });
    await dialog.getByLabel('Passwort').fill(PASSWORD);
    await dialog.getByRole('button', { name: 'Bestätigen', exact: true }).click();
    const ready = page.getByRole('button', { name: 'PDF herunterladen' });
    const start = Date.now();
    await expect(ready).toBeVisible({ timeout: 30_000 });
    console.info(`folder ready after ${Date.now() - start} ms`);
    const [download] = await Promise.all([page.waitForEvent('download'), ready.click()]);
    expect((await PDFDocument.load(readFileSync(await download.path()))).getPageCount()).toBeGreaterThanOrEqual(6);

    // Every page that shows a single record.
    for (const [list, name] of [['beschaeftigte', 'Kröger, Ben'], ['geraete', 'Gabelstapler']] as const) {
      await page.goto(`/app/${list}`);
      await look(page, list);
      await page.getByRole('link', { name: new RegExp(name) }).first().click();
      await expect(page).toHaveURL(new RegExp(`${list}/[0-9a-f-]{36}`));
      await look(page, `${list}-one`);
    }
    await context.close();
  });
}
