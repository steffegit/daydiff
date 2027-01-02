import { expect, test, type Locator, type Page } from '@playwright/test';

const ROUTE = '/?token=e2e-token&profile=work&demo=1&date=2027-01-08';

function todayLabelInBucharest(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const get = (type: string): string => parts.find((part) => part.type === type)?.value ?? '';
  const date = new Date(Date.UTC(Number(get('year')), Number(get('month')) - 1, Number(get('day'))));
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
  }).format(date);
}

async function openOutput(page: Page): Promise<Locator> {
  const panel = page.locator('.output-panel');
  await page.locator('.day-header').waitFor();
  if (!(await panel.isVisible())) await page.locator('.output-toggle').click();
  await expect(panel).toBeVisible();
  return panel;
}

async function chooseAudience(page: Page, audience: string | RegExp): Promise<void> {
  const panel = await openOutput(page);
  await chooseOption(page, panel.getByRole('combobox', { name: 'Report audience' }), audience);
}

async function generate(page: Page, names: RegExp = /^(Generate preview|Regenerate)$/): Promise<void> {
  await page.locator('.output-panel').getByRole('button', { name: names }).first().click();
}

async function openSettings(page: Page, tab?: string): Promise<Locator> {
  await page.locator('.settings-button').click();
  const settings = page.locator('.settings-page');
  await expect(settings).toBeVisible();
  if (tab) await settings.getByRole('tab', { name: tab }).click();
  return settings;
}

async function closeSettings(page: Page): Promise<void> {
  await page.locator('.settings-back').click();
  await expect(page.locator('.settings-page')).toBeHidden();
}

async function chooseOption(page: Page, trigger: Locator, option: string | RegExp): Promise<void> {
  await trigger.click();
  await page.getByRole('option', { name: option }).click();
}

async function selectLanguage(page: Page, value: 'en' | 'ro'): Promise<void> {
  const settings = await openSettings(page);
  await settings.getByRole('tab').first().click();
  await settings.getByTestId('settings-language-select').click();
  await page.getByRole('option', { name: value === 'ro' ? 'Română' : 'English' }).click();
  await closeSettings(page);
}

