#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { resolve } from 'node:path';

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    stdio: 'inherit', env: options.env ?? process.env, timeout: options.timeout ?? 120_000,
    shell: process.platform === 'win32',
  });
  if (result.error) throw result.error;
  return result;
}

const smoke = process.argv.includes('--smoke');
const db = resolve(process.cwd(), '.daydiff/desktop-smoke.sqlite');
let status = 1;
try {
  if (run('npm', ['run', 'build']).status !== 0) throw new Error('build failed');
  if (run('npx', ['electron-builder', 'install-app-deps']).status !== 0) throw new Error('Electron native dependency rebuild failed');
  if (smoke) rmSync(db, { force: true });
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  if (smoke) {
    env.DAYDIFF_DESKTOP_SMOKE = '1';
    env.DAYDIFF_DESKTOP_DB = db;
  }
  const result = run('npx', ['electron', '.'], { env, timeout: smoke ? 60_000 : undefined });
  status = result.status ?? 1;
  if (smoke && result.stdout && !String(result.stdout).includes('DAYDIFF_DESKTOP_SMOKE_OK')) {
    process.stderr.write('Desktop smoke did not print the expected marker.\n');
    status = 1;
  }
} finally {
  const restore = spawnSync('npm', ['rebuild', 'better-sqlite3'], { stdio: 'inherit', shell: process.platform === 'win32' });
  if (restore.status !== 0) process.stderr.write('Warning: could not restore better-sqlite3 for host Node ABI.\n');
}
process.exit(status);
