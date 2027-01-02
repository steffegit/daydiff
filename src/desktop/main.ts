import { createRequire } from 'node:module';
import type { MenuItemConstructorOptions } from 'electron';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { BrowserWindow as BrowserWindowType } from 'electron';
import { DaydiffService } from '../app/service.js';
import { startServer, type RunningServer } from '../web/server.js';
import { resolveDatabasePath } from '../db/paths.js';

const require = createRequire(import.meta.url);
const electron = require('electron') as typeof import('electron');
const { app, BrowserWindow, dialog, Menu, shell } = electron;

let service: DaydiffService | null = null;
let running: RunningServer | null = null;
let mainWindow: BrowserWindowType | null = null;
let quitting = false;

const smoke = process.env.DAYDIFF_DESKTOP_SMOKE === '1';

function shutdown(): void {
  const server = running;
  running = null;
  if (server) void server.close().catch(() => undefined);
  const current = service;
  service = null;
  if (current) {
    try { current.close(); } catch { /* already closed */ }
  }
}

async function createWindow(): Promise<void> {
  if (!running) throw new Error('Daydiff local server is not running');
  const window = new BrowserWindow({
    width: 1480,
    height: 980,
    minWidth: 960,
    minHeight: 640,
    show: false,
    title: 'Daydiff',
    backgroundColor: '#000000',
    autoHideMenuBar: process.platform !== 'darwin',
    // The web UI draws its own title bar; on macOS the traffic lights sit in its left inset.
    ...(process.platform === 'darwin' ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 18, y: 18 } } : {}),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  mainWindow = window;
  const allowedOrigin = new URL(running.url).origin;
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event, url) => {
    try {
      if (new URL(url).origin !== allowedOrigin) event.preventDefault();
    } catch { event.preventDefault(); }
  });
  window.once('ready-to-show', () => { if (!smoke) window.show(); });
  window.on('closed', () => { if (mainWindow === window) mainWindow = null; });
  await window.loadURL(running.url);
  if (smoke) {
    const title = await window.webContents.executeJavaScript('document.title') as string;
    const pdf = await renderPdf('<!DOCTYPE html><html><body><h1>Smoke</h1><img src="https://example.com/x.png"></body></html>');
    const pdfOk = Buffer.from(pdf.subarray(0, 5)).toString('latin1') === '%PDF-';
    process.stdout.write(`DAYDIFF_DESKTOP_SMOKE_OK title=${JSON.stringify(title)} urlOrigin=${allowedOrigin} pdf=${pdfOk ? pdf.byteLength : 'invalid'}\n`);
    app.quit();
  }
}

/**
 * Prints a self-contained report page to PDF in a hidden window that cannot run scripts or reach
 * the network. The page is written to a private temporary file and removed afterwards.
 */
async function renderPdf(html: string): Promise<Uint8Array> {
  const directory = mkdtempSync(join(tmpdir(), 'daydiff-pdf-'));
  const file = join(directory, 'report.html');
  const window = new BrowserWindow({
    show: false, width: 900, height: 1200,
    // Its own in-memory session, so blocking the network here never touches the main window.
    webPreferences: { partition: 'daydiff-pdf', sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false, spellcheck: false },
  });
  try {
    writeFileSync(file, html, { encoding: 'utf8', mode: 0o600 });
    window.webContents.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (_details, callback) => callback({ cancel: true }));
    await window.loadURL(pathToFileURL(file).toString());
    return await window.webContents.printToPDF({ pageSize: 'A4', printBackground: true, preferCSSPageSize: true, generateDocumentOutline: true });
  } finally {
    window.destroy();
    rmSync(directory, { recursive: true, force: true });
  }
}

async function start(): Promise<void> {
  const resolvedDatabase = resolveDatabasePath({ explicit: process.env.DAYDIFF_DESKTOP_DB });
  if (resolvedDatabase.migratedFrom) {
    process.stderr.write(`Daydiff: migrated local database from ${resolvedDatabase.migratedFrom} to ${resolvedDatabase.path} (legacy file preserved).\n`);
  } else if (resolvedDatabase.warning) {
    process.stderr.write(`Daydiff: ${resolvedDatabase.warning}\n`);
  }
  const dbPath = resolvedDatabase.path;
  const appPath = app.getAppPath();
  const webRoot = join(appPath, 'dist', 'web');
  const fixturesRoot = join(appPath, 'fixtures', 'demo');
  service = new DaydiffService({ dbPath });
  running = await startServer({ service, port: 0, webRoot, fixturesRoot, renderPdf });
  await createWindow();
}

function installMenu(): void {
  const isMac = process.platform === 'darwin';
  const template: MenuItemConstructorOptions[] = [
    ...(isMac ? [{ label: app.name, submenu: [{ role: 'about' as const }, { type: 'separator' as const }, { role: 'hide' as const }, { role: 'hideOthers' as const }, { role: 'unhide' as const }, { type: 'separator' as const }, { role: 'quit' as const }] }] : []),
    { label: 'File', submenu: [isMac ? { role: 'close' } : { role: 'quit' }] },
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'View', submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { role: 'close' }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  app.on('activate', () => { if (!mainWindow && running) void createWindow().catch((error) => { console.error(error); }); });
  app.on('before-quit', () => { quitting = true; shutdown(); });
  app.whenReady().then(async () => {
    if (process.platform === 'win32') app.setAppUserModelId('com.daydiff.app');
    installMenu();
    try { await start(); }
    catch (error) {
      const message = error instanceof Error ? error.message : 'Daydiff could not start';
      if (smoke) process.stderr.write(`DAYDIFF_DESKTOP_SMOKE_FAILED ${message}\n`);
      else dialog.showErrorBox('Daydiff could not start', message);
      shutdown();
      app.exit(1);
    }
  }).catch((error) => { console.error(error); app.exit(1); });
  process.on('exit', () => { if (!quitting) shutdown(); });
}