test('synthetic demo review journey: select, edit, localize, draft, split allocation, persist', async ({ page }) => {
  const externalRequests: string[] = [];
  page.on('request', (request) => {
    const host = new URL(request.url()).hostname;
    if (host !== '127.0.0.1' && host !== 'localhost') externalRequests.push(request.url());
  });
  await page.goto(ROUTE);
  await expect(page.locator('.activity-card')).toHaveCount(3);
  await expect(page.getByTestId('date-picker-trigger')).toContainText('Friday, 8 January 2027');
  await expect(page.locator('.date-caption')).toContainText('Europe/Bucharest');
  await expect(page.locator('.day-total')).toHaveText('2h 45m');
  await expect(page.locator('.day-total')).toHaveAttribute('aria-label', '2 h 45 min confirmed');
  await expect(page.locator('.activities-panel .count-chip')).toHaveText('3');
  await expect(page.locator('.activities-panel')).toContainText('1 without an issue');

  // The one open question for the day: a task with time but no issue key.
  const needs = page.locator('.needs-box');
  await expect(needs.locator('.need-row')).toHaveCount(1);
  await expect(needs).toContainText('has no issue key');
  await expect(page.locator('.day-state')).toHaveText('1 needs you');

  // Pinned personal evidence is left out of the day and listed only behind "Show".
  await expect(page.locator('.hidden-work')).toContainText('1 private or excluded item left out.');
  await page.locator('.hidden-work').getByRole('button', { name: 'Show' }).click();
  await expect(page.locator('.excluded-block')).toContainText('Personal planning note');
  await expect(page.locator('.excluded-block')).toContainText('hidden personal');

  // Portal activity cites both local agent threads, listed inside the task.
  const portal = page.locator('.activity-card').filter({ hasText: 'Drafted the customer portal validation rules' });
  await portal.locator('.activity-row').click();
  await expect(portal.locator('.source-row')).toHaveCount(2);
  await expect(portal.locator('.source-row').first()).toContainText('APP-42');
  await expect(portal.locator('.source-row').first().getByRole('checkbox')).toBeChecked();

  // Partial selection of a thread's snippets is available in the conversation popup.
  await portal.locator('.source-row').first().locator('.source-title').click();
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
  await portal.getByLabel('Title in outputs', { exact: true }).fill('Drafted customer portal validation rules and field checks');
  await chooseOption(page, portal.getByRole('combobox', { name: 'Outcome status' }), 'Drafted');
  await portal.getByLabel('Context / next step').fill('Validation draft is ready for pilot review.');
  await portal.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.locator('.toast')).toContainText('Activity saved');
  await expect(page.locator('.activity-card').filter({ hasText: 'Drafted customer portal validation rules and field checks' })).toHaveCount(1);

  // Daily preview in English, in the output panel beside the day.
  // The output follows the review without a Generate step.
  const output = await openOutput(page);
  await expect(output.locator('.output-live')).toContainText('Updates as you review');
  const preview = page.locator('.report-preview');
  await expect(preview).toContainText('Drafted customer portal validation rules and field checks');
  await expect(preview).not.toContainText('330');
  await expect(preview).not.toContainText('Personal planning');
  await expect(page.locator('.preview-meta')).toContainText('Saved locally');

  // Romanian, then optional no-diacritics setting. The language setting localizes both UI and outputs.
  await selectLanguage(page, 'ro');
  await expect(page.locator('.app-sidebar')).toContainText('Setări');
  await generate(page, /^(Generează previzualizarea|Regenerează)$/);
  await expect(preview).toContainText('Actualizare zilnică');
  await output.getByRole('button', { name: 'Mai multe opțiuni de ieșire' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Română fără diacritice' }).click();
  await generate(page, /^(Generează previzualizarea|Regenerează)$/);
  await expect(preview).toContainText('Actualizare zilnica');
  await expect(preview).toContainText('Mai trebuie sa verific remedierea exportului.');

  // Jira drafts: local only, two drafts, 135 minutes, same issue keys and no network.
  await selectLanguage(page, 'en');
  await expect(page.locator('.app-sidebar')).toContainText('Settings');
  await chooseAudience(page, 'Jira worklog drafts');
  await generate(page, /^(Generate preview|Regenerate|Generate Jira worklog drafts)$/);
  await expect(preview).toContainText('"sent": false');
  const worklogText = await preview.textContent();
  const worklog = JSON.parse(worklogText ?? '{}') as { drafts: Array<{ issueKey: string; durationSeconds: number; destination: string }>; sent: boolean };
  expect(worklog.sent).toBe(false);
  expect(worklog.drafts).toHaveLength(2);
  expect(worklog.drafts.map((draft) => draft.issueKey).sort()).toEqual(['APP-42', 'OPS-17']);
  expect(worklog.drafts.reduce((sum, draft) => sum + draft.durationSeconds, 0)).toBe(8100);
  expect(worklog.drafts.every((draft) => draft.destination === 'jira-local-draft')).toBe(true);

  // Finance CSV: three pending rows, blank approved treatment, no personal data.
  await chooseAudience(page, 'Finance allocation');
  await generate(page);
  // CSV opens as a table; the raw file is one click away.
  const csv = page.locator('.csv-preview');
  const table = csv.getByRole('table', { name: 'Output as a table' });
  await expect(table.getByRole('columnheader')).toHaveCount(19);
  await expect(table.getByRole('columnheader').first()).toHaveText('Work date');
  await expect(table.locator('tbody tr')).toHaveCount(3);
  await expect(table.locator('tbody tr').filter({ hasText: 'APP-42' })).toContainText('PENDING_REVIEW');
  await expect(csv.locator('.csv-summary')).toHaveText('3 rows, 19 columns');
  await expect(csv).not.toContainText('Personal planning');
  await csv.getByRole('button', { name: 'Expand' }).click();
  const tableDialog = page.getByRole('dialog', { name: 'Finance allocation' });
  await expect(tableDialog.locator('tbody tr')).toHaveCount(3);
  await tableDialog.getByRole('button', { name: 'Close' }).click();
  await expect(tableDialog).toBeHidden();
  await csv.getByRole('tab', { name: 'Raw' }).click();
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
  await generate(page);
  await expect.poll(async () => ((await preview.textContent()) ?? '').trim().split(/\r?\n/).length).toBe(5);
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'docs/screenshots/allocation-review.png' });

  // Regenerate the daily after the allocation split so the saved draft is current again.
  await chooseAudience(page, 'Daily update');
  await expect(output.getByRole('combobox', { name: 'Format' })).toContainText('Markdown');
  await generate(page, /^(Generate preview|Regenerate|Generate Daily update)$/);
  await expect(page.locator('.preview-meta')).toContainText('Saved locally');
  await expect(page.locator('.preview-meta')).toContainText('daily · en · markdown');
  await expect(page.locator('.report-preview')).toContainText('Drafted customer portal validation rules and field checks');
  await page.waitForTimeout(500);

  // Close and reopen: edited title, saved draft, evidence links and unresolved item persist.
  await page.reload();
  await openOutput(page);
  await expect(page.locator('.preview-meta')).toContainText('Saved locally');
  await expect(page.locator('.report-preview')).toContainText('Drafted customer portal validation rules and field checks');
  await expect(page.locator('.activity-card')).toHaveCount(3);
  const edited = page.locator('.activity-card').filter({ hasText: 'Drafted customer portal validation rules and field checks' });
  await expect(edited).toHaveCount(1);
  await expect(page.locator('.activity-card').filter({ hasText: 'Waiting for sample data.' })).toHaveCount(1);
  await edited.locator('.activity-row').click();
  await expect(edited.locator('.source-row')).toHaveCount(2);
  await edited.getByRole('button', { name: 'Close editor' }).click();
  await page.locator('.hidden-work').getByRole('button', { name: 'Show' }).click();
  await expect(page.locator('.excluded-block')).toContainText('Personal planning note');
  await page.waitForTimeout(700);
  await page.screenshot({ path: 'docs/screenshots/review-desktop.png' });

  expect(externalRequests).toEqual([]);
});

