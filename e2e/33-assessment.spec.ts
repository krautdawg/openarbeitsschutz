import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { addDays, todayIn } from '../src/shared/dates.ts';
import { signIn, withDb } from './helpers.ts';

/** L4: assessments from another tool and in the own form, release, new version, and measures up to the one that follows. */
const today = todayIn('Europe/Berlin');
const tomorrow = addDays(today, 1);
const PDF = { name: 'gbu-lager.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 frei erfundene Beurteilung') };
const found: string[] = [];
test.describe.configure({ mode: 'serial', timeout: 240_000 });

test.beforeEach(async ({ page }) => {
  await signIn(page);
  // The confirmation dialog itself is tested with the sign-in; here the second factor is fresh.
  await withDb((db) => db.updateTable('session').set({ mfa_at: new Date() }).execute());
});

/** Both themes at phone, tablet and desk width: axe, sideways scrolling, and pictures if SHOTS names a folder. */
async function look(page: Page, name: string) {
  for (const width of [390, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      found.push(...violations.map((v) => `${name} ${width} ${colorScheme} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`));
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) found.push(`${name} ${width} scrolls sideways`);
      if (process.env.SHOTS) {
        await page.evaluate(() => scrollTo(0, 0));
        await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}-${colorScheme}.png`, fullPage: true });
      }
    }
  }
  await page.emulateMedia({ colorScheme: 'light' });
}
const sheet = (page: Page) => page.getByRole('dialog');

test('own form: hazards, the missing measure, release, new version', async ({ page }) => {
  const activity = await withDb(async (db, organization_id) => db.insertInto('activity').values({ organization_id, name: 'Lagerarbeit Birkenhof' }).returning(['id', 'name']).executeTakeFirstOrThrow());
  const person = await page.request.post('/api/v1/persons', { headers: { 'idempotency-key': crypto.randomUUID() }, data: { kind: 'natural', firstName: 'Hanno', lastName: 'Birk-Beispiel' } });
  expect(person.status()).toBe(201);

  await page.goto('/app/beurteilung');
  await expect(page.getByText('noch keine abgelegt')).toBeVisible();
  await expect(page.getByText('Eine Beurteilung braucht Fachkunde.')).toBeVisible();
  await look(page, 'list-empty');
  await page.getByRole('button', { name: 'Beurteilung ablegen' }).click();
  await sheet(page).getByRole('button', { name: 'Ablegen und öffnen' }).click();
  await expect(sheet(page).getByRole('alert').first()).toBeVisible();
  await sheet(page).getByLabel('Name', { exact: true }).fill('Lager');
  await sheet(page).getByRole('radio', { name: /Eigenes Formular/ }).check();
  await sheet(page).getByRole('checkbox', { name: activity.name }).check();
  await look(page, 'sheet-new');
  await sheet(page).getByRole('button', { name: 'Ablegen und öffnen' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Lager' })).toBeVisible();
  await expect(page.getByText(activity.name)).toBeVisible();
  await expect(page.getByText('Eine Beurteilung braucht Fachkunde. Betriebsarzt und Fachkraft für Arbeitssicherheit unterstützen dabei; wie oft, regelt die Vorschrift 2 Deines Unfallversicherungsträgers.')).toBeVisible();
  await expect(page.getByText('Sie schlägt keine Gefährdungen vor')).toBeVisible();
  // A place with long German words stays inside a phone's width.
  const support = await withDb(async (db, organization_id) => db.insertInto('care_event').values({ organization_id, kind: 'assessment_support', held_on: today, provided_by: 'Arbeitsschutzdienst Musterlandkreis' }).returning('id').executeTakeFirstOrThrow());
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.locator('.gbu-top').getByText('Arbeitsschutzdienst Musterlandkreis')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await withDb((db) => db.deleteFrom('care_event').where('id', '=', support.id).execute());
  await page.setViewportSize({ width: 1280, height: 900 });
  for (const [label, text] of [['Beurteilt am', today], ['Beurteilt von', 'H. Birk']] as const) {
    await page.getByRole('button', { name: new RegExp(label) }).click();
    await page.getByLabel(label).fill(text);
    await page.getByRole('button', { name: 'Speichern', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Speichern', exact: true })).toHaveCount(0);
  }
  for (const [source, text, need] of [['1.', 'Regal ist nicht befestigt und kann kippen', true], ['3.', 'Hubwagen, Prüfung läuft', false]] as const) {
    await page.getByRole('button', { name: new RegExp(`Gefährdung eintragen: `) }).nth(Number(source[0]) - 1).click();
    await page.getByLabel('Was kann bei welcher Arbeit passieren?').fill(text);
    if (!need) await page.getByRole('radio', { name: 'Nein, so wie es ist, reicht es' }).check();
    await page.getByRole('button', { name: 'Gefährdung speichern' }).click();
    await expect(page.getByText(text, { exact: true })).toBeVisible();
  }
  await expect(page.getByText('Maßnahme fehlt')).toBeVisible();
  await look(page, 'draft');
  await page.getByLabel('Nächste Überprüfung am').fill(tomorrow);
  await page.getByRole('button', { name: 'Fassung freigeben' }).click();
  await expect(page.getByRole('alert')).toContainText('Noch ohne Maßnahme: „Regal ist nicht befestigt und kann kippen“.');

  await page.getByRole('button', { name: 'Maßnahme anlegen: Regal ist nicht befestigt' }).click();
  await sheet(page).getByLabel('Was ist zu tun?').fill('Regal an der Wand befestigen');
  await sheet(page).getByLabel('Art der Maßnahme').selectOption('technical');
  await sheet(page).getByLabel('Verantwortlich').selectOption({ label: 'Birk-Beispiel, Hanno' });
  await sheet(page).getByLabel('Bis wann').fill(tomorrow);
  await look(page, 'sheet-measure');
  await sheet(page).getByRole('button', { name: 'Maßnahme speichern' }).click();
  await expect(page.getByRole('link', { name: /Regal an der Wand befestigen/ })).toBeVisible();
  await expect(page.getByText('Maßnahme fehlt')).toHaveCount(0);
  await page.getByLabel('Nächste Überprüfung am').fill(tomorrow);
  await page.getByRole('button', { name: 'Fassung freigeben' }).click();
  await expect(page.getByRole('heading', { name: 'Fassung 1, freigegeben' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Gefährdung eintragen/ })).toHaveCount(0);
  const href = await page.getByRole('link', { name: 'PDF öffnen: Fassung 1' }).getAttribute('href');
  const paper = await page.request.get(href!);
  expect([paper.status(), paper.headers()['content-type'], (await paper.body()).subarray(0, 5).toString()]).toEqual([200, 'application/pdf', '%PDF-']);
  await look(page, 'released');

  await page.getByRole('button', { name: 'Neue Fassung' }).click();
  await sheet(page).getByRole('button', { name: 'Fassung beginnen' }).click();
  await expect(sheet(page).getByRole('alert').first()).toBeVisible();
  await sheet(page).getByLabel('Warum gibt es eine neue Fassung?').fill('Neues Hochregal');
  await sheet(page).getByRole('button', { name: 'Fassung beginnen' }).click();
  await expect(page.getByRole('heading', { name: 'Entwurf, Fassung 2' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Regal an der Wand befestigen/ })).toHaveCount(1);
  await look(page, 'draft-two');
  await page.getByRole('button', { name: 'Entwurf löschen' }).click();
  await sheet(page).getByRole('button', { name: 'Entwurf löschen' }).click();
  await expect(page.getByRole('heading', { name: 'Fassung 1, freigegeben' })).toBeVisible();
  expect(found.splice(0)).toEqual([]);
});

test('a file from another tool is filed, released and ended', async ({ page }) => {
  await page.goto('/app/beurteilung');
  await page.getByRole('button', { name: 'Beurteilung ablegen' }).click();
  await sheet(page).getByLabel('Name', { exact: true }).fill('Außenlager');
  await sheet(page).getByRole('button', { name: 'Ablegen und öffnen' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Außenlager' })).toBeVisible();
  await page.locator('input[type=file]').setInputFiles(PDF);
  await expect(page.getByRole('link', { name: /gbu-lager\.pdf/ })).toBeVisible();
  await page.getByLabel('Nächste Überprüfung am').fill(tomorrow);
  await page.getByRole('button', { name: 'Fassung freigeben' }).click();
  await expect(page.getByRole('alert')).toContainText('Bitte eintragen, wann beurteilt wurde.');
  await look(page, 'draft-file');
  for (const [label, text] of [['Beurteilt am', '2026-05-04'], ['Beurteilt von', 'H. Birk']] as const) {
    await page.getByRole('button', { name: new RegExp(label) }).click();
    await page.getByLabel(label).fill(text);
    await page.getByRole('button', { name: 'Speichern', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Speichern', exact: true })).toHaveCount(0);
  }
  await page.getByRole('button', { name: 'Fassung freigeben' }).click();
  await expect(page.getByRole('heading', { name: 'Fassung 1, freigegeben' })).toBeVisible();
  const got = await page.request.get((await page.getByRole('link', { name: 'PDF öffnen: Fassung 1' }).getAttribute('href'))!);
  expect((await got.body()).equals(PDF.buffer)).toBe(true);

  await page.getByRole('button', { name: 'Beurteilung beenden' }).click();
  await sheet(page).getByLabel('Löschen frühestens am').fill(tomorrow);
  await sheet(page).getByRole('button', { name: 'Beurteilung beenden' }).click();
  await expect(page.getByText(/^Beendet am/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Neue Fassung' })).toHaveCount(0);
  await page.goto('/app/beurteilung');
  await expect(page.getByRole('listitem').filter({ hasText: 'Außenlager' })).toContainText('beendet am');
  await look(page, 'list');
  expect(found.splice(0)).toEqual([]);
});

test('phone: a measure is done, checked, did not work, and gets one that follows', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/app/beurteilung/massnahmen');
  await page.getByRole('link', { name: 'Regal an der Wand befestigen' }).click();
  await look(page, 'measure-open');
  await page.setViewportSize({ width: 390, height: 844 });
  await sheet(page).getByRole('button', { name: 'Als erledigt speichern' }).click();
  await expect(sheet(page).getByRole('heading', { name: 'Wirksamkeit prüfen' })).toBeVisible();
  await expect(sheet(page).getByText('Wirksamkeit prüfen').first()).toBeVisible();
  await sheet(page).getByRole('radio', { name: /Nein, sie wirkt nicht/ }).check();
  await sheet(page).getByRole('button', { name: 'Ergebnis speichern' }).click();
  await expect(sheet(page).getByRole('alert').first()).toBeVisible();
  await look(page, 'measure-check');
  await page.setViewportSize({ width: 390, height: 844 });
  await sheet(page).getByLabel('Was habt Ihr gesehen?').fill('Regal wackelt weiter');
  await sheet(page).getByRole('button', { name: 'Ergebnis speichern' }).click();
  await expect(sheet(page).getByRole('heading', { name: 'Neue Maßnahme anlegen' })).toBeVisible();
  await look(page, 'measure-ineffective');
  await page.setViewportSize({ width: 390, height: 844 });
  await sheet(page).getByLabel('Was ist zu tun?').fill('Regal gegen ein standfestes tauschen');
  await sheet(page).getByLabel('Verantwortlich').selectOption({ label: 'Jemand anderes' });
  await sheet(page).getByLabel('Name der Person').fill('H. Birk');
  await sheet(page).getByLabel('Bis wann').fill(tomorrow);
  await sheet(page).getByRole('button', { name: 'Maßnahme speichern' }).click();
  await expect(sheet(page).getByText('Regal gegen ein standfestes tauschen')).toBeVisible();
  await sheet(page).getByRole('button', { name: 'Schließen' }).click();
  await expect(page).toHaveURL(/massnahmen$/);
  await expect(page.getByRole('list', { name: 'Maßnahmen' }).getByRole('listitem')).toHaveCount(1);
  await page.getByRole('button', { name: 'Abgeschlossen' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'Regal an der Wand befestigen' })).toContainText('abgelöst');
  await page.getByRole('button', { name: 'Alle', exact: true }).click();
  await expect(page.getByRole('list', { name: 'Maßnahmen' }).getByRole('listitem')).toHaveCount(2);
  await look(page, 'measures');
  expect(found.splice(0)).toEqual([]);
});
