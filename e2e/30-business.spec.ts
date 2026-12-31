import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { hashPassword } from '../src/server/auth/password.ts';
import { createOrganization } from '../src/server/routes/auth.ts';
import { purgeTenant } from '../src/server/tenantPurge.ts';
import { addExample } from '../tests/safety/fixtures.ts';
import { signIn, withDb } from './helpers.ts';

/** l1: business, care and topics. Each test has an organisation of its own; the other specs expect to find only the first. */
const PASSWORD = 'korrekt-pferd-batterie';
const PDF = { name: 'Vertrag Betreuung.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n') };
const made: string[] = [];

async function business(browser: Browser, name: string, email: string, width: number, example: boolean): Promise<Page> {
  const admin = await browser.newPage();
  await signIn(admin);
  await admin.close();
  await withDb(async (db) => {
    const { org } = await createOrganization(db, { name, isDemo: false, hostname: null, admin: { email, name: 'Hanna Birk', passwordHash: await hashPassword(PASSWORD) } });
    made.push(org.id);
    if (example) await addExample(db, org.id);
  });
  const page = await (await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce' })).newPage();
  expect((await page.request.post('/api/v1/auth/login', { data: { email, password: PASSWORD } })).ok()).toBe(true);
  return page;
}
test.afterAll(async () => { for (const id of made) await withDb((db) => purgeTenant(db, id)); });

/** Nothing scrolls sideways, and axe finds nothing serious in either theme. */
async function look(page: Page, name: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth), name).toBeLessThanOrEqual(page.viewportSize()!.width);
  for (const colorScheme of ['dark', 'light'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${name} ${colorScheme} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`)).toEqual([]);
  }
}

test('a new business at 390 px: facts, care with proof, a named person, places of other papers', async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await business(browser, 'Tischlerei Beispielholz', 'neu@example.org', 390, false);
  await page.goto('/app/einstellungen/betrieb');
  await expect(page.getByText('Hier ist noch nichts gespeichert.')).toBeVisible();
  await page.getByLabel('Welcher ist zuständig?').selectOption('bghm');
  await expect(page.getByText('Für diesen Unfallversicherungsträger sind keine Werte hinterlegt.')).toBeVisible();
  await page.getByLabel('Gewichtet, im Jahresdurchschnitt').fill('drei');
  await page.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(page.getByText('Bitte eine Zahl angeben.')).toBeVisible();
  await page.getByLabel('Gewichtet, im Jahresdurchschnitt').fill('21,5');
  await page.getByLabel('Üblicherweise gleichzeitig da').fill('24');
  await expect(page.getByText('Über 20 Beschäftigten beginnen weitere Pflichten')).toBeVisible();
  await page.getByLabel('Geht an').selectOption({ label: 'Hanna Birk' });
  await page.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(page.getByText('Gespeichert', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Gewichtet, im Jahresdurchschnitt')).toHaveValue('21,5');
  await look(page, 'Betrieb');

  await page.goto('/app/einstellungen/betreuung');
  await page.getByLabel('Gewähltes Modell').selectOption('standard');
  await page.locator('input[type=file]').setInputFiles(PDF);
  await expect(page.locator('.sheet-on').getByText(PDF.name)).toBeVisible();
  await page.locator('section', { has: page.getByRole('heading', { name: 'Betreuungsmodell' }) }).getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Gespeichert', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Unterstützung oder Begehung eintragen' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('Tag').fill('2026-05-04');
  await sheet.getByLabel('Wer war da?').fill('Muster Arbeitsschutzdienst');
  await look(page, 'Unterstützung eintragen');
  await sheet.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('04.05.2026, Muster Arbeitsschutzdienst')).toBeVisible();

  await page.getByRole('button', { name: 'Person benennen' }).click();
  await sheet.getByLabel('Wofür?').selectOption('delegated_duties');
  await sheet.getByLabel('Name der Person oder des Dienstes').fill('Rita Beispiel');
  await sheet.getByRole('button', { name: 'Speichern' }).click();
  await expect(sheet.getByRole('alert')).toBeVisible();
  await sheet.getByLabel('Bereich und Befugnisse').fill('Werkstatt: Unterweisungen und Prüfungen veranlassen, bis 500 Euro selbst entscheiden');
  await sheet.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Rita Beispiel, seit')).toBeVisible();

  await page.getByLabel('Verbandbuch').fill('Büro, roter Ordner');
  await page.locator('section', { has: page.getByRole('heading', { name: 'Anderswo geführt' }) }).getByRole('button', { name: 'Speichern' }).click();
  await page.reload();
  await expect(page.getByLabel('Verbandbuch')).toHaveValue('Büro, roter Ordner');
  await expect(page.locator('.sheet-on').getByText(PDF.name)).toBeVisible();
  await look(page, 'Betreuung');
  await page.goto('/app/einstellungen/themen');
  await expect(page.getByText('Erste-Hilfe-Kurs')).toBeVisible();
  await look(page, 'Themen');
  await page.context().close();
});

test('topics at 1280 px: 36 months for first aid change one entry, and a new activity brings its topics', async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await business(browser, 'Schreinerei Musterbrett', 'themen@example.org', 1280, true);
  await page.goto('/app/einstellungen/themen');
  await page.getByRole('link', { name: 'Ansehen: Erste-Hilfe-Kurs' }).click();
  const sheet = page.getByRole('dialog', { name: 'Erste-Hilfe-Kurs' });
  await sheet.getByRole('button', { name: 'Frist festlegen' }).click();
  await sheet.getByLabel('Eigener Wert oder andere Quelle').check();
  await sheet.getByLabel('Abstand in Monaten').fill('36');
  await sheet.getByLabel('Begründung').fill('Mit der Betreuung abgesprochen');
  await sheet.getByRole('button', { name: 'Zeigen, was sich ändert' }).click();
  await expect(sheet.getByText('Bei 1 Eintrag ändert sich etwas:')).toBeVisible();
  await expect(sheet.locator('.changes')).toContainText('Weiß, Jörg');
  await look(page, 'Frist');
  await sheet.getByRole('button', { name: 'Frist speichern' }).click();
  await expect(sheet.getByText('Frist gespeichert')).toBeVisible();
  await expect(sheet.locator('.rules li').first()).toContainText('alle 36 Monate');
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/einstellungen\/themen$/);

  await page.getByRole('link', { name: 'Thema anlegen' }).click();
  const add = page.getByRole('dialog', { name: 'Thema anlegen' });
  await add.getByLabel('Regelwerk').selectOption('substances');
  await expect(add.getByText('Bei Gefahrstoffen gehört die Unterschrift immer dazu')).toBeVisible();
  await add.getByLabel('Name').fill('Lacke und Lösemittel');
  await add.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('dialog', { name: 'Lacke und Lösemittel' })).toBeVisible();
  await page.keyboard.press('Escape');

  await page.getByRole('link', { name: 'Tätigkeit anlegen' }).click();
  const activity = page.getByRole('dialog', { name: 'Tätigkeit anlegen' });
  await activity.getByLabel('Name').fill('Lackieren');
  await activity.getByLabel('Lacke und Lösemittel').check();
  await activity.getByLabel('Ergebnis').selectOption('not_possible');
  await activity.getByLabel('Beurteilt am').fill('2026-12-01');
  await look(page, 'Tätigkeit');
  await activity.getByRole('button', { name: 'Speichern' }).click();
  const row = page.locator('.entries li', { hasText: 'Lackieren' });
  await expect(row).toContainText('Lacke und Lösemittel');
  await expect(row).toContainText('Weiterarbeit hier nicht möglich');
  await look(page, 'Themen');
  await page.goto('/app/einstellungen/betrieb');
  await expect(page.getByLabel('Welcher ist zuständig?')).toHaveValue('bghm');
  await look(page, 'Betrieb');
  await page.goto('/app/einstellungen/betreuung');
  await expect(page.getByRole('heading', { name: 'Anderswo geführt' })).toBeVisible();
  await look(page, 'Betreuung');
  await page.context().close();
});
