import { expect, test, type Locator, type Page } from '@playwright/test';

const ROUTE = '/?token=e2e-token&profile=work&demo=1';

async function clickNav(page: Page, name: RegExp): Promise<void> {
  await page.locator('.side-nav:visible, nav.fixed:visible').first().waitFor();
  const side = page.locator('.side-nav').getByRole('button', { name });
  if (await side.isVisible()) {
    await side.click();
    return;
  }
  await page.locator('nav.fixed').getByRole('button', { name }).click();
}

function todayLabelInBucharest(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const get = (type: string): string => parts.find((part) => part.type === type)?.value ?? '';
  const date = new Date(Date.UTC(Number(get('year')), Number(get('month')) - 1, Number(get('day'))));
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  }).format(date);
}

async function openOutput(page: Page): Promise<void> {
  await clickNav(page, /^Output/);
  await expect(page.locator('.output-panel')).toBeVisible();
}

async function openReview(page: Page): Promise<void> {
  await clickNav(page, /^Review/);
  await expect(page.locator('.activities-panel')).toBeVisible();
}

async function openSettings(page: Page, tab?: string): Promise<Locator> {
  await page.locator('.side-nav:visible, nav.fixed:visible').first().waitFor();
  const side = page.locator('.side-nav').getByRole('button', { name: 'Settings' });
  if (await side.isVisible()) await side.click();
  else await page.locator('nav.fixed').getByRole('button', { name: 'Settings' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  if (tab) await dialog.getByRole('tab', { name: tab }).click();
  return dialog;
}

async function chooseOption(page: Page, trigger: Locator, option: string | RegExp): Promise<void> {
  await trigger.click();
  await page.getByRole('option', { name: option }).click();
}

async function selectLanguage(page: Page, value: 'en' | 'ro'): Promise<void> {
  await page.getByTestId('language-select').click();
  await page.getByRole('option', { name: value === 'ro' ? 'Română' : 'English' }).click();
}

test('synthetic demo review journey: select, edit, localize, draft, split allocation, persist', async ({ page }) => {
  const externalRequests: string[] = [];
  page.on('request', (request) => {
    const host = new URL(request.url()).hostname;
    if (host !== '127.0.0.1' && host !== 'localhost') externalRequests.push(request.url());
  });
  await page.goto(ROUTE);
  await expect(page.locator('.activity-card')).toHaveCount(3);
  await expect(page.getByTestId('date-picker-trigger')).toContainText('Fri, 8 Jan 2027');
  await expect(page.locator('.date-caption')).toContainText('Europe/Bucharest · 2 h 45 min confirmed');
  await expect(page.locator('.summary-strip')).toContainText('Selected items4');
  await expect(page.locator('.summary-strip')).toContainText('Confirmed time2 h 45 min');
  await expect(page.locator('.summary-strip')).toContainText('Unmatched1');

  // Pinned personal evidence stays outside select-all and shows as excluded, never in activity totals.
  const pinned = page.locator('.thread-card.is-pinned');
  await expect(pinned).toHaveCount(1);
  await expect(pinned.getByRole('checkbox').first()).toBeDisabled();
  await expect(pinned.getByRole('checkbox').first()).not.toBeChecked();
  await page.getByRole('button', { name: /Select all in filter/ }).click();
  await expect(page.locator('.threads-panel .count-chip')).toHaveText('4 selected');
  await expect(page.locator('.excluded-block')).toContainText('Personal planning note');
  await expect(page.locator('.excluded-block')).toContainText('Hidden personal');

  // Portal activity cites both local agent threads.
  const portal = page.locator('.activity-card').filter({ hasText: 'Drafted the customer portal validation rules' });
  await expect(portal.locator('.evidence-chip')).toHaveCount(2);
  await expect(portal.locator('.evidence-chip').first().locator('summary')).toContainText('APP-42');

  // Partial selection of a thread's snippets is available in the conversation popup.
  const firstThread = page.locator('.thread-card').first();
  await firstThread.getByRole('button', { name: /Inspect 4 snippets/ }).click();
  const snippetDialog = page.getByRole('dialog');
  await expect(snippetDialog).toBeVisible();
  await expect(snippetDialog.getByRole('log', { name: 'Conversation snippets' })).toBeVisible();
  await expect(snippetDialog.locator('.snippet-row')).toHaveCount(4);
  const firstSnippet = snippetDialog.locator('.snippet-row').first().getByRole('button');
  await expect(firstSnippet).toHaveAttribute('aria-pressed', 'true');
  await expect(snippetDialog).toContainText('4 of 4 snippets included');
  await firstSnippet.click();
  await expect(firstSnippet).toHaveAttribute('aria-pressed', 'false');
  await expect(snippetDialog).toContainText('3 of 4 snippets included');
  await firstSnippet.click();
  await expect(firstSnippet).toHaveAttribute('aria-pressed', 'true');
  await expect(snippetDialog).toContainText('4 of 4 snippets included');
  await snippetDialog.getByRole('button', { name: 'Close conversation' }).click();
  await expect(snippetDialog).toBeHidden();

  // Edit title and outcome details.
  await portal.getByRole('button', { name: 'Edit title, outcome & details' }).click();
  await portal.getByLabel('Title', { exact: true }).fill('Drafted customer portal validation rules and field checks');
  await chooseOption(page, portal.getByRole('combobox', { name: 'Outcome status' }), 'Drafted');
  await portal.getByLabel('Context / next step').fill('Validation draft is ready for pilot review.');
  await portal.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.locator('.toast')).toContainText('Activity saved');
  await expect(page.locator('.activity-card').filter({ hasText: 'Drafted customer portal validation rules and field checks' })).toHaveCount(1);

  // Daily preview in English.
  await openOutput(page);
  await page.getByRole('button', { name: 'Generate preview' }).click();
  const preview = page.locator('.report-preview');
  await expect(preview).toContainText('Drafted customer portal validation rules and field checks');
  await expect(preview).not.toContainText('330');
  await expect(preview).not.toContainText('Personal planning');
  await expect(page.locator('.preview-meta')).toContainText('Saved locally');

  // Romanian, then optional no-diacritics setting. The dropdown localizes both UI and outputs.
  await selectLanguage(page, 'ro');
  await expect(page.locator('.side-nav')).toContainText('Revizuire');
  await page.getByRole('button', { name: 'Generează previzualizarea' }).click();
  await expect(preview).toContainText('Actualizare zilnică');
  await page.getByRole('switch', { name: 'Română fără diacritice' }).click();
  await page.getByRole('button', { name: 'Generează previzualizarea' }).click();
  await expect(preview).toContainText('Actualizare zilnica');
  await expect(preview).toContainText('Mai trebuie sa verific remedierea exportului.');

  // Jira drafts: local only, two drafts, 135 minutes, same issue keys and no network.
  await selectLanguage(page, 'en');
  await expect(page.locator('.side-nav')).toContainText('Review');
  await openOutput(page);
  await page.getByRole('tab', { name: 'Jira worklog drafts' }).click();
  await page.getByRole('button', { name: 'Generate preview' }).click();
  await expect(preview).toContainText('"sent": false');
  const worklogText = await preview.textContent();
  const worklog = JSON.parse(worklogText ?? '{}') as { drafts: Array<{ issueKey: string; durationSeconds: number; destination: string }>; sent: boolean };
  expect(worklog.sent).toBe(false);
  expect(worklog.drafts).toHaveLength(2);
  expect(worklog.drafts.map((draft) => draft.issueKey).sort()).toEqual(['APP-42', 'OPS-17']);
  expect(worklog.drafts.reduce((sum, draft) => sum + draft.durationSeconds, 0)).toBe(8100);
  expect(worklog.drafts.every((draft) => draft.destination === 'jira-local-draft')).toBe(true);

  // Finance CSV: three pending rows, blank approved treatment, no personal data.
  await page.getByRole('tab', { name: 'Finance allocation' }).click();
  await page.getByRole('button', { name: 'Generate preview' }).click();
  await expect(preview).toContainText('work_date,entity,project,cost_center,activity_id,issue,description');
  await expect(preview).toContainText('PENDING_REVIEW,,RON,');
  await expect(preview).not.toContainText('Personal planning');
  const financeText = await preview.textContent();
  const financeLines = (financeText ?? '').trim().split(/\r?\n/);
  expect(financeLines).toHaveLength(4);
  expect(financeLines.slice(1).every((line) => line.includes('PENDING_REVIEW,,'))).toBe(true);

  // Allocation line split: exact reconciliation, then one line becomes unclassified.
  const allocationPanel = page.locator('.allocation-panel');
  await expect(allocationPanel.locator('.allocation-row')).toHaveCount(3);
  const portalAllocation = allocationPanel.locator('.allocation-row').filter({ hasText: 'APP-42' });
  await expect(portalAllocation).toContainText('CAPEX_CANDIDATE');
  await portalAllocation.getByRole('button', { name: 'Split line' }).click();
  const fieldsets = portalAllocation.locator('.split-allocation-form fieldset');
  await fieldsets.nth(0).getByLabel('Seconds').fill('3600');
  await fieldsets.nth(0).getByLabel('Phase').fill('Build');
  await fieldsets.nth(1).getByLabel('Seconds').fill('1800');
  await fieldsets.nth(1).getByLabel('Phase').fill('Support');
  await portalAllocation.getByRole('button', { name: 'Apply split' }).click();
  await expect(page.locator('.toast')).toContainText('Line split');
  await expect(allocationPanel.locator('.allocation-row')).toHaveCount(4);
  await expect(allocationPanel.locator('.allocation-row').filter({ hasText: 'APP-42' })).toHaveCount(2);
  await page.getByRole('button', { name: 'Generate preview' }).click();
  await expect.poll(async () => ((await preview.textContent()) ?? '').trim().split(/\r?\n/).length).toBe(5);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'docs/screenshots/allocation-review.png', fullPage: true });

  // Regenerate the daily after the allocation split so the saved draft is current again.
  await page.getByRole('tab', { name: 'Daily update' }).click();
  await expect(page.getByRole('tab', { name: 'Daily update' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('combobox', { name: 'Format' })).toContainText('Markdown');
  await page.getByRole('button', { name: 'Generate preview' }).click();
  await expect(page.locator('.preview-meta')).toContainText('Saved locally');
  await expect(page.locator('.preview-meta')).toContainText('daily · en · markdown');
  await expect(page.locator('.report-preview')).toContainText('Drafted customer portal validation rules and field checks');
  await page.waitForTimeout(500);

  // Close and reopen: edited title, saved draft, evidence links and unresolved item persist.
  await page.reload();
  await openOutput(page);
  await expect(page.locator('.preview-meta')).toContainText('Saved locally');
  await expect(page.locator('.report-preview')).toContainText('Drafted customer portal validation rules and field checks');
  await openReview(page);
  await expect(page.locator('.activity-card')).toHaveCount(3);
  await expect(page.locator('.activity-card').filter({ hasText: 'Drafted customer portal validation rules and field checks' })).toHaveCount(1);
  await expect(page.locator('.activity-card').filter({ hasText: 'Waiting for sample data.' })).toHaveCount(1);
  await expect(page.locator('.activity-card').filter({ hasText: 'Drafted customer portal validation rules and field checks' }).locator('.evidence-chip')).toHaveCount(2);
  await expect(page.locator('.excluded-block')).toContainText('Personal planning note');
  await page.waitForTimeout(700);
  await page.screenshot({ path: 'docs/screenshots/review-desktop.png', fullPage: true });

  expect(externalRequests).toEqual([]);
});

test('Jira delivery UI requires separate approval and submits only the approved draft to the synthetic local mock', async ({ page }) => {
  await page.goto(ROUTE);
  await expect(page.locator('.activity-card')).toHaveCount(3);
  const dialog = await openSettings(page, 'Jira');
  await expect(dialog).toContainText('Jira is configured');
  await dialog.getByRole('button', { name: 'Verify connection' }).click();
  await expect(page.locator('.toast')).toContainText('Jira connection verified');
  await expect(dialog.locator('.policy-status')).toContainText('Verified: Demo Jira User');
  await expect(dialog).toContainText('Time tracking enabled');
  await expect(dialog).toContainText('Browse yes · Work yes');

  await dialog.getByRole('button', { name: 'Prepare drafts from current selection' }).click();
  await expect(page.locator('.toast')).toContainText('Jira draft(s) prepared');
  const cards = dialog.locator('.jira-delivery-card');
  await expect(cards).toHaveCount(2);
  const portalCard = cards.filter({ hasText: 'APP-42' });
  await expect(portalCard).toContainText('DRAFT');
  await expect(portalCard).toContainText('jira:http://127.0.0.1:8090');
  await expect(portalCard.locator('.jira-payload')).toContainText('"timeSpentSeconds": 5400');

  await portalCard.getByRole('button', { name: 'Run checks' }).click();
  await expect(portalCard.locator('.jira-preflight')).toContainText('Checks passed');
  await expect(portalCard.locator('.jira-preflight')).toContainText('remaining estimate 28800 s');
  await portalCard.getByRole('button', { name: 'Approve draft' }).click();
  await expect(page.locator('.toast')).toContainText('Draft approved');
  await expect(portalCard.locator('.state-badge')).toHaveText('APPROVED');
  await expect(cards.filter({ hasText: 'OPS-17' }).locator('.state-badge')).toHaveText('DRAFT');

  await portalCard.getByRole('button', { name: 'Submit approved to Jira' }).click();
  await expect(page.locator('.toast')).toContainText('Submitted to Jira as worklog 20001');
  await expect(portalCard.locator('.state-badge')).toHaveText('SUBMITTED');
  await expect(portalCard).toContainText('20001');
  await expect(cards.filter({ hasText: 'OPS-17' }).locator('.state-badge')).toHaveText('DRAFT');
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'docs/screenshots/jira-delivery.png', fullPage: true });
  await dialog.getByRole('button', { name: 'Close' }).click();
});

