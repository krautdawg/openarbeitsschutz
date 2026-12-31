import { expect, test } from '@playwright/test';
import { signIn } from './helpers.ts';

/** L0: navigation, phone bar and the frame of the overview. The pages themselves belong to the lanes. */
test.beforeEach(({ page }) => signIn(page));

const PAGES = [['Übersicht', '/'], ['Beschäftigte', '/beschaeftigte'], ['Unterweisungen', '/unterweisungen'], ['Geräte', '/geraete'], ['Beurteilung', '/beurteilung'], ['Mappe', '/mappe'], ['Aufgaben', '/aufgaben'], ['Dokumente', '/dokumente'], ['Kommunikation', '/kommunikation']] as const;

test('rail: every entry opens its page, the palette and deep links reach the rest', async ({ page }) => {
  await page.goto('/app/');
  const nav = page.getByRole('navigation', { name: 'Hauptnavigation' });
  await expect(nav.getByRole('link')).toHaveCount(PAGES.length);
  for (const [label, path] of PAGES) {
    await nav.getByRole('link', { name: label }).click();
    await expect(page).toHaveURL(new RegExp(`/app${path === '/' ? '/?' : path}$`));
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
  }
  for (const [word, path] of [['kontakte', '/personen'], ['excel', '/uebernahme']] as const) {
    await page.keyboard.press('Control+k');
    await page.getByRole('combobox', { name: 'Befehl oder Suche' }).fill(word);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/app${path}$`));
  }
  for (const path of ['/beschaeftigte/x', '/unterweisungen/x', '/geraete/x', '/uebernahme/x', '/beurteilung/x', '/beurteilung/massnahmen/x', '/einstellungen/betrieb', '/einstellungen/betreuung', '/einstellungen/themen/x', '/einstellungen/aufbewahrung']) {
    await page.goto(`/app${path}`);
    await expect(page).toHaveURL(new RegExp(`/app${path}$`));
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  }
});

test('phone: three places at the bottom, the rest behind Mehr, nothing scrolls sideways', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/app/');
  const tabs = page.getByRole('navigation', { name: 'Hauptbereiche' });
  await expect(tabs.getByRole('link')).toHaveText([/^Übersicht/, /^Beschäftigte/, /^Unterweisungen/]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await tabs.getByRole('button', { name: 'Mehr' }).click();
  const more = page.getByRole('dialog');
  // An extension may add entries after these.
  await expect.poll(async () => (await more.getByRole('listitem').getByRole('link').allTextContents()).slice(0, 7)).toEqual(['Geräte', 'Beurteilung', 'Mappe', 'Aufgaben', 'Dokumente', 'Kommunikation', 'Einstellungen'].map((n) => expect.stringMatching(`^${n}`)));
  await more.getByRole('link', { name: 'Mappe' }).click();
  await expect(page).toHaveURL(/\/app\/mappe$/);
});

test('overview: the headline counts what is due now, the due list comes before the steps', async ({ page }) => {
  // The numbers of the worked example; the list itself is built by lane l5.
  await page.route(/\/api\/v1\/overview\/counts$/, async (r) => {
    const response = await r.fetch();
    return r.fulfill({ response, json: { ...(await response.json()), due: { now: 6, clarify: 4, soon: 4, filed: 3 } } });
  });
  await page.goto('/app/');
  await expect(page.getByRole('heading', { level: 1, name: '6 Einträge sind jetzt dran.' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Was ansteht', 'Einrichten']);
  await expect(page.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link', { name: /Übersicht/ })).toContainText('6');
});

test('settings: the page of the agents says that they are off and where to switch them on', async ({ page }) => {
  // Lane l1 builds the route; the page needs only this field of it.
  await page.route(/\/api\/v1\/business$/, (r) => r.fulfill({ json: { agentsEnabledAt: null } }));
  await page.goto('/app/einstellungen/agenten');
  await expect(page.getByText(/Agenten und API-Schlüssel sind für diesen Betrieb ausgeschaltet/)).toBeVisible();
  await page.getByRole('link', { name: 'Unter Einstellungen → Betrieb einschalten' }).click();
  await expect(page).toHaveURL(/\/app\/einstellungen\/betrieb$/);
});