test('sidebar lists days by week, switches to a month calendar and marks a day reviewed', async ({ page }) => {
  await page.goto(ROUTE);
  await expect(page.locator('.activity-card')).toHaveCount(3);
  const sidebar = page.locator('.app-sidebar');
  const friday = sidebar.locator('.day-row[data-date="2027-01-08"]');
  await expect(friday).toHaveAttribute('aria-current', 'date');
  await expect(friday).toContainText('2h 45m');
  await expect(sidebar.locator('.day-row[data-date="2027-01-11"]')).toContainText('Today');
  await expect(sidebar.locator('.day-row[data-date="2027-01-01"]')).toContainText('Holiday');

  // Picking another day in the list loads it.
  await sidebar.locator('.day-row[data-date="2027-01-07"]').click();
  await expect(page.getByTestId('date-picker-trigger')).toContainText('Thursday, 7 January 2027');
  await expect(page.locator('.activity-card')).toHaveCount(0);

  // Month view: calendar with work marks; choosing a date loads it and the choice persists.
  await sidebar.getByRole('radio', { name: 'Month' }).click();
  const calendar = page.getByTestId('sidebar-calendar');
  await expect(calendar).toContainText('January 2027');
  await calendar.getByRole('button', { name: /^Friday, 8 January 2027/ }).click();
  await expect(page.getByTestId('date-picker-trigger')).toContainText('Friday, 8 January 2027');
  await expect(page.locator('.activity-card')).toHaveCount(3);
  await expect(sidebar).toContainText('Confirmed this month');
  await page.reload();
  await expect(page.getByTestId('sidebar-calendar')).toBeVisible();
  await page.locator('.app-sidebar').getByRole('radio', { name: 'List' }).click();

  // Confirming waits for what needs you, then updates the header and the day list.
  await page.locator('.finalize-button').click();
  await expect(page.locator('.toast')).toContainText('Answer or skip what needs you first.');
  await page.locator('.needs-box').getByRole('button', { name: 'No issue' }).click();
  await expect(page.locator('.needs-box')).toBeHidden();
  await expect(page.locator('.needs-clear')).toContainText('Nothing needs you');
  await page.locator('.finalize-button').click();
  await expect(page.locator('.toast')).toContainText('Day confirmed');
  await expect(page.locator('.day-state')).toHaveText('Confirmed');
  await expect(page.locator('.finalize-button')).toBeHidden();
  await expect(page.locator('.day-row[data-date="2027-01-08"] svg').first()).toBeVisible();
  // Confirming never approves Jira: the worklogs wait in the Log to Jira dialog.
  await expect(page.locator('.jira-button')).toBeEnabled();
  await page.locator('.jira-button').click();
  const jira = page.getByRole('dialog', { name: 'Log 2 worklogs to Jira' });
  await expect(jira.locator('.jira-day-row')).toHaveCount(2);
  await expect(jira).toContainText('Not listed: 1 task without an issue key.');
  await expect(jira.getByRole('button', { name: 'Approve 2 worklogs' })).toBeEnabled();
  await jira.getByRole('button', { name: 'Cancel' }).click();
  await expect(jira).toBeHidden();
  await page.locator('.reopen-button').click();
  await expect(page.locator('.finalize-button')).toBeVisible();
});

