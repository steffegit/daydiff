#!/usr/bin/env node
import { spawnSync } from 'node:child_process';

/** Icon Composer icons (Liquid Glass) need actool from Xcode 26 or later. */
function hasIconComposerSupport() {
  if (process.platform !== 'darwin') return false;
  const result = spawnSync('actool', ['--version'], { encoding: 'utf8' });
  if (result.status !== 0) return false;
  const version = /<key>short-bundle-version<\/key>\s*<string>(\d+)/.exec(result.stdout ?? '')?.[1];
  return Number(version) >= 26;
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    stdio: 'inherit', env: options.env ?? process.env, timeout: options.timeout ?? 30 * 60_000,
    shell: process.platform === 'win32',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} exited with ${result.status}`);
}

const args = process.argv.slice(2);
if (args.length === 0) {
  console.error('Usage: node scripts/package-desktop.mjs [--dir | --mac dmg zip | --win nsis zip | --linux AppImage deb rpm tar.gz] [--arm64|--x64]');
  process.exit(1);
}
try {
  run('npm', ['run', 'build']);
  // The Apple Calendar helper goes into the Mac app; it is skipped elsewhere.
  if (process.platform === 'darwin' && (args.includes('--mac') || args.includes('--dir'))) run('node', ['scripts/build-calendar-helper.mjs']);
  const env = { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: 'false' };
  const builderArgs = ['electron-builder', '--publish', 'never', ...args];
  // The Mac app uses build/Daydiff.icon for Liquid Glass. Without Xcode 26 it falls back to a flat PNG.
  if (process.platform === 'darwin' && (args.includes('--mac') || args.includes('--dir')) && !hasIconComposerSupport()) {
    process.stderr.write('Note: Xcode 26 actool not found; the Mac app gets the flat icon (build/icon-mac.png) instead of the Liquid Glass one.\n');
    builderArgs.push('-c.mac.icon=build/icon-mac.png');
  }
  run('npx', builderArgs, { env });
} finally {
  // electron-builder rebuilds native modules for the Electron ABI in place.
  // Restore better-sqlite3 for the host Node CLI/tests after packaging.
  const restore = spawnSync('npm', ['rebuild', 'better-sqlite3'], { stdio: 'inherit', shell: process.platform === 'win32' });
  if (restore.status !== 0) process.stderr.write('Warning: could not restore better-sqlite3 for host Node ABI; run "npm rebuild better-sqlite3".\n');
}
