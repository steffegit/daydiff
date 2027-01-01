import { expect, test, type Page } from '@playwright/test';

const ROUTE = '/?token=e2e-token&profile=work&demo=1';
const HEADERS = { 'X-Daydiff-Token': 'e2e-token' };

async function getSettings(page: Page): Promise<Record<string, unknown>> {
  return page.evaluate(async () => {
    const token = sessionStorage.getItem('daydiff.sessionToken') ?? '';
    const response = await fetch('/api/settings', { headers: { 'X-Daydiff-Token': token } });
    return response.json() as Promise<Record<string, unknown>>;
  });
}

async function getState(page: Page): Promise<{ profile: { locale: string; timezone: string } }> {
  return page.evaluate(async () => {
    const token = sessionStorage.getItem('daydiff.sessionToken') ?? '';
    const response = await fetch('/api/state?profileId=work&date=2027-01-08', { headers: { 'X-Daydiff-Token': token } });
    return response.json() as Promise<{ profile: { locale: string; timezone: string } }>;
  });
}

async function openSettings(page: Page): Promise<ReturnType<Page['getByRole']>> {
  await page.locator('.side-nav').getByRole('button', { name: 'Settings' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  return dialog;
}

test.beforeEach(async ({ request }) => {
  await request.patch('/api/settings', {
    headers: HEADERS,
    data: {
      locale: 'en', theme: 'dark', timezone: null, retention: { cutoff: null },
      providerDefaults: {}, clientDefaults: {},
    },
  });
  await request.patch('/api/profile/work', {
    headers: HEADERS,
    data: { locale: 'en', timezone: 'Europe/Bucharest' },
  });
});

test('settings dialog opens, navigates with clicks and keyboard, searches, traps focus and closes with Escape', async ({ page }) => {
  await page.goto(ROUTE);
  await expect(page.locator('.activity-card')).toHaveCount(3);
  const settingsButton = page.locator('.side-nav').getByRole('button', { name: 'Settings' });
  await settingsButton.click();
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'General & appearance' })).toBeVisible();
  expect(await page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]')))).toBe(true);

  const sectionNames = [
    'General & appearance', 'Providers', 'Clients & projects', 'Sources & imports',
    'Policy', 'Jira delivery', 'Retention & storage', 'Advanced & developer',
  ];
  for (const name of sectionNames) {
    await expect(dialog.getByRole('button', { name })).toBeVisible();
  }

  await dialog.getByRole('button', { name: 'Sources & imports' }).click();
  await expect(dialog.getByRole('heading', { name: 'Sources & imports' })).toBeVisible();
  await expect(dialog).toContainText('Connected sources');
  await expect(dialog).toContainText('Add a local source');

  const generalNav = dialog.getByRole('button', { name: 'General & appearance' });
  await generalNav.focus();
  await page.keyboard.press('ArrowDown');
  await expect(generalNav).not.toHaveAttribute('aria-current', 'page');
  await expect(dialog.getByRole('button', { name: 'Providers' })).toHaveAttribute('aria-current', 'page');
  await expect(dialog.getByRole('heading', { name: 'Providers', exact: true })).toBeVisible();
  await page.keyboard.press('End');
  await expect(dialog.getByRole('button', { name: 'Advanced & developer' })).toHaveAttribute('aria-current', 'page');
  await page.keyboard.press('Home');
  await expect(generalNav).toHaveAttribute('aria-current', 'page');

  const search = dialog.getByRole('searchbox', { name: 'Search settings' });
  await search.fill('sqlite');
  await expect(dialog.getByRole('button', { name: 'Retention & storage' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Advanced & developer' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Policy' })).toHaveCount(0);
  await search.fill('zzzz-no-match');
  await expect(dialog).toContainText('No settings match');
  await dialog.getByRole('button', { name: 'Clear search' }).click();
  await expect(dialog.getByRole('button', { name: 'Policy' })).toBeVisible();

  for (let index = 0; index < 10; index += 1) await page.keyboard.press('Tab');
  expect(await page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]')))).toBe(true);

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(settingsButton).toBeFocused();

  await settingsButton.click();
  const reopened = page.getByRole('dialog', { name: 'Settings' });
  await reopened.getByRole('button', { name: 'Close settings' }).click();
  await expect(reopened).toBeHidden();
});

