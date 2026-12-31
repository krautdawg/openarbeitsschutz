import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { addDays, formatDate } from '../src/shared/dates.ts';
import { signIn, withDb } from './helpers.ts';

/** L2 (task 3.6): three people on a phone, from the date to the filed proof. Topics belong to lane l1, so they are written to the database. */
const TOPIC = 'Unterweisung an der Kreissäge';
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date());
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

async function check(page: Page, what: string) {
  for (const colorScheme of ['dark', 'light'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`), `${what}, ${colorScheme}`).toEqual([]);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${what} scrolls sideways`).toBeLessThanOrEqual(0);
}

test('three people: plan, print, hold, photo, signatures, proof filed, all on a phone', async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page);
  await withDb(async (db, organization_id) => {
    const topic = await db.insertInto('topic').values({ organization_id, kind: 'instruction', name: TOPIC, frame: 'workplace', applies_to_all: true, needs_signature: true }).returning('id').executeTakeFirstOrThrow();
    await db.insertInto('interval_rule').values({ organization_id, topic_id: topic.id, valid_from: '2025-01-01', months: 12, basis: 'own', reason: 'jährlich' }).execute();
  });
  await page.setViewportSize({ width: 390, height: 844 });

  // The first one through the form, the other two through the same route.
  await page.goto('/app/beschaeftigte');
  await page.getByRole('button', { name: 'Neue Person' }).click();
  await page.getByLabel('Vorname').fill('Mia');
  await page.getByLabel('Nachname').fill('Adler');
  await page.getByLabel('Erster Arbeitstag').fill('2024-02-01');
  await check(page, 'new person');
  await page.getByRole('button', { name: 'Person anlegen' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Adler, Mia' })).toBeVisible();
  for (const [firstName, lastName] of [['Tom', 'Brandt'], ['Ines', 'Conrad']]) expect((await page.request.post('/api/v1/employees', { headers: { 'idempotency-key': crypto.randomUUID() }, data: { firstName, lastName, startsOn: '2024-02-01' } })).status()).toBe(201);
  await page.goto('/app/beschaeftigte');
  await expect(page.getByRole('list', { name: 'Beschäftigte' }).getByRole('heading')).toHaveText(['Adler, Mia', 'Brandt, Tom', 'Conrad, Ines']);
  await check(page, 'employees');

  // The empty place leads to the plan with its topic; all three are proposed.
  await page.getByRole('link', { name: new RegExp(TOPIC) }).first().click();
  await expect(page.getByLabel(TOPIC)).toBeChecked();
  for (const name of ['Adler, Mia', 'Brandt, Tom', 'Conrad, Ines']) await expect(page.getByLabel(name)).toBeChecked();
  await page.getByLabel('Tag', { exact: true }).fill(today);
  await check(page, 'plan');
  await page.getByRole('button', { name: 'Weiter zur Anwesenheit' }).click();
  await expect(page).toHaveURL(/unterweisungen\/[0-9a-f-]{36}$/);
  const id = page.url().split('/').at(-1)!;
  const sheet = await page.request.get(new URL((await page.getByRole('link', { name: 'Liste drucken' }).getAttribute('href'))!, page.url()).href);
  expect([sheet.status(), sheet.headers()['content-type']]).toEqual([200, 'application/pdf']);

  // Nobody is ticked beforehand. Ines was missing.
  await expect(page.getByLabel('Adler, Mia')).not.toBeChecked();
  await page.getByLabel('Adler, Mia').check();
  await page.getByLabel('Brandt, Tom').check();
  await page.getByRole('button', { name: 'Als durchgeführt eintragen' }).click();
  await expect(page.getByRole('alert').first()).toBeInViewport();
  await page.getByLabel('Wer unterweist').fill('H. Birk');
  await page.getByLabel('Inhalt').fill('Schutzhaube, Schiebestock, Sägeblatt wechseln');
  await page.getByLabel('Die Unterweisung war mündlich.').check();
  await check(page, 'hold');
  await page.getByRole('button', { name: 'Als durchgeführt eintragen' }).click();
  await expect(page.getByText(`Durchgeführt: ${formatDate(today)}. Unterwiesen hat H. Birk.`)).toBeVisible();

  // The photo alone does not cover the places of those whose signature nobody has seen.
  const after = page.getByRole('region', { name: 'So steht es jetzt' });
  await page.locator('input[type=file]').setInputFiles({ name: 'liste.png', mimeType: 'image/png', buffer: PNG });
  await page.getByLabel('Adler, Mia').check();
  await check(page, 'signatures');
  await page.getByRole('button', { name: 'Nachweis ablegen' }).click();
  await expect(after.getByRole('link', { name: /Adler, Mia/ })).toContainText('Nachweis abgelegt');
  await expect(after.getByRole('link', { name: /Brandt, Tom/ })).toContainText('Unterschrift fehlt');
  await expect(after.getByRole('link', { name: /Conrad, Ines/ })).not.toContainText('Nachweis abgelegt');
  await page.getByLabel('Brandt, Tom').check();
  await page.getByRole('button', { name: 'Unterschriften speichern' }).click();
  await expect(after.getByRole('link', { name: /Brandt, Tom/ })).toContainText('Nachweis abgelegt');
  await expect(page.getByRole('button', { name: 'Unterschriften speichern' })).toHaveCount(0);

  // Ines gets a second date, she alone.
  await page.getByRole('link', { name: 'Nachholtermin anlegen' }).click();
  await expect(page.getByLabel('Conrad, Ines')).toBeChecked();
  await expect(page.getByLabel('Adler, Mia')).not.toBeChecked();
  await page.getByLabel('Tag', { exact: true }).fill(addDays(today, 7));
  await page.getByRole('button', { name: 'Termin anlegen' }).click();
  await expect(page.getByText(`Geplant für den ${formatDate(addDays(today, 7))}.`)).toBeVisible();

  // The list on a desk, and the proof comes off again only with a reason.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/app/unterweisungen');
  await expect(page.getByRole('region', { name: 'Durchgeführt' }).getByRole('listitem')).toContainText(['Nachweis abgelegt']);
  await check(page, 'list');
  await page.goto(`/app/unterweisungen/${id}`);
  await page.getByRole('button', { name: 'Nachweis abnehmen' }).click();
  await page.getByRole('button', { name: 'Nachweis abnehmen' }).click();
  await expect(page.getByRole('alert').first()).toBeVisible();
  await page.getByLabel('Grund').fill('Falsches Blatt fotografiert');
  await page.getByRole('button', { name: 'Nachweis abnehmen' }).click();
  await expect(after.getByRole('link', { name: /Adler, Mia/ })).toContainText('Unterschrift fehlt');
});
