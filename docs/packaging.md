# Desktop packaging and CI

Daydiff packages an unsigned Electron desktop shell around the same local server/UI. The app opens a loopback-only window, uses the canonical per-computer SQLite database (`~/.daydiff/daydiff.sqlite`) so CLI/desktop/MCP share the same data, and requires no external account or network connection.

## Artifact matrix

| Platform | Runner | Artifacts | Notes |
|---|---|---|---|
| macOS arm64 | `macos-15` | `daydiff-<version>-mac-arm64.dmg`, `.zip` | Unsigned/not notarized; ad-hoc linker signature only. Apple Silicon native. |
| macOS x64 | `macos-15-intel` | `daydiff-<version>-mac-x64.dmg`, `.zip` | Unsigned Intel build. |
| Windows x64 | `windows-latest` | `daydiff-<version>-win-x64-setup.exe` (NSIS), `daydiff-<version>-win-x64.zip` | Unsigned installer/portable ZIP. |
| Linux x64 | `ubuntu-24.04` | AppImage (`x86_64`), `.deb` (`amd64`), `.rpm` (`x86_64`), `.tar.gz` (`x64`), `.flatpak` | Electron desktop packages. |
| Linux arm64 | `ubuntu-24.04-arm` | Same Linux targets + `.flatpak` for `arm64` | Native ARM runner builds arm64 Electron/native module. |
| BSD / POSIX portable | `ubuntu-latest` | `daydiff-<version>-bsd-portable.tar.gz` | Node 22+ portable bundle for FreeBSD/OpenBSD/NetBSD; run `./install.sh` once. Electron has no native BSD target. |

CI workflows:

- `.github/workflows/ci.yml` — typecheck, Vitest, Playwright e2e and build/demo seed on every PR/main push.
- `.github/workflows/package.yml` — runs on `workflow_dispatch`, pushes to `main`, and `v*` tags. Builds the matrix above, smoke-tests packaged apps where practical, uploads artifacts, and attaches all artifacts plus `SHA256SUMS.txt` to a GitHub Release for `v*` tags.

Artifacts are unsigned by design (`CSC_IDENTITY_AUTO_DISCOVERY=false`, mac `identity: null`). You can sign/notarize the DMG or installer yourself; no Apple Developer ID, Windows certificate, or secrets are required to build.


## Tagged releases

Releases are driven by version tags. The package version must match the tag (`package.json` version `0.2.0` → tag `v0.2.0`):

```bash
git tag -a v0.2.0 -m "Daydiff v0.2.0"
git push origin v0.2.0
```

The tag triggers the packaging matrix. Once all six platform jobs pass, the `release` job validates the tag against `package.json`, creates `daydiff-v0.2.0-source.tar.gz` with `git archive`, generates `SHA256SUMS.txt`, and publishes a GitHub Release containing:

- macOS arm64 + x64 unsigned DMG and ZIP
- Windows x64 NSIS installer and portable ZIP
- Linux x64 + arm64 AppImage, deb, rpm, tar.gz and Flatpak
- BSD/POSIX portable tarball
- source archive plus GitHub's automatic Source code (zip/tar.gz) links
- `SHA256SUMS.txt`

If tag push events are not delivered, dispatch the workflow against the tag ref: `gh workflow run package.yml --ref v0.2.0`. Release notes are generated automatically, with the artifact summary above and the unsigned-build warning.

## Local commands

```bash
npm run desktop:smoke     # build, rebuild native module for Electron, launch headless marker smoke, restore Node ABI
npm run desktop           # run the desktop shell from source
npm run package:mac       # current arch: DMG + ZIP
npm run package:win       # Windows host: NSIS + ZIP
npm run package:linux     # Linux host: AppImage, deb, rpm, tar.gz
npm run package:bsd       # portable POSIX/BSD tar.gz (no Electron)
```

Packaging with electron-builder rebuilds `better-sqlite3` for the Electron ABI in `node_modules`; `scripts/package-desktop.mjs` automatically runs `npm rebuild better-sqlite3` afterward so the Node CLI/tests keep working. In CI each packaging job runs tests before packaging, so the Electron-ABI copy only lives inside the packaged app.

## Flatpak

`packaging/flatpak/com.daydiff.Daydiff.yml` uses `org.freedesktop.Platform//24.08` + `org.electronjs.Electron2.BaseApp//24.08`, runs Electron through `zypak-wrapper`, and installs the app icon/desktop entry. The wrapper launches `/app/daydiff/daydiff`, which is the electron-builder unpacked Linux directory staged by `scripts/prepare-flatpak.mjs`.