test('removing the project policy from the UI unclassifies all time without changing confirmed totals', async ({ page }) => {
  await page.goto(ROUTE);
  await expect(page.locator('.activity-card')).toHaveCount(3);
  const dialog = await openSettings(page, 'Policy');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.policy-status')).toContainText('Active policy: DEMO-1');
  await dialog.getByRole('button', { name: 'Remove policy' }).click();
  await expect(page.locator('.toast')).toContainText('Policy removed');
  await expect(dialog.locator('.policy-status')).toContainText('No policy configured');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await openOutput(page);
  await page.getByRole('tab', { name: 'Finance allocation' }).click();
  await page.getByRole('button', { name: 'Generate preview' }).click();
  const preview = page.locator('.report-preview');
  await expect(preview).toContainText('UNCLASSIFIED');
  await expect(preview).not.toContainText('CAPEX_CANDIDATE');
  await expect(preview).not.toContainText('OPEX_CANDIDATE');
  await expect(page.locator('.date-caption')).toContainText('2 h 45 min confirmed');
  await expect(page.locator('.allocation-panel')).toContainText('No policy');
});

test('SQLite storage panel reports footprint and runs optimize/vacuum maintenance', async ({ page }) => {
  await page.goto(ROUTE);
  await expect(page.locator('.activity-card')).toHaveCount(3);
  const dialog = await openSettings(page, 'Retention & storage');
  await expect(dialog).toContainText('Storage overview');
  await expect(dialog.locator('.storage-panel')).toContainText('Total on disk');
  await expect(dialog.locator('.storage-panel')).toContainText('WAL / SHM');
  await expect(dialog.locator('.storage-panel')).toContainText('Profile work:');
  await dialog.getByRole('button', { name: 'Optimize database' }).click();
  await expect(page.locator('.toast')).toContainText('Database optimized');
  await dialog.getByRole('button', { name: 'Compact & free space' }).click();
  await expect(page.locator('.toast')).toContainText('Database vacuumed');
  await expect(dialog.locator('.storage-panel')).toContainText('INCREMENTAL');
  await dialog.getByRole('button', { name: 'Close' }).click();
});