test('command palette jumps to days and runs actions', async ({ page }) => {
  await page.goto(ROUTE);
  await expect(page.locator('.activity-card')).toHaveCount(3);
  await page.keyboard.press('ControlOrMeta+k');
  const palette = page.locator('.command-palette');
  await expect(palette).toBeVisible();
  await palette.getByRole('combobox').fill('7 January');
  await page.keyboard.press('Enter');
  await expect(palette).toBeHidden();
  await expect(page.getByTestId('date-picker-trigger')).toContainText('Thursday, 7 January 2027');

  await page.locator('.app-sidebar').getByRole('button', { name: /Search/ }).click();
  await expect(palette).toBeVisible();
  await palette.getByRole('combobox').fill('settings');
  await page.keyboard.press('Enter');
  await expect(page.locator('.settings-page')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.settings-page')).toBeHidden();
});

test('Jira worklogs are approved in the app and handed to the agent, never sent by Daydiff', async ({ page }) => {
  await page.goto(ROUTE);
  await expect(page.locator('.activity-card')).toHaveCount(3);
  const requests: string[] = [];
  page.on('request', (request) => { if (!request.url().startsWith(new URL(page.url()).origin)) requests.push(request.url()); });
  const settings = await openSettings(page, 'Jira');
  await expect(settings).toContainText('Daydiff never connects to Jira itself');
  await expect(settings).toContainText('daydiff mcp');

  await settings.getByRole('button', { name: /^Prepare drafts for/ }).click();
  await expect(page.locator('.toast')).toContainText('draft(s) ready for review');
  const rows = settings.locator('.jira-delivery-row');
  await expect(rows).toHaveCount(2);
  const portal = rows.filter({ hasText: 'APP-42' });
  await expect(portal).toContainText(/customer portal validation rules/);
  await expect(portal).toContainText('1h 30m');

  await portal.getByRole('button', { name: 'Approve' }).click();
  await expect(page.locator('.toast')).toContainText('Your agent can log it now');
  await expect(settings.locator('.jira-group', { hasText: 'Approved, waiting for your agent' }).locator('.jira-delivery-row')).toHaveCount(1);
  await expect(settings.locator('.jira-group', { hasText: 'Needs your approval' }).locator('.jira-delivery-row')).toContainText('OPS-17');

  const ready = await page.evaluate(async () => {
    const response = await fetch('/api/jira/ready?profileId=work', { headers: { 'X-Daydiff-Token': 'e2e-token' } });
    return response.json() as Promise<{ ready: Array<{ deliveryId: string; worklog: { issueKey: string; timeSpent: string } }> }>;
  });
  expect(ready.ready.map((item) => item.worklog)).toEqual([expect.objectContaining({ issueKey: 'APP-42', timeSpent: '1h 30m' })]);
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'docs/screenshots/jira-delivery.png' });
  await closeSettings(page);

  // The same flow from the day: approve what is left, then hand the prompt to the agent.
  await page.locator('.jira-button').click();
  const dialog = page.getByRole('dialog', { name: 'Log 1 worklog to Jira' });
  await expect(dialog.locator('.jira-day-row')).toHaveCount(1);
  await expect(dialog.locator('.jira-day-row')).toContainText('OPS-17');
  await dialog.getByRole('button', { name: 'Approve 1 worklog' }).click();
  const handoff = page.getByRole('dialog', { name: 'Approved 2 worklogs' });
  await expect(handoff).toContainText('jira-ready-worklogs');
  await expect(handoff).toContainText('2 approved worklogs are waiting for your agent.');
  await handoff.getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('.jira-button')).toContainText('Waiting for agent');

  // The agent reports each one logged; the day shows it.
  const approved = await page.evaluate(async () => {
    const response = await fetch('/api/jira/ready?profileId=work', { headers: { 'X-Daydiff-Token': 'e2e-token' } });
    return response.json() as Promise<{ ready: Array<{ deliveryId: string }> }>;
  });
  expect(approved.ready).toHaveLength(2);
  for (const [index, item] of approved.ready.entries()) {
    await page.evaluate(async ({ deliveryId, id }) => {
      await fetch('/api/jira/mark-logged', {
        method: 'POST', headers: { 'X-Daydiff-Token': 'e2e-token', 'Content-Type': 'application/json' },
        body: JSON.stringify({ profileId: 'work', deliveryId, jiraWorklogId: id }),
      });
    }, { deliveryId: item.deliveryId, id: String(30412 + index) });
  }
  await page.locator('.jira-button').click();
  const logged = page.getByRole('dialog', { name: 'Logged to Jira' });
  await expect(logged).toContainText('Worklog 30412');
  await logged.getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('.jira-button')).toContainText('Logged to Jira');
  expect(requests).toEqual([]);
});

