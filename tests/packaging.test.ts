import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(process.cwd());
const read = (path: string): string => readFileSync(resolve(root, path), 'utf8');

describe('cross-platform packaging configuration', () => {
  const pkg = JSON.parse(read('package.json')) as {
    version: string; main: string; scripts: Record<string, string>;
    build: {
      appId: string; productName: string; asarUnpack: string[];
      mac: { target: string[]; identity: null; icon: string };
      dmg: { artifactName: string };
      win: { target: string[]; icon: string };
      linux: { target: string[]; icon: string; maintainer: string };
    };
  };

  it('defines an Electron desktop entry and unsigned macOS DMG/ZIP targets for both architectures in CI', () => {
    expect(pkg.main).toBe('dist/node/desktop/main.js');
    expect(pkg.scripts.desktop).toBeTruthy();
    expect(pkg.scripts['package:mac']).toContain('package-desktop.mjs --mac dmg zip');
    expect(pkg.scripts['package:win']).toContain('--win nsis zip');
    expect(pkg.scripts['package:linux']).toContain('--linux AppImage deb rpm tar.gz');
    expect(pkg.build.appId).toBe('com.daydiff.app');
    expect(pkg.build.mac.target).toEqual(['dmg', 'zip']);
    expect(pkg.build.mac.identity).toBeNull();
    expect(pkg.build.dmg.artifactName).toBe('daydiff-${version}-mac-${arch}.${ext}');
    expect(pkg.build.asarUnpack).toContain('node_modules/better-sqlite3/**/*');
    expect(pkg.build.win.target).toEqual(['nsis', 'zip']);
    expect(pkg.build.linux.target).toEqual(['AppImage', 'deb', 'rpm', 'tar.gz']);
    expect(pkg.build.linux.maintainer).toContain('@daydiff.example');
    expect(existsSync(resolve(root, 'src/desktop/main.ts'))).toBe(true);
  });

  it('has GitHub Actions for CI, unsigned DMG arm64/x64, Windows, Linux x64/arm64, Flatpak and BSD portable', () => {
    const ci = read('.github/workflows/ci.yml');
    expect(ci).toContain('npm run typecheck');
    expect(ci).toContain('npm test');
    expect(ci).toContain('npm run test:e2e');
    const workflow = read('.github/workflows/package.yml');
    expect(workflow).toContain('CSC_IDENTITY_AUTO_DISCOVERY: \'false\'');
    expect(workflow).toContain('macos-15');
    expect(workflow).toContain('arch: arm64');
    expect(workflow).toContain('macos-15-intel');
    expect(workflow).toContain('arch: x64');
    expect(workflow).toContain('--mac dmg zip');
    expect(workflow).toContain('--win nsis zip');
    expect(workflow).toContain('--linux AppImage deb rpm tar.gz');
    expect(workflow).toContain('ubuntu-24.04-arm');
    expect(workflow).toContain('scripts/build-flatpak.sh');
    expect(workflow).toContain('package:bsd');
    expect(workflow).toContain('DAYDIFF_DESKTOP_SMOKE_OK');
    expect(workflow).toContain('softprops/action-gh-release@v3');
    expect(workflow).toContain('SHA256SUMS.txt');
  });

  it('has a valid Flatpak manifest, wrapper, desktop entry and 512px icon', () => {
    const manifest = read('packaging/flatpak/com.daydiff.Daydiff.yml');
    expect(manifest).toContain('app-id: com.daydiff.Daydiff');
    expect(manifest).toContain('base: org.electronjs.Electron2.BaseApp');
    expect(manifest).toContain('command: daydiff-flatpak');
    expect(manifest).toContain('path: app');
    expect(read('packaging/flatpak/daydiff-flatpak.sh')).toContain('zypak-wrapper /app/daydiff/daydiff');
    expect(read('packaging/flatpak/com.daydiff.Daydiff.desktop')).toContain('Exec=daydiff-flatpak');
    const png = readFileSync(resolve(root, 'packaging/flatpak/icon.png'));
    expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(png.readUInt32BE(16)).toBe(512);
    expect(png.readUInt32BE(20)).toBe(512);
    const buildPng = readFileSync(resolve(root, 'build/icon.png'));
    expect(buildPng.readUInt32BE(16)).toBe(1024);
    expect(readFileSync(resolve(root, 'build/icon-mac.png')).readUInt32BE(16)).toBe(1024);
    const composer = JSON.parse(read('build/Daydiff.icon/icon.json')) as { groups: Array<{ layers: Array<{ 'image-name': string; glass: boolean }> }> };
    const layers = composer.groups.flatMap((group) => group.layers);
    expect(layers.map((layer) => layer['image-name']).sort()).toEqual(['Rays.svg', 'Sun.svg', 'Timeline.svg']);
    expect(layers.every((layer) => layer.glass && existsSync(resolve(root, 'build/Daydiff.icon/Assets', layer['image-name'])))).toBe(true);
  });

  it('documents and scripts portable BSD install flow and restores host ABI after Electron packaging', () => {
    expect(read('scripts/package-portable.mjs')).toContain('npm ci --omit=dev');
    expect(read('scripts/package-portable.mjs')).toContain('BSD-README.md');
    const packaging = read('scripts/package-desktop.mjs');
    expect(packaging).toContain('CSC_IDENTITY_AUTO_DISCOVERY');
    expect(packaging).toContain("['rebuild', 'better-sqlite3']");
    expect(packaging).toContain("shell: process.platform === 'win32'");
    expect(existsSync(resolve(root, 'scripts/build-flatpak.sh'))).toBe(true);
  });
});