Local/CI steps (Ubuntu):

```bash
sudo apt-get install -y flatpak flatpak-builder rpm xvfb libfuse2
flatpak remote-add --user --if-not-exists flathub https://flathub.org/repo/flathub.flatpakrepo
flatpak install --user -y flathub org.freedesktop.Platform//24.08 org.freedesktop.Sdk//24.08 org.electronjs.Electron2.BaseApp//24.08
npm run package:linux
TARGET_ARCH=x64 npm run package:flatpak   # arm64 on an arm64 host/runner
```

Output: `release/daydiff-<version>-linux-<arch>.flatpak`.

## BSD / POSIX bundle

Electron does not ship FreeBSD/OpenBSD/NetBSD binaries. The BSD artifact is the same Daydiff CLI/UI/MCP application built from source for Node 22+:

1. Extract `daydiff-<version>-bsd-portable.tar.gz`.
2. Install Node.js 22+ and npm from OS packages.
3. Run `./install.sh` once (`npm ci --omit=dev`, compiling/downloading `better-sqlite3` for that OS).
4. Run `./bin/daydiff demo --no-serve`, `./bin/daydiff review --profile work --open`, or `./bin/daydiff mcp` (auto-selects the only profile).

The bundle includes built `dist/node`, `dist/web`, migrations, demo fixtures, docs, lockfile, and a `BSD-README.md`. The CI job smoke-tests the install/demo flow on Linux; actual FreeBSD/OpenBSD/NetBSD execution is not run by GitHub-hosted runners and remains an explicit portability caveat.

## Desktop shell behavior

- `src/desktop/main.ts` starts the existing `DaydiffService` and loopback server on a random port/token, then opens a sandboxed `BrowserWindow` (`contextIsolation`, no Node integration, no remote navigation/new windows).
- Database path: canonical `~/.daydiff/daydiff.sqlite` (same as CLI/MCP); override with `DAYDIFF_DESKTOP_DB` for smoke tests or `DAYDIFF_DB` for a shared explicit path.
- The app uses the same Onboarding/UI, migrations, demo fixtures, MCP/Jira DB state as the CLI. `DAYDIFF_DESKTOP_SMOKE=1` opens the window hidden, verifies the document title, prints `DAYDIFF_DESKTOP_SMOKE_OK`, and exits; CI uses this for packaged app smoke checks.
- The logo source is `docs/assets/logo-mark.svg`. `node scripts/generate-icon.mjs` renders `build/icon.png` (1024px, Windows and Linux), `build/icon-mac.png` (1024px on Apple's grid) and the 512px Flatpak icon from it.
- The Mac app icon is `build/Daydiff.icon`, an Icon Composer package with three glass layers (rays, sun, timeline), so it follows Liquid Glass and the dark, clear and tinted appearances on macOS 26. electron-builder compiles it with `actool`, which needs Xcode 26 or later; `scripts/package-desktop.mjs` falls back to `build/icon-mac.png` when that is missing, and the CI Mac job selects Xcode 26 when the runner has it.

## What was actually verified locally

- **macOS arm64**: `npm run package:mac` produced `release/daydiff-0.2.0-mac-arm64.dmg` and `.zip`; binary is Mach-O arm64; DMG is UDZO; app is unsigned/not notarized (only ad-hoc linker signature). The packaged `.app` passed `DAYDIFF_DESKTOP_SMOKE_OK`.
- **Linux x64**: built AppImage, deb, rpm and tar.gz inside an Ubuntu 24.04 Docker container; the Electron packaged binary could not be GUI-smoke-tested there due host arch/emulation, so Linux smoke runs in the native GitHub runner.
- **Flatpak x64**: built `daydiff-0.2.0-linux-x64.flatpak` inside Ubuntu 24.04 Docker with `flatpak-builder` and the Flathub Electron2 base app (icon size corrected to 512px). Runtime launch of the Flatpak bundle was not tested locally.
- **BSD portable**: built the tarball and verified extract → `./install.sh` → `bin/daydiff demo --no-serve` on macOS (Node 25); actual BSD OS not run.
- **Windows x64**, **macOS x64**, **Linux arm64**, and GitHub Actions execution were not run locally; they are defined in the CI matrix and should be validated on the first workflow run.