test('removing the project policy from the UI unclassifies all time without changing confirmed totals', async ({ page }) => {
  await page.goto(ROUTE);
  await expect(page.locator('.activity-card')).toHaveCount(3);
  const settings = await openSettings(page, 'Policy');
  await expect(settings.locator('.policy-status')).toContainText('Active policy: DEMO-1');
  await settings.getByRole('button', { name: 'Remove policy' }).click();
  await expect(page.locator('.toast')).toContainText('Policy removed');
  await expect(settings.locator('.policy-status')).toContainText('No policy configured');
  await closeSettings(page);
  await chooseAudience(page, 'Finance allocation');
  await generate(page, /^(Generate preview|Regenerate|Generate Finance allocation)$/);
  const preview = page.locator('.csv-preview');
  await expect(preview).toContainText('UNCLASSIFIED');
  await expect(preview).not.toContainText('CAPEX_CANDIDATE');
  await expect(preview).not.toContainText('OPEX_CANDIDATE');
  await expect(page.locator('.day-total')).toHaveText('2h 45m');
  await expect(page.locator('.allocation-panel')).toContainText('No policy');
});

test('SQLite storage panel reports footprint and runs optimize/vacuum maintenance', async ({ page }) => {
  await page.goto(ROUTE);
  await expect(page.locator('.activity-card')).toHaveCount(3);
  const settings = await openSettings(page, 'Retention & storage');
  await expect(settings).toContainText('Storage overview');
  await expect(settings.locator('.storage-panel')).toContainText('Total on disk');
  await expect(settings.locator('.storage-panel')).toContainText('WAL / SHM');
  await expect(settings.locator('.storage-panel')).toContainText('Profile work:');
  await settings.getByRole('button', { name: 'Optimize database' }).click();
  await expect(page.locator('.toast')).toContainText('Database optimized');
  await settings.getByRole('button', { name: 'Compact & free space' }).click();
  await expect(page.locator('.toast')).toContainText('Database vacuumed');
  await expect(settings.locator('.storage-panel')).toContainText('INCREMENTAL');
  await closeSettings(page);
});

