import { expect, test, type Locator, type Page } from '@playwright/test';

const ROUTE = '/?token=e2e-token&profile=work&demo=1&date=2027-01-08';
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

async function openSettings(page: Page): Promise<Locator> {
  await page.locator('.settings-button').click();
  const settings = page.locator('.settings-page');
  await expect(settings).toBeVisible();
  return settings;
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

test('settings page opens from the sidebar and the keyboard, navigates sections and returns with Escape', async ({ page }) => {
  await page.goto(ROUTE);
  await expect(page.locator('.activity-card')).toHaveCount(3);
  const settingsButton = page.locator('.settings-button');
  await settingsButton.click();
  const settings = page.getByRole('region', { name: 'Settings' });
  await expect(settings).toBeVisible();
  await expect(page.locator('.day-header')).toBeHidden();
  await expect(settings.getByRole('heading', { name: 'Appearance & language' })).toBeVisible();
  await expect(settings.getByRole('tab', { name: 'Appearance & language' })).toBeFocused();

  const sectionNames = [
    'Appearance & language', 'Providers', 'Clients & projects', 'Sources',
    'Policy', 'Jira', 'Retention & storage', 'Advanced',
  ];
  for (const name of sectionNames) {
    await expect(settings.getByRole('tab', { name })).toBeVisible();
  }

  await settings.getByRole('tab', { name: 'Sources' }).click();
  await expect(settings.getByRole('heading', { name: 'Sources', exact: true })).toBeVisible();
  await expect(settings).toContainText('Connected sources');

  // Arrow keys move between sections like a native sidebar.
  await page.keyboard.press('ArrowDown');
  await expect(settings.getByRole('heading', { name: 'Clients & projects', exact: true })).toBeVisible();

  // Escape inside an open menu closes only the menu; the next Escape leaves settings.
  await settings.getByRole('tab', { name: 'Appearance & language' }).click();
  await settings.getByRole('combobox', { name: 'Timezone' }).click();
  await expect(page.getByRole('listbox')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('listbox')).toBeHidden();
  await expect(settings).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(settings).toBeHidden();
  await expect(settingsButton).toBeFocused();

  // Cmd/Ctrl+, toggles settings; "Back to days" also returns.
  await page.keyboard.press('ControlOrMeta+,');
  await expect(settings).toBeVisible();
  await settings.getByRole('button', { name: /Back to days/ }).click();
  await expect(settings).toBeHidden();
  await expect(page.locator('.activity-card')).toHaveCount(3);
});

test('general settings change theme, language and timezone, persist through the API and survive reload', async ({ page }) => {
  await page.goto(ROUTE);
  const dialog = await openSettings(page);

  await dialog.getByRole('button', { name: 'Light' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect.poll(async () => (await getSettings(page)).theme).toBe('light');

  await dialog.getByRole('combobox', { name: 'Timezone' }).click();
  await page.getByRole('option', { name: 'Europe/London' }).click();
  await expect.poll(async () => (await getSettings(page)).timezone).toBe('Europe/London');
  await expect.poll(async () => (await getState(page)).profile.timezone).toBe('Europe/London');

  await dialog.getByTestId('settings-language-select').click();
  await page.getByRole('option', { name: 'Română' }).click();
  await expect(dialog.getByRole('heading', { name: 'Aspect și limbă' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: /Înapoi la zile/ })).toBeVisible();
  await expect.poll(async () => (await getSettings(page)).locale).toBe('ro');
  await expect.poll(async () => (await getState(page)).profile.locale).toBe('ro');
  expect(await getSettings(page)).toMatchObject({ locale: 'ro', theme: 'light', timezone: 'Europe/London' });

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(page.locator('.app-sidebar')).toContainText('Setări');
  await expect(page.locator('.app-sidebar')).toContainText('Zile');
});

test('settings sections show providers, clients, policy, Jira, retention cutoff preference and advanced diagnostics', async ({ page }) => {
  await page.goto(ROUTE);
  const dialog = await openSettings(page);

  await dialog.getByRole('tab', { name: 'Providers' }).click();
  await expect(dialog).toContainText('Choose which agent providers');
  await expect(dialog).toContainText('Review exclusions');
  await expect(dialog.locator('.provider-card').first()).toBeVisible();
  await expect(dialog).toContainText('No provider defaults saved yet.');

  await dialog.getByRole('tab', { name: 'Clients & projects' }).click();
  await expect(dialog).toContainText('How you work');
  await expect(dialog).toContainText('Northwind');
  await expect(dialog).toContainText('Customer Portal');
  await expect(dialog).toContainText('No client defaults saved yet.');

  await dialog.getByRole('tab', { name: 'Policy' }).click();
  await expect(dialog).toContainText(/Active policy|No policy/);

  await dialog.getByRole('tab', { name: 'Jira' }).click();
  await expect(dialog).toContainText('How it works');
  await expect(dialog.getByRole('button', { name: /^Prepare drafts for/ })).toBeVisible();

  await dialog.getByRole('tab', { name: 'Retention & storage' }).click();
  await expect(dialog).toContainText('Storage overview');
  const cutoff = dialog.locator('#retention-before');
  await cutoff.fill('2026-03-01T00:00:00.000Z');
  await dialog.getByRole('button', { name: 'Save as default cutoff' }).click();
  await expect(page.locator('.toast')).toContainText('Default retention cutoff saved.');
  await expect.poll(async () => {
    const settings = await getSettings(page) as { retention?: { cutoff?: string | null } };
    return settings.retention?.cutoff;
  }).toBe('2026-03-01T00:00:00.000Z');

  await dialog.getByRole('tab', { name: 'Advanced' }).click();
  await expect(dialog).toContainText('Raw global settings (no secrets)');
  await expect(dialog).toContainText('2026-03-01T00:00:00.000Z');
  await expect(dialog).toContainText('Data format version');

  await dialog.getByRole('button', { name: /Back to days/ }).click();
  await expect(dialog).toBeHidden();
});
