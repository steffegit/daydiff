#!/usr/bin/env node
// Builds the macOS Apple Calendar helper (EventKit) into build/native/daydiff-calendar.
// On other systems, or without the Swift toolchain, it does nothing: Apple Calendar is then unavailable.
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(root, 'native', 'macos', 'DaydiffCalendar.swift');
const plist = join(root, 'native', 'macos', 'Info.plist');
const outDir = join(root, 'build', 'native');
const out = join(outDir, 'daydiff-calendar');

if (process.platform !== 'darwin') {
  console.log('Apple Calendar helper: skipped (not macOS).');
  process.exit(0);
}
if (spawnSync('xcrun', ['--find', 'swiftc'], { stdio: 'ignore' }).status !== 0) {
  console.warn('Apple Calendar helper: skipped (Swift toolchain not found; install the Xcode command line tools).');
  process.exit(0);
}
mkdirSync(outDir, { recursive: true });
const slices = [];
for (const arch of ['arm64', 'x86_64']) {
  const slice = `${out}-${arch}`;
  const result = spawnSync('xcrun', [
    'swiftc', '-O', '-target', `${arch}-apple-macos14.0`, source, '-o', slice,
    // The usage text macOS shows when it asks for calendar access.
    '-Xlinker', '-sectcreate', '-Xlinker', '__TEXT', '-Xlinker', '__info_plist', '-Xlinker', plist,
  ], { stdio: 'inherit' });
  if (result.status !== 0) { console.error(`Apple Calendar helper: swiftc failed for ${arch}.`); process.exit(1); }
  slices.push(slice);
}
const lipo = spawnSync('xcrun', ['lipo', '-create', ...slices, '-output', out], { stdio: 'inherit' });
for (const slice of slices) rmSync(slice, { force: true });
if (lipo.status !== 0) process.exit(1);
// Ad-hoc signing keeps the binary runnable on Apple silicon.
spawnSync('codesign', ['--force', '--sign', '-', '--identifier', 'com.daydiff.app.calendar', out], { stdio: 'inherit' });
console.log(`Apple Calendar helper: ${out}`);
