import { rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { DaydiffService } from '../src/app/service.js';
import { DEMO_NOW, demoFixturesRoot, seedDemo } from '../src/demo/seed.js';
import { startServer } from '../src/web/server.js';
import { startMockJira } from '../mock/jira/server.mjs';

const dbPath = resolve(process.cwd(), '.daydiff/e2e.sqlite');
rmSync(dbPath, { force: true });
const jiraPort = Number(process.env.DAYDIFF_E2E_JIRA_PORT ?? 8090);
const mock = await startMockJira({ port: jiraPort, host: '127.0.0.1', baseUrl: `http://127.0.0.1:${jiraPort}` });
process.env.JIRA_BASE_URL = mock.url;
process.env.JIRA_EMAIL = mock.options.email;
process.env.JIRA_API_TOKEN = mock.options.token;
process.env.JIRA_TIMEOUT_MS = '5000';
const service = new DaydiffService({ dbPath, clock: () => DEMO_NOW });
seedDemo(service, demoFixturesRoot(), { dbPath });
const running = await startServer({ service, profileId: 'work', port: Number(process.env.DAYDIFF_E2E_PORT ?? 4173), token: 'e2e-token', demo: true });
process.stderr.write(`Daydiff e2e server ready on ${running.url} with synthetic Jira mock at ${mock.url}\n`);
const shutdown = (): void => {
  void Promise.allSettled([running.close(), mock.close()]).finally(() => { service.close(); process.exit(0); });
};
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
await new Promise<void>(() => undefined);