test('general settings change theme, language and timezone, persist through the API and survive reload', async ({ page }) => {
  await page.goto(ROUTE);
  const dialog = await openSettings(page);

  await dialog.getByRole('radio', { name: /^Light/ }).check();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect.poll(async () => (await getSettings(page)).theme).toBe('light');

  await dialog.getByLabel('Timezone').selectOption('Europe/London');
  await expect.poll(async () => (await getSettings(page)).timezone).toBe('Europe/London');
  await expect.poll(async () => (await getState(page)).profile.timezone).toBe('Europe/London');

  await dialog.getByLabel('Language').selectOption('ro');
  await expect(page.locator('.side-nav')).toContainText('Setări');
  await expect(dialog.getByRole('heading', { name: 'General și aspect' })).toBeVisible();
  await expect.poll(async () => (await getSettings(page)).locale).toBe('ro');
  await expect.poll(async () => (await getState(page)).profile.locale).toBe('ro');
  expect(await getSettings(page)).toMatchObject({ locale: 'ro', theme: 'light', timezone: 'Europe/London' });

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(page.locator('.side-nav')).toContainText('Setări');
  await expect(page.locator('.side-nav')).toContainText('Revizuire');
});

test('section slots render, retention cutoff preference is saved, and advanced shows raw diagnostics', async ({ page }) => {
  await page.goto(ROUTE);
  const dialog = await openSettings(page);

  await dialog.getByRole('button', { name: 'Providers' }).click();
  await expect(dialog).toContainText('Agent providers');
  await expect(dialog).toContainText('Review exclusions');
  await expect(dialog.locator('.provider-card').first()).toBeVisible();
  await expect(dialog).toContainText('No provider defaults saved yet.');

  await dialog.getByRole('button', { name: 'Clients & projects' }).click();
  await expect(dialog).toContainText('How you work');
  await expect(dialog).toContainText('Northwind');
  await expect(dialog).toContainText('Customer Portal');
  await expect(dialog).toContainText('No client defaults saved yet.');

  await dialog.getByRole('button', { name: 'Policy' }).click();
  await expect(dialog).toContainText(/Active policy|No policy active/);

  await dialog.getByRole('button', { name: 'Jira delivery' }).click();
  await expect(dialog).toContainText('Connection');
  await expect(dialog).toContainText('Worklog drafts');

  await dialog.getByRole('button', { name: 'Retention & storage' }).click();
  await expect(dialog).toContainText('Local data usage');
  const cutoff = dialog.getByLabel('Delete indexed evidence before (UTC)');
  await cutoff.fill('2026-03-01T00:00:00.000Z');
  await dialog.getByRole('button', { name: 'Save as default cutoff' }).click();
  await expect(page.locator('.toast')).toContainText('Default retention cutoff saved.');
  await expect.poll(async () => {
    const settings = await getSettings(page) as { retention?: { cutoff?: string | null } };
    return settings.retention?.cutoff;
  }).toBe('2026-03-01T00:00:00.000Z');

  await dialog.getByRole('button', { name: 'Advanced & developer' }).click();
  await expect(dialog).toContainText('Raw global settings (no secrets)');
  await expect(dialog).toContainText('2026-03-01T00:00:00.000Z');
  await expect(dialog).toContainText('Database diagnostics');
  await expect(dialog).toContainText('WAL / SHM');

  await dialog.getByRole('button', { name: 'Close settings' }).click();
  await expect(dialog).toBeHidden();
});