test('settings integrates agent providers and clients & projects', async ({ page }) => {
  await page.goto(ROUTE);
  await expect(page.locator('.activity-card')).toHaveCount(3);
  const dialog = await openSettings(page, 'Providers');
  await expect(dialog).toContainText('Choose which agent providers');
  await expect(dialog.locator('.provider-card').first()).toBeVisible();
  await dialog.getByRole('tab', { name: 'Clients & projects' }).click();
  await expect(dialog).toContainText('Northwind');
  await expect(dialog).toContainText('Customer Portal');
  await expect(dialog.getByRole('combobox', { name: 'How you work' })).toContainText('I work at a company');
  await dialog.getByRole('button', { name: 'Close' }).click();
});

test('mobile layout keeps review and output usable without horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(ROUTE);
  await expect(page.locator('.activity-card')).toHaveCount(3);
  await expect(page.locator('.threads-panel')).toBeVisible();
  await expect(page.locator('.activities-panel')).toBeVisible();
  await expect(page.locator('.output-panel')).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.waitForTimeout(700);
  await page.screenshot({ path: 'docs/screenshots/review-mobile.png', fullPage: true });

  await openOutput(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await openSettings(page);
  const dialog = page.getByRole('dialog');
  for (const name of ['Sources', 'Policy', 'Jira', 'Retention & storage']) {
    await expect(dialog.getByRole('tab', { name })).toBeVisible();
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('language dropdown localizes the full UI in Romanian and persists across reload', async ({ page }) => {
  await page.goto(ROUTE);
  const language = page.getByTestId('language-select');
  await expect(language).toContainText('English');
  await selectLanguage(page, 'ro');
  await expect(page.locator('.side-nav')).toContainText('Revizuire');
  await expect(page.locator('.side-nav')).toContainText('Setări');
  await expect(page.locator('.activities-panel')).toContainText('Revizuiește activitățile');
  await expect(page.locator('.activities-panel')).toContainText('Timp confirmat');
  await expect(page.locator('.threads-panel')).toContainText('Alege ce să incluzi');
  await expect(page.getByRole('button', { name: 'Anulează' })).toBeVisible();
  await page.locator('.side-nav .nav-item').filter({ hasText: 'Rezultat' }).click();
  await expect(page.locator('.output-panel')).toContainText('Creează un rezultat');
  await expect(page.getByRole('tab', { name: 'Actualizare zilnică' })).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('language-select')).toContainText('Română');
  await expect(page.locator('.side-nav')).toContainText('Revizuire');
  await selectLanguage(page, 'en');
  await expect(page.locator('.side-nav')).toContainText('Review');
});

test('date picker supports month navigation, keyboard selection, today and clear', async ({ page }) => {
  await page.goto(ROUTE);
  const trigger = page.getByTestId('date-picker-trigger');
  await expect(trigger).toContainText('Fri, 8 Jan 2027');

  await trigger.click();
  const calendar = page.getByTestId('calendar');
  await expect(calendar).toBeVisible();
  await expect(calendar).toContainText('January 2027');
  await calendar.getByRole('button', { name: 'Next month' }).click();
  await expect(calendar).toContainText('February 2027');
  await calendar.getByRole('button', { name: 'Previous month' }).click();
  await expect(calendar).toContainText('January 2027');

  // Keyboard: move from the selected day to the next day and select it.
  const selectedDay = calendar.getByRole('button', { name: 'Friday, 8 January 2027' });
  await selectedDay.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('calendar')).toBeHidden();
  await expect(trigger).toContainText('Sat, 9 Jan 2027');
  await expect(page.locator('.activity-card')).toHaveCount(0);

  // Today jumps to the current day in the profile timezone.
  const todayLabel = todayLabelInBucharest();
  await trigger.click();
  await expect(page.getByTestId('calendar')).toBeVisible();
  await page.getByRole('button', { name: 'Today' }).click();
  await expect(trigger).toContainText(todayLabel);

  // Clear returns to today for the required work-date picker.
  await trigger.click();
  await expect(page.getByTestId('calendar')).toBeVisible();
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  await expect(trigger).toContainText(todayLabel);

  // Restore the demo day for any later tests.
  await trigger.click();
  await page.getByTestId('calendar').getByRole('button', { name: 'Friday, 8 January 2027' }).click();
  await expect(trigger).toContainText('Fri, 8 Jan 2027');
});

test('dark mode is the default and the theme toggle persists', async ({ page }) => {
  await page.goto(ROUTE);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.locator('.theme-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.locator('.theme-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});
