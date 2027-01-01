import { expect, test } from '@playwright/test';

const ROUTE = '/?token=e2e-token&profile=work&demo=1';

test('client and project selectors filter work, show client badges, and expose assignment fields', async ({ page }) => {
  await page.goto(ROUTE);
  await expect(page.locator('.activity-card')).toHaveCount(3);
  const clientFilter = page.locator('.work-context-bar').getByLabel('Client', { exact: true });
  const projectFilter = page.locator('.work-context-bar').getByLabel('Project', { exact: true });
  await expect(clientFilter).toBeVisible();
  await expect(projectFilter).toBeVisible();
  expect(await clientFilter.locator('option').allTextContents()).toEqual(['All clients', 'Internal', 'Northwind']);

  const cardWith = (title: string) => page.locator('.activity-card').filter({ has: page.locator('h3', { hasText: title }) });
  const portal = cardWith('Drafted the customer portal validation rules');
  await expect(portal.locator('.client-chip')).toContainText('Northwind');
  await expect(cardWith('Investigated the failed invoice export').locator('.client-chip')).toContainText('Internal');

  // Filter to Northwind: only Northwind work and threads remain visible.
  await clientFilter.selectOption({ label: 'Northwind' });
  await expect(page.locator('.activity-card')).toHaveCount(2);
  await expect(cardWith('Investigated the failed invoice export')).toHaveCount(0);
  await expect(page.locator('.date-caption')).toContainText('2 h confirmed');
  expect(await projectFilter.locator('option').allTextContents()).toEqual(['All projects', 'Customer Portal']);
  await projectFilter.selectOption({ label: 'Customer Portal' });
  await expect(page.locator('.activity-card')).toHaveCount(2);

  // Filter to Internal: only the operations activity remains.
  await clientFilter.selectOption({ label: 'Internal' });
  await expect(page.locator('.activity-card')).toHaveCount(1);
  await expect(cardWith('Investigated the failed invoice export')).toHaveCount(1);
  await expect(page.locator('.date-caption')).toContainText('45 min confirmed');

  // Back to all clients.
  await clientFilter.selectOption({ label: 'All clients' });
  await expect(page.locator('.activity-card')).toHaveCount(3);

  // Activity editor exposes client, project and role selectors without disabling providers.
  await portal.getByRole('button', { name: 'Edit title, outcome & details' }).click();
  await expect(portal.getByLabel('Client', { exact: true })).toHaveValue(/.+/);
  await expect(portal.getByLabel('Project', { exact: true })).toHaveValue(/.+/);
  await expect(portal.getByLabel('Role', { exact: true })).toHaveValue('fullstack');
  await portal.getByRole('button', { name: 'Close editor' }).click();

  // Clients & projects manager opens with existing clients and projects.
  await page.locator('.work-context-bar').getByRole('button', { name: 'Clients & projects' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Clients & projects');
  await expect(dialog).toContainText('Northwind');
  await expect(dialog).toContainText('Customer Portal');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();

  // Romanian localization of the new work context controls.
  await page.locator('.language-select select').selectOption('ro');
  await expect(page.locator('.work-context-bar')).toContainText('Toți clienții');
  await expect(page.locator('.work-context-bar').getByRole('button', { name: 'Clienți și proiecte' })).toBeVisible();
  await page.locator('.language-select select').selectOption('en');
});
