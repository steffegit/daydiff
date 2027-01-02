import { rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { DaydiffService } from '../src/app/service.js';
import { DEMO_NOW, demoFixturesRoot, seedDemo } from '../src/demo/seed.js';
import { startServer } from '../src/web/server.js';

const dbPath = resolve(process.cwd(), '.daydiff/e2e.sqlite');
rmSync(dbPath, { force: true });
const service = new DaydiffService({ dbPath, clock: () => DEMO_NOW });
seedDemo(service, demoFixturesRoot(), { dbPath });
const running = await startServer({ service, profileId: 'work', port: Number(process.env.DAYDIFF_E2E_PORT ?? 4173), token: 'e2e-token', demo: true });
process.stderr.write(`Daydiff e2e server ready on ${running.url}\n`);
const shutdown = (): void => {
  void Promise.allSettled([running.close()]).finally(() => { service.close(); process.exit(0); });
};
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
await new Promise<void>(() => undefined);
