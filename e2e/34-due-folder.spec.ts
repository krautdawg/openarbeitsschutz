import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { PDFDocument } from 'pdf-lib';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { hashPassword } from '../src/server/auth/password.ts';
import { createOrganization } from '../src/server/routes/auth.ts';
import { orgToday } from '../src/server/tenant.ts';
import { purgeTenant } from '../src/server/tenantPurge.ts';
import { addMonthsKeepDay } from '../src/shared/dates.ts';
import { addExample } from '../tests/safety/fixtures.ts';
import { moveExample, realPapers } from '../tests/safety/due/shift.ts';
import { signIn, withDb } from './helpers.ts';

/** l5: due list, folder and retention, with the worked example of design.md §8 in an organisation of its own. */
const LOGIN = { email: 'birk@example.org', password: 'korrekt-pferd-batterie' };
let organizationId: string;
let context: BrowserContext;
let page: Page;
test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser }) => {
  const admin = await browser.newPage();
  await signIn(admin);
  await admin.close();
  await withDb(async (db) => {
    const { org } = await createOrganization(db, { name: 'Tischlerei Beispielholz', isDemo: false, hostname: null, admin: { email: LOGIN.email, name: 'Hanna Birk', passwordHash: await hashPassword(LOGIN.password) } });
    organizationId = org.id;
    const today = await orgToday(db, org.id);
    const x = await addExample(db, org.id);
    await realPapers(db, x);
    await moveExample(db, x, today);
    // One visit too old to keep.
    await db.insertInto('care_event').values({ organization_id: org.id, kind: 'visit', held_on: addMonthsKeepDay(today, -48), provided_by: 'Muster Arbeitsschutzdienst' }).execute();
  });
  context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce', acceptDownloads: true });
  page = await context.newPage();
  expect((await page.request.post('/api/v1/auth/login', { data: LOGIN })).ok()).toBe(true);
});
test.afterAll(async () => {
  await context?.close();
  // The other specs work with the first organisation and expect to be alone.
  if (organizationId) await withDb((db) => purgeTenant(db, organizationId));
});

/** Nothing scrolls sideways at 390 and 1280 px, and axe finds nothing serious in either theme. */
async function look(name: string) {
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `${name} ${width}`).toBeLessThanOrEqual(width);
    for (const colorScheme of ['dark', 'light'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${name} ${width} ${colorScheme} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`)).toEqual([]);
    }
  }
}
/** The first confirmation of this session: the account has no second factor, so it is the password. */
async function confirm() {
  const dialog = page.getByRole('dialog', { name: 'Kurz bestätigen' });
  await dialog.getByLabel('Passwort').fill(LOGIN.password);
  await dialog.getByRole('button', { name: 'Bestätigen', exact: true }).click();
  await expect(dialog).toBeHidden();
}

test('overview: first things, four groups with days and source, one button per row, gaps', async () => {
  await page.goto('/app/');
  await expect(page.getByRole('list', { name: 'Das zuerst' }).getByRole('listitem')).toHaveCount(3);
  for (const [name, count] of [['Jetzt', 6], ['Zu klären', 4], ['In den nächsten 30 Tagen', 4]] as const) {
    const group = page.getByRole('region', { name: `${name} ${count}` });
    await expect(group.getByRole('listitem')).toHaveCount(count);
    await expect(group.locator('.btn')).toHaveCount(count);
  }
  const late = page.getByRole('region', { name: /^Jetzt/ }).getByRole('listitem').filter({ hasText: 'Weiß, Jörg' });
  await expect(late).toContainText('überfällig');
  await expect(late).toContainText('seit 5 Tagen');
  await expect(late).toContainText('§ 6 Abs. 4 ArbStättV');
  const filed = page.locator('details.due-group');
  await expect(filed.getByRole('listitem').first()).toBeHidden();
  await look('/');
  await filed.locator('summary').click();
  await expect(filed.getByRole('listitem')).toHaveCount(3);
  await expect(page.getByRole('region', { name: 'Nicht eingetragen' }).getByRole('link', { name: /Betriebsarzt oder Betriebsärztin/ })).toHaveAttribute('href', '/app/einstellungen/betreuung');
});

test('folder: see what goes in, leave a section out, create it and fetch the PDF', async () => {
  await page.goto('/app/mappe');
  await expect(page.getByRole('heading', { level: 1, name: 'Mappe zum Vorzeigen' })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /^Was in dieser Mappe fehlt/ })).toBeDisabled();
  await expect(page.getByText('Die Namen von 5 Personen')).toBeVisible();
  await expect(page.getByText('Prüfung, Gabelstapler, P4: Mangel offen: Hupe defekt')).toBeVisible();
  await look('/mappe');
  await page.getByRole('checkbox', { name: /^Anderswo geführt/ }).uncheck();
  await page.getByRole('button', { name: 'PDF erstellen' }).click();
  await confirm();
  const ready = page.getByRole('button', { name: 'PDF herunterladen' });
  await expect(ready).toBeVisible({ timeout: 30_000 });
  const [download] = await Promise.all([page.waitForEvent('download'), ready.click()]);
  expect(download.suggestedFilename()).toMatch(/^Arbeitsschutzmappe-\d{4}-\d\d-\d\d\.pdf$/);
  // Cover, five sections, nine papers of which one has two pages, the gaps.
  expect((await PDFDocument.load(readFileSync(await download.path()))).getPageCount()).toBeGreaterThanOrEqual(17);
  await look('/mappe ready');
  // The finished folder was on this page: the tray for background jobs covers nothing, here or on the next page.
  const tray = page.getByRole('complementary', { name: 'Hintergrundaufgaben' });
  await expect(tray).toHaveCount(0);
  await page.goto('/app/');
  await expect(page.getByRole('heading', { name: 'Was ansteht' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(tray).toHaveCount(0);
});

test('retention: a proposal with its rule goes after two clicks', async () => {
  await page.goto('/app/einstellungen/aufbewahrung');
  const group = page.getByRole('region', { name: 'Beratungen und Begehungen' });
  await expect(group).toContainText('Eigene Festlegung des Betriebs: 36 Monate aufheben.');
  await expect(page.getByRole('button', { name: 'Erst Einträge auswählen' })).toBeDisabled();
  await group.getByRole('checkbox').check();
  await page.getByRole('button', { name: '1 Eintrag löschen' }).click();
  await look('/einstellungen/aufbewahrung');
  await page.getByRole('button', { name: 'Endgültig löschen' }).click();
  await expect(page.getByText('1 Eintrag gelöscht.')).toBeVisible();
  await expect(page.getByText('Zurzeit gibt es nichts zu löschen.')).toBeVisible();
});

test('English: list, folder and retention speak it completely', async () => {
  await withDb((db) => db.updateTable('app_user').set({ ui_language: 'en' }).where('organization_id', '=', organizationId).execute());
  for (const [path, heading] of [['/', 'What is due'], ['/mappe', 'Folder to show'], ['/einstellungen/aufbewahrung', 'Retention']] as const) {
    await page.goto(`/app${path}`);
    await expect(page.getByRole('heading', { name: heading, exact: true }).first()).toBeVisible();
    await page.waitForLoadState('networkidle');
    await expect(page.locator('main')).not.toContainText(/Nachweis|Frist |überfällig|Mappe|due\.|\{\w+\}/);
  }
});