test('settings integrates agent providers and clients & projects', async ({ page }) => {
  await page.goto(ROUTE);
  await expect(page.locator('.activity-card')).toHaveCount(3);
  const settings = await openSettings(page, 'Providers');
  await expect(settings).toContainText('Choose which agent providers');
  await expect(settings.locator('.provider-card').first()).toBeVisible();
  await settings.getByRole('tab', { name: 'Clients & projects' }).click();
  await expect(settings).toContainText('Northwind');
  await expect(settings).toContainText('Customer Portal');
  await expect(settings.getByRole('combobox', { name: 'How you work' })).toContainText('I work at a company');
  await closeSettings(page);
});

test('mobile layout keeps review and output usable without horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(ROUTE);
  await expect(page.locator('.activity-card')).toHaveCount(3);
  await expect(page.locator('.activities-panel')).toBeVisible();
  await expect(page.locator('.output-panel')).toBeHidden();
  await expect(page.locator('.app-sidebar')).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.waitForTimeout(700);
  await page.screenshot({ path: 'docs/screenshots/review-mobile.png' });

  // The day list opens as a drawer.
  await page.getByRole('button', { name: 'Show sidebar' }).click();
  await expect(page.locator('.sidebar-drawer')).toBeVisible();
  await page.locator('.sidebar-drawer .day-row[data-date="2027-01-08"]').click();
  await expect(page.locator('.sidebar-drawer')).toBeHidden();

  await openOutput(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.locator('.output-panel').getByRole('button', { name: 'Hide output' }).click();
  await expect(page.locator('.output-panel')).toBeHidden();

  await page.getByRole('button', { name: 'Show sidebar' }).click();
  await page.locator('.sidebar-drawer .settings-button').click();
  const settings = page.locator('.settings-page');
  for (const name of ['Sources', 'Policy', 'Jira', 'Retention & storage']) {
    await expect(settings.getByRole('tab', { name })).toBeAttached();
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(settings).toBeHidden();
});

test('an open activity fits beside the sidebar and output panel without sideways scrolling', async ({ page }) => {
  // 1280px is the narrowest window that docks the output panel next to the sidebar.
  for (const width of [1024, 1280, 1480]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(ROUTE);
    await page.locator('.day-header').waitFor();
    const row = page.locator('[data-activity-id]', { hasText: 'validation rules' }).first();
    await row.locator('button').first().click();
    await expect(page.locator('.activity-editor')).toBeVisible();
    const overflow = await page.evaluate(() => {
      const workspace = document.querySelector('.workspace')!;
      const column = document.querySelector('.workspace > div')!.getBoundingClientRect();
      const sticking = [...document.querySelectorAll('.workspace .activity-sources li, .workspace .activity-editor *')]
        .filter((element) => element.getBoundingClientRect().right > column.right + 1).length;
      const header = document.querySelector('.day-header')!;
      return { workspace: workspace.scrollWidth - workspace.clientWidth, sticking, header: header.scrollWidth - header.clientWidth };
    });
    expect(overflow, `width ${width}`).toEqual({ workspace: 0, sticking: 0, header: 0 });
  }
});

test('Cmd+B and Ctrl+B slide the sidebar away and back, and leave typing alone', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(ROUTE);
  const sidebar = page.locator('.app-sidebar');
  const slot = page.locator('.sidebar-slot');
  await expect(sidebar).toBeVisible();

  await page.keyboard.press('Meta+b');
  await expect(slot).toHaveAttribute('data-open', 'false');
  await expect(sidebar).toBeHidden();
  await expect.poll(() => slot.evaluate((element) => element.getBoundingClientRect().width)).toBe(0);
  await expect(page.getByRole('button', { name: 'Show sidebar' })).toBeVisible();

  await page.keyboard.press('Control+b');
  await expect(sidebar).toBeVisible();
  await expect.poll(() => slot.evaluate((element) => element.getBoundingClientRect().width)).toBe(248);

  // The old shortcut still works.
  await page.keyboard.press('Meta+Backslash');
  await expect(sidebar).toBeHidden();
  await page.getByRole('button', { name: 'Show sidebar' }).click();
  await expect(sidebar).toBeVisible();

  // On a Mac, Ctrl+B inside a text field moves the caret, so it must not close the sidebar.
  if (process.platform === 'darwin') {
    await page.keyboard.press('Meta+k');
    const search = page.getByRole('dialog').getByRole('combobox').or(page.getByRole('dialog').getByRole('textbox')).first();
    await search.fill('abc');
    await page.keyboard.press('Control+b');
    await page.keyboard.press('Escape');
    await expect(sidebar).toBeVisible();
  }

  // The settings shortcut is no longer advertised next to the button.
  await expect(sidebar.locator('.settings-button')).not.toContainText('⌘,');
});

