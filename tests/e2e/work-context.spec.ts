import { expect, test, type Locator, type Page } from '@playwright/test';

const ROUTE = '/?token=e2e-token&profile=work&demo=1&date=2027-01-08';

async function choose(page: Page, trigger: Locator, option: string): Promise<void> {
  await trigger.click();
  await page.getByRole('option', { name: option }).click();
}

test('client and project selectors filter work, show client badges, and expose assignment fields', async ({ page }) => {
  await page.goto(ROUTE);
  await expect(page.locator('.activity-card')).toHaveCount(3);
  const bar = page.locator('.work-context-bar');
  const clientFilter = bar.getByRole('combobox', { name: 'Client', exact: true });
  const projectFilter = bar.getByRole('combobox', { name: 'Project', exact: true });
  await expect(clientFilter).toBeVisible();
  await expect(projectFilter).toBeVisible();

  const cardWith = (title: string | RegExp) => page.locator('.activity-card').filter({ has: page.locator('.activity-title', { hasText: title }) });
  const portal = cardWith(/Drafted .*customer portal validation rules/);
  await expect(portal.locator('.client-chip')).toContainText('Northwind');
  await expect(cardWith('Investigated the failed invoice export').locator('.client-chip')).toContainText('Internal');

  // Filter to Northwind: only Northwind work and threads remain visible.
  await clientFilter.click();
  expect(await page.getByRole('option').allTextContents()).toEqual(['All clients', 'Internal', 'Northwind']);
  await page.getByRole('option', { name: 'Northwind' }).click();
  await expect(clientFilter).toContainText('Northwind');
  await expect(page.locator('.activity-card')).toHaveCount(2);
  await expect(cardWith('Investigated the failed invoice export')).toHaveCount(0);
  await expect(page.locator('.day-total')).toHaveText('2h');
  await projectFilter.click();
  expect(await page.getByRole('option').allTextContents()).toEqual(['All projects', 'Customer Portal']);
  await page.getByRole('option', { name: 'Customer Portal' }).click();
  await expect(page.locator('.activity-card')).toHaveCount(2);

  // Filter to Internal: only the operations activity remains.
  await choose(page, clientFilter, 'Internal');
  await expect(page.locator('.activity-card')).toHaveCount(1);
  await expect(cardWith('Investigated the failed invoice export')).toHaveCount(1);
  await expect(page.locator('.day-total')).toHaveText('45m');

  // Back to all clients.
  await choose(page, clientFilter, 'All clients');
  await expect(page.locator('.activity-card')).toHaveCount(3);

  // Activity editor exposes client, project and role selectors without disabling providers.
  await portal.locator('.activity-row').click();
  await expect(portal.getByRole('combobox', { name: 'Client', exact: true })).toContainText('Northwind');
  await expect(portal.getByRole('combobox', { name: 'Project', exact: true })).toContainText('Customer Portal');
  await expect(portal.getByRole('combobox', { name: 'Role', exact: true })).toContainText('Full stack');
  await portal.getByRole('button', { name: 'Close editor' }).click();

  // Clients & projects manager opens with existing clients and projects.
  await bar.getByRole('button', { name: 'Clients & projects' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Clients & projects');
  await expect(dialog).toContainText('Northwind');
  await expect(dialog).toContainText('Customer Portal');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();

  // Romanian localization of the new work context controls.
  const switchLanguage = async (name: string): Promise<void> => {
    await page.locator('.settings-button').click();
    await page.getByTestId('settings-language-select').click();
    await page.getByRole('option', { name }).click();
    await page.locator('.settings-back').click();
  };
  await switchLanguage('Română');
  await expect(page.locator('.work-context-bar')).toContainText('Toți clienții');
  await expect(page.locator('.work-context-bar').getByRole('button', { name: 'Clienți și proiecte' })).toBeVisible();
  await switchLanguage('English');
});
