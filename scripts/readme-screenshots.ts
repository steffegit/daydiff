// Regenerates the README images from the synthetic demo: `npm run docs:screenshots`.
// Needs a fresh `npm run build:web`. Nothing here reads real user data: provider
// detection runs against a throwaway home folder so no local paths end up in images.
import { mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, type Page } from '@playwright/test';
import { DaydiffService } from '../src/app/service.js';
import { DEMO_NOW, demoFixturesRoot, seedDemo } from '../src/demo/seed.js';
import { startServer } from '../src/web/server.js';

const OUT = resolve(process.cwd(), 'docs/assets/readme');
const VIEWPORT = { width: 1440, height: 900 };

const fakeHome = process.platform === 'win32' ? join(tmpdir(), 'daydiff-readme-home') : '/tmp/daydiff-readme-home';
rmSync(fakeHome, { recursive: true, force: true });
mkdirSync(join(fakeHome, '.claude', 'projects'), { recursive: true });
mkdirSync(join(fakeHome, '.codex', 'sessions'), { recursive: true });
process.env.HOME = fakeHome;
process.env.USERPROFILE = fakeHome;
for (const key of Object.keys(process.env)) {
  if (/^(XDG_|APPDATA|LOCALAPPDATA|CLAUDE_CONFIG_DIR|CODEX_HOME|T3CODE_HOME|OPENCODE_DATA_DIR|CURSOR_DATA_DIR|MUSE_HOME|COPILOT_HOME|KIRO_HOME|GROK_HOME|PI_CODING_AGENT_)/.test(key)) delete process.env[key];
}

const dbPath = resolve(process.cwd(), '.daydiff/readme-screenshots.sqlite');
rmSync(dbPath, { force: true });
mkdirSync(OUT, { recursive: true });

const service = new DaydiffService({ dbPath, clock: () => DEMO_NOW });
seedDemo(service, demoFixturesRoot(), { dbPath });
const running = await startServer({ service, profileId: 'work', port: 0, token: 'readme-token', demo: true });
const route = `${new URL(running.url).origin}/?token=readme-token&profile=work&demo=1&date=2027-01-08`;
const browser = await chromium.launch();

async function open(theme: 'dark' | 'light', viewport = VIEWPORT): Promise<Page> {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2, colorScheme: theme });
  await context.addInitScript((value) => window.localStorage.setItem('daydiff.theme', value), theme);
  const page = await context.newPage();
  await page.goto(route);
  await page.locator('.activity-card').first().waitFor();
  return page;
}

async function settle(page: Page): Promise<void> {
  await page.mouse.move(0, VIEWPORT.height - 1);
  await page.waitForTimeout(500);
}

async function shoot(page: Page, name: string): Promise<void> {
  await settle(page);
  await page.screenshot({ path: resolve(OUT, `${name}.png`) });
  process.stderr.write(`wrote docs/assets/readme/${name}.png\n`);
}

try {
  // Hero: the day, with a generated daily update in the output panel.
  const dark = await open('dark');
  await dark.getByRole('button', { name: 'Generate Daily update' }).click();
  await dark.locator('.report-preview').waitFor();
  await shoot(dark, 'hero-dark');

  // Month calendar in the sidebar, finance allocation in the output panel.
  await dark.locator('.app-sidebar').getByRole('radio', { name: 'Month' }).click();
  await dark.locator('.output-panel').getByRole('combobox', { name: 'Report audience' }).click();
  await dark.getByRole('option', { name: 'Finance allocation' }).click();
  await dark.locator('.output-panel').getByRole('button', { name: /^(Generate preview|Regenerate)$/ }).click();
  await dark.locator('.allocation-row').first().waitFor();
  await shoot(dark, 'calendar');
  await dark.locator('.app-sidebar').getByRole('radio', { name: 'List' }).click();

  // Confirming time on one activity.
  const portal = dark.locator('.activity-card').filter({ hasText: 'Drafted the customer portal validation rules' });
  await portal.locator('.activity-row').click();
  await dark.locator('.activities-panel').evaluate((element) => {
    const scroller = element.closest('main.workspace');
    if (scroller) scroller.scrollTop = element.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - 24;
  });
  await shoot(dark, 'confirm-time');
  await dark.context().close();

  const light = await open('light');
  await light.locator('.report-preview').waitFor();
  await shoot(light, 'hero-light');
  await light.context().close();

  // Settings: providers, with one expanded.
  const settings = await open('dark');
  await settings.locator('.settings-button').click();
  await settings.locator('.settings-page').getByRole('tab', { name: 'Providers' }).click();
  await settings.getByRole('button', { name: 'Set up Claude Code' }).click();
  await shoot(settings, 'settings');
  await settings.context().close();
} finally {
  await browser.close();
  await running.close();
  service.close();
  rmSync(dbPath, { force: true });
  rmSync(`${dbPath}-wal`, { force: true });
  rmSync(`${dbPath}-shm`, { force: true });
  rmSync(fakeHome, { recursive: true, force: true });
}