test('language setting localizes the full UI in Romanian and persists across reload', async ({ page }) => {
  await page.goto(ROUTE);
  await selectLanguage(page, 'ro');
  await expect(page.locator('.app-sidebar')).toContainText('Setări');
  await expect(page.locator('.app-sidebar')).toContainText('Zile');
  await expect(page.locator('.activities-panel')).toContainText('Activitate');
  await expect(page.getByRole('button', { name: 'Anulează' })).toBeVisible();
  await expect(page.locator('.finalize-button')).toContainText('Confirmă ziua');
  const output = await openOutput(page);
  await expect(output.getByRole('combobox', { name: 'Publicul raportului' })).toContainText('Actualizare zilnică');
  await page.reload();
  await expect(page.locator('.app-sidebar')).toContainText('Setări');
  const settings = await openSettings(page);
  await expect(settings.getByTestId('settings-language-select')).toContainText('Română');
  await closeSettings(page);
  await selectLanguage(page, 'en');
  await expect(page.locator('.app-sidebar')).toContainText('Settings');
});

test('date picker supports month navigation, keyboard selection, today and clear', async ({ page }) => {
  await page.goto(ROUTE);
  const trigger = page.getByTestId('date-picker-trigger');
  await expect(trigger).toContainText('Friday, 8 January 2027');

  await trigger.click();
  const calendar = page.getByTestId('calendar');
  const popover = page.locator('[data-radix-popper-content-wrapper]');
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
  await expect(trigger).toContainText('Saturday, 9 January 2027');
  await expect(page.locator('.activity-card')).toHaveCount(0);

  // Today jumps to the current day in the profile timezone.
  const todayLabel = todayLabelInBucharest();
  await trigger.click();
  await expect(page.getByTestId('calendar')).toBeVisible();
  await popover.getByRole('button', { name: 'Today', exact: true }).click();
  await expect(trigger).toContainText(todayLabel);

  // Clear returns to today for the required work-date picker.
  await trigger.click();
  await expect(page.getByTestId('calendar')).toBeVisible();
  await popover.getByRole('button', { name: 'Clear', exact: true }).click();
  await expect(trigger).toContainText(todayLabel);

  // Restore the demo day for any later tests.
  await trigger.click();
  await page.getByTestId('calendar').getByRole('button', { name: 'Friday, 8 January 2027' }).click();
  await expect(trigger).toContainText('Friday, 8 January 2027');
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
