import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Audience, Locale, OutputFormat, ProfileKind, ProviderId, SourceType, WorkMode } from '../contracts.js';
import { DaydiffService } from '../app/service.js';
import { detectSetup, listRecentSessions, quickSetup } from '../app/setup.js';
import { AppleCalendar, findCalendarHelper } from '../integrations/apple-calendar.js';
import { AgentRunner, type Exec } from '../integrations/agent-runner.js';
import { AiAssistant } from '../app/ai.js';
import { WorkRules } from '../app/rules.js';
import { CalendarFeeds } from '../integrations/calendar-feeds.js';
import { Forges, runCommand, type CommandRunner } from '../integrations/forges.js';
import { monthlyReportHtml } from '../reports/monthly.js';
import { JiraService, JiraWorkflowError } from '../integrations/jira-service.js';
import { sessionToken } from '../util/id.js';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json; charset=utf-8', '.ico': 'image/x-icon',
};

class HttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

function jiraErrorStatus(code: string): number {
  if (code === 'APPROVAL_REQUIRED' || code === 'INVALID_STATE' || code === 'DRAFT_NOT_READY') return 409;
  if (code === 'DELIVERY_NOT_FOUND') return 404;
  return 400;
}

function errorStatus(message: string): number {
  if (/consent/i.test(message)) return 403;
  if (/outside the approved|symlink|canonical roots/i.test(message)) return 403;
  if (/cross-profile/i.test(message)) return 403;
  if (/expired|stale/i.test(message)) return 409;
  if (/not found|missing|unavailable/i.test(message)) return 404;
  return 400;
}

function sendJson(response: ServerResponse, status: number, value: unknown): void {
  const body = JSON.stringify(value);
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
  });
  response.end(body);
}

async function readJson(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = chunk as Buffer;
    size += buffer.length;
    if (size > 2 * 1024 * 1024) throw new HttpError(413, 'Request body is too large');
    chunks.push(buffer);
  }
  if (chunks.length === 0) return {};
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Expected object');
    return parsed as Record<string, unknown>;
  } catch {
    throw new HttpError(400, 'Request body must be valid JSON');
  }
}

function text(value: unknown, name: string, required = true): string {
  if (typeof value !== 'string' || (required && !value.trim())) throw new HttpError(400, `${name} is required`);
  return typeof value === 'string' ? value : '';
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function queryId(value: string | null): string | null | undefined {
  if (value === null) return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed === 'all') return null;
  return trimmed;
}

function optionalId(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') throw new HttpError(400, 'Identifier must be a string or null');
  const trimmed = value.trim();
  return trimmed || null;
}

export interface ServerOptions {
  service: DaydiffService;
  profileId?: string;
  port?: number;
  token?: string;
  webRoot?: string;
  fixturesRoot?: string;
  demo?: boolean;
  /** Renders a printable HTML page to PDF. The desktop app passes one; the plain server has none. */
  renderPdf?: (html: string) => Promise<Uint8Array>;
  /** Path of the Apple Calendar helper; found next to the app or in build/native when left out. */
  calendarHelper?: string | null;
}

export interface RunningServer {
  url: string;
  port: number;
  token: string;
  close(): Promise<void>;
}

export async function startServer(options: ServerOptions): Promise<RunningServer> {
  const { service } = options;
  const token = options.token ?? sessionToken();
  const webRoot = resolve(options.webRoot ?? join(process.cwd(), 'dist', 'web'));
  const indexFile = join(webRoot, 'index.html');
  if (!existsSync(indexFile)) throw new Error(`Web build not found at ${webRoot}. Run "npm run build:web" first.`);
  let boundPort = options.port ?? 0;

  const handler = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    const url = new URL(request.url ?? '/', `http://127.0.0.1:${boundPort}`);
    const method = request.method ?? 'GET';
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('X-Frame-Options', 'DENY');
    response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");

    if (url.pathname === '/health') { sendJson(response, 200, { ok: true }); return; }

    if (url.pathname.startsWith('/api/')) {
      if (request.headers['x-daydiff-token'] !== token) { sendJson(response, 401, { error: 'Session token is required' }); return; }
      const origin = request.headers.origin;
      const allowedOrigins = new Set([`http://127.0.0.1:${boundPort}`, `http://localhost:${boundPort}`]);
      if (origin && !allowedOrigins.has(origin)) { sendJson(response, 403, { error: 'Origin rejected' }); return; }
      try {
        const result = await routeApi(request, url, method, service, options);
        sendJson(response, 200, result);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        const status = error instanceof HttpError
          ? error.status
          : error instanceof JiraWorkflowError
            ? jiraErrorStatus(error.code)
            : errorStatus(message);
        process.stderr.write(`[daydiff] ${method} ${url.pathname}: ${message}\n`);
        sendJson(response, status, { error: message });
      }
      return;
    }

    if (method !== 'GET' && method !== 'HEAD') { response.writeHead(405); response.end(); return; }
    const requested = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
    const candidate = resolve(webRoot, `.${requested}`);
    if (!candidate.startsWith(`${webRoot}${sep}`) && candidate !== webRoot) { response.writeHead(403); response.end(); return; }
    let file = candidate;
    if (!existsSync(file) || !statSync(file).isFile()) {
      if (extname(requested)) { response.writeHead(404); response.end(); return; }
      file = indexFile;
    }
    const body = readFileSync(file);
    response.writeHead(200, {
      'Content-Type': MIME[extname(file)] ?? 'application/octet-stream', 'Content-Length': body.length,
      'Cache-Control': extname(file) === '.html' ? 'no-store' : 'public, max-age=3600',
    });
    response.end(method === 'HEAD' ? undefined : body);
  };

  const server: Server = createServer((request, response) => { void handler(request, response); });
  await new Promise<void>((resolvePromise, reject) => {
    server.once('error', reject);
    server.listen(options.port ?? 0, '127.0.0.1', () => resolvePromise());
  });
  boundPort = (server.address() as AddressInfo).port;
  const url = `http://127.0.0.1:${boundPort}/?token=${encodeURIComponent(token)}${options.profileId ? `&profile=${encodeURIComponent(options.profileId)}` : ''}${options.demo ? '&demo=1' : ''}`;
  return {
    url, port: boundPort, token,
    close: () => new Promise<void>((resolvePromise, reject) => server.close((error) => error ? reject(error) : resolvePromise())),
  };
}

/** The sample never reads the real accounts on this computer. */
const sampleRunner: CommandRunner = async (command) => { throw new Error(`${command} is not used in the sample`); };
function forgeRunner(options: ServerOptions): CommandRunner { return options.demo ? sampleRunner : runCommand; }
/** The sample never runs the person's agent CLIs. */
const sampleExec: Exec = async (command) => { throw new Error(`${command} is not used in the sample`); };
function assistant(service: DaydiffService, options: ServerOptions): AiAssistant {
  return new AiAssistant(service, new AgentRunner(service.dbPath, options.demo ? sampleExec : undefined));
}
/** The sample never touches the Mac's real calendars. */
function appleCalendar(service: DaydiffService, options: ServerOptions): AppleCalendar {
  return new AppleCalendar(service, options.demo ? null : findCalendarHelper(options.calendarHelper));
}

async function routeApi(request: IncomingMessage, url: URL, method: string, service: DaydiffService, options: ServerOptions): Promise<unknown> {
  const path = url.pathname;
  const query = url.searchParams;

  if (method === 'GET' && path === '/api/settings') return service.settings();
  if (method === 'PATCH' && path === '/api/settings') {
    const body = await readJson(request);
    return service.updateSettings(body);
  }
  if (method === 'GET' && path === '/api/profiles') return { schemaVersion: '1.0.0', profiles: service.repo.listProfiles() };
  if (method === 'POST' && path === '/api/profiles') {
    const body = await readJson(request);
    return service.initProfile({
      id: text(body.id, 'id'), name: typeof body.name === 'string' ? body.name : undefined,
      kind: (body.kind as ProfileKind | undefined) ?? 'work', locale: (body.locale as Locale | undefined) ?? 'en',
      timezone: text(body.timezone, 'timezone'), workingDays: Array.isArray(body.workingDays) ? body.workingDays.map(Number) : undefined,
      holidays: stringArray(body.holidays), authorizedRoots: stringArray(body.authorizedRoots),
      exclusions: stringArray(body.exclusions), clientBoundary: typeof body.clientBoundary === 'string' ? body.clientBoundary : null,
      noDiacritics: Boolean(body.noDiacritics), workMode: typeof body.workMode === 'string' ? body.workMode as WorkMode : undefined,
    });
  }
  if (method === 'GET' && path === '/api/state') {
    return service.state(text(query.get('profileId'), 'profileId'), {
      start: query.get('start') ?? undefined, end: query.get('end') ?? undefined, date: query.get('date') ?? undefined,
      selectionId: query.get('selectionId') ?? undefined, now: query.get('now') ?? undefined,
      clientId: queryId(query.get('clientId')), projectId: queryId(query.get('projectId')),
    });
  }
  if (method === 'GET' && path === '/api/work') {
    const profileId = text(query.get('profileId'), 'profileId');
    const profile = service.repo.requireProfile(profileId);
    return {
      schemaVersion: '1.0.0', profileId, workMode: profile.workMode,
      activeClientId: profile.activeClientId, activeProjectId: profile.activeProjectId,
      clients: service.listClients(profileId), projects: service.listProjects(profileId),
    };
  }
  if ((method === 'GET' || method === 'POST') && (path === '/api/clients' || path === '/api/work/clients')) {
    if (method === 'GET') return { clients: service.listClients(text(query.get('profileId'), 'profileId')) };
    const body = await readJson(request);
    const profileId = text(body.profileId, 'profileId');
    return service.createClient(profileId, {
      id: typeof body.id === 'string' && body.id.trim() ? body.id.trim() : undefined,
      name: text(body.name, 'name'),
      code: typeof body.code === 'string' ? body.code : null,
      color: typeof body.color === 'string' ? body.color : null,
    });
  }
  const clientMatch = /^\/api\/(?:work\/)?clients\/([^/]+)$/.exec(path);
  if (clientMatch) {
    const clientId = decodeURIComponent(clientMatch[1] ?? '');
    if (method === 'PATCH') {
      const body = await readJson(request);
      return service.updateClient(text(body.profileId ?? query.get('profileId'), 'profileId'), clientId, {
        name: typeof body.name === 'string' ? body.name : undefined,
        code: body.code === undefined ? undefined : typeof body.code === 'string' ? body.code : null,
        color: body.color === undefined ? undefined : typeof body.color === 'string' ? body.color : null,
      });
    }
    if (method === 'DELETE') {
      service.deleteClient(text(query.get('profileId'), 'profileId'), clientId);
      return { ok: true };
    }
  }
  if ((method === 'GET' || method === 'POST') && (path === '/api/projects' || path === '/api/work/projects')) {
    if (method === 'GET') return { projects: service.listProjects(text(query.get('profileId'), 'profileId'), queryId(query.get('clientId'))) };
    const body = await readJson(request);
    const profileId = text(body.profileId, 'profileId');
    return service.createProject(profileId, {
      id: typeof body.id === 'string' && body.id.trim() ? body.id.trim() : undefined,
      clientId: optionalId(body.clientId) ?? null,
      name: text(body.name, 'name'),
      code: typeof body.code === 'string' ? body.code : null,
      color: typeof body.color === 'string' ? body.color : null,
      role: typeof body.role === 'string' ? body.role : null,
    });
  }
  const projectMatch = /^\/api\/(?:work\/)?projects\/([^/]+)$/.exec(path);
  if (projectMatch) {
    const projectId = decodeURIComponent(projectMatch[1] ?? '');
    if (method === 'PATCH') {
      const body = await readJson(request);
      return service.updateProject(text(body.profileId ?? query.get('profileId'), 'profileId'), projectId, {
        name: typeof body.name === 'string' ? body.name : undefined,
        clientId: optionalId(body.clientId),
        code: body.code === undefined ? undefined : typeof body.code === 'string' ? body.code : null,
        color: body.color === undefined ? undefined : typeof body.color === 'string' ? body.color : null,
        role: body.role === undefined ? undefined : typeof body.role === 'string' ? body.role : null,
      });
    }
    if (method === 'DELETE') {
      service.deleteProject(text(query.get('profileId'), 'profileId'), projectId);
      return { ok: true };
    }
  }
  if (method === 'GET' && path === '/api/discover') return { candidates: service.discoverSources(text(query.get('profileId'), 'profileId')) };
  if (method === 'GET' && path === '/api/providers') {
    const profileId = query.get('profileId') ?? undefined;
    return service.providerCatalog(profileId);
  }
  if (method === 'POST' && path === '/api/providers/preview') {
    const body = await readJson(request);
    return service.providerPreview(
      text(body.profileId, 'profileId'),
      text(body.providerId, 'providerId') as ProviderId,
      typeof body.locator === 'string' ? body.locator : undefined,
    );
  }
  if (method === 'POST' && path === '/api/providers/preferences') {
    const body = await readJson(request);
    const profileId = text(body.profileId, 'profileId');
    if (Array.isArray(body.providers)) {
      const entries = body.providers.map((entry) => {
        const value = entry as Record<string, unknown>;
        return {
          providerId: text(value.providerId, 'providerId') as ProviderId,
          enabled: value.enabled === true,
          locator: typeof value.locator === 'string' ? value.locator : undefined,
        };
      });
      return service.setProviderPreferences(profileId, entries);
    }
    const status = service.setProviderPreference(profileId, text(body.providerId, 'providerId') as ProviderId, {
      enabled: body.enabled === true,
      locator: typeof body.locator === 'string' ? body.locator : body.locator === null ? null : undefined,
    });
    return { ...service.providerCatalog(profileId), provider: status };
  }
  if (method === 'GET' && path === '/api/setup/sessions') {
    const providerId = query.get('providerId');
    if (!providerId) throw new HttpError(400, 'providerId is required');
    return { schemaVersion: '1.0.0', ...listRecentSessions(service, providerId as ProviderId, new Date().toISOString()) };
  }
  if (method === 'GET' && path === '/api/setup/detect') return { schemaVersion: '1.0.0', ...detectSetup(service, new Date().toISOString()) };
  if (method === 'POST' && path === '/api/setup/quick') {
    const body = await readJson(request);
    return {
      schemaVersion: '1.0.0',
      ...quickSetup(service, {
        timezone: typeof body.timezone === 'string' ? body.timezone : undefined,
        locale: body.locale === 'ro' ? 'ro' : 'en',
        providerIds: stringArray(body.providerIds) as ProviderId[],
        financeEnabled: body.financeEnabled === true,
        suggestionsEnabled: body.suggestionsEnabled === true,
      }),
    };
  }
  if (method === 'POST' && path === '/api/sources/refresh') {
    const body = await readJson(request);
    const profileId = text(body.profileId, 'profileId');
    const local = service.refreshSources(profileId);
    const calendars = await new CalendarFeeds(service).refresh(profileId);
    const apple = await appleCalendar(service, options).refresh(profileId);
    const forges = await new Forges(service, forgeRunner(options)).refresh(profileId);
    return {
      schemaVersion: '1.0.0', ...local, imported: local.imported + calendars.imported + apple.imported + forges.imported,
      failed: local.failed + calendars.failed + apple.failed + forges.failed, calendars: calendars.feeds,
    };
  }
  if (method === 'GET' && path === '/api/forges') {
    const profileId = text(query.get('profileId'), 'profileId');
    return { schemaVersion: '1.0.0', profileId, forges: await new Forges(service, forgeRunner(options)).status(profileId) };
  }
  if (method === 'POST' && path === '/api/forges/connect') {
    const body = await readJson(request);
    const profileId = text(body.profileId, 'profileId');
    const forge = text(body.forge, 'forge') as 'github' | 'gitlab';
    const result = await new Forges(service, forgeRunner(options)).connect(profileId, forge);
    return { schemaVersion: '1.0.0', profileId, ...result, forges: await new Forges(service, forgeRunner(options)).status(profileId) };
  }
  if (method === 'POST' && path === '/api/forges/disconnect') {
    const body = await readJson(request);
    const profileId = text(body.profileId, 'profileId');
    new Forges(service, forgeRunner(options)).disconnect(profileId, text(body.forge, 'forge') as 'github' | 'gitlab');
    return { schemaVersion: '1.0.0', profileId, forges: await new Forges(service, forgeRunner(options)).status(profileId) };
  }
  if (method === 'GET' && path === '/api/reports/month') {
    const profileId = text(query.get('profileId'), 'profileId');
    const locale = query.get('locale') === 'ro' ? 'ro' : query.get('locale') === 'en' ? 'en' : undefined;
    const report = service.monthlyReport(profileId, text(query.get('month'), 'month'), locale);
    return { schemaVersion: '1.0.0', report, html: monthlyReportHtml(report), pdfAvailable: Boolean(options.renderPdf) };
  }
  if (method === 'POST' && path === '/api/reports/month/pdf') {
    const body = await readJson(request);
    if (!options.renderPdf) throw new HttpError(501, 'PDF export needs the desktop app; use Print and choose Save as PDF');
    const locale = body.locale === 'ro' ? 'ro' : body.locale === 'en' ? 'en' : undefined;
    const report = service.monthlyReport(text(body.profileId, 'profileId'), text(body.month, 'month'), locale);
    const pdf = await options.renderPdf(monthlyReportHtml(report));
    const person = report.person.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'work';
    return { schemaVersion: '1.0.0', filename: `daydiff-${report.month}-${person}.pdf`, base64: Buffer.from(pdf).toString('base64') };
  }
  if (method === 'GET' && path === '/api/rules') {
    const profileId = text(query.get('profileId'), 'profileId');
    return { schemaVersion: '1.0.0', profileId, rules: new WorkRules(service.repo).list(profileId) };
  }
  if (method === 'POST' && path === '/api/rules') {
    const body = await readJson(request);
    const profileId = text(body.profileId, 'profileId');
    service.repo.requireProfile(profileId);
    const result = new WorkRules(service.repo).create(profileId, { workspace: text(body.workspace, 'workspace'), label: text(body.label, 'label'), projectId: text(body.projectId, 'projectId') });
    return { schemaVersion: '1.0.0', profileId, ...result };
  }
  if (method === 'POST' && path === '/api/rules/remove') {
    const body = await readJson(request);
    const profileId = text(body.profileId, 'profileId');
    const rules = new WorkRules(service.repo);
    rules.remove(profileId, text(body.ruleId, 'ruleId'));
    return { schemaVersion: '1.0.0', profileId, rules: rules.list(profileId) };
  }
  if (method === 'GET' && path === '/api/ai/status') {
    return { schemaVersion: '1.0.0', ...await assistant(service, options).status({ checkServers: query.get('checkServers') === '1' }) };
  }
  if (method === 'POST' && path === '/api/ai/suggest') {
    const body = await readJson(request);
    const profileId = text(body.profileId, 'profileId');
    return { schemaVersion: '1.0.0', profileId, ...await assistant(service, options).suggestDay(profileId, text(body.selectionId, 'selectionId')) };
  }
  if (method === 'POST' && path === '/api/ai/issue-titles') {
    const body = await readJson(request);
    const profileId = text(body.profileId, 'profileId');
    const keys = Array.isArray(body.keys) ? body.keys.filter((key): key is string => typeof key === 'string') : [];
    return { schemaVersion: '1.0.0', profileId, ...await assistant(service, options).lookupIssueTitles(profileId, keys) };
  }
  if (method === 'POST' && path === '/api/ai/jira') {
    const body = await readJson(request);
    const profileId = text(body.profileId, 'profileId');
    return { schemaVersion: '1.0.0', profileId, ...await assistant(service, options).sendJira(profileId, typeof body.locale === 'string' ? body.locale : 'en') };
  }
  if (method === 'GET' && path === '/api/calendars/apple') {
    const profileId = text(query.get('profileId'), 'profileId');
    return { schemaVersion: '1.0.0', profileId, apple: await appleCalendar(service, options).status(profileId) };
  }
  if (method === 'POST' && path === '/api/calendars/apple/connect') {
    const body = await readJson(request);
    const profileId = text(body.profileId, 'profileId');
    const apple = appleCalendar(service, options);
    const result = await apple.connect(profileId);
    return { schemaVersion: '1.0.0', profileId, ...result, apple: await apple.status(profileId) };
  }
  if (method === 'POST' && path === '/api/calendars/apple/disconnect') {
    const body = await readJson(request);
    const profileId = text(body.profileId, 'profileId');
    const apple = appleCalendar(service, options);
    apple.disconnect(profileId);
    return { schemaVersion: '1.0.0', profileId, apple: await apple.status(profileId) };
  }
  if (method === 'GET' && path === '/api/calendars') {
    const profileId = text(query.get('profileId'), 'profileId');
    return { schemaVersion: '1.0.0', profileId, feeds: new CalendarFeeds(service).list(profileId) };
  }
  if (method === 'POST' && path === '/api/calendars') {
    const body = await readJson(request);
    const profileId = text(body.profileId, 'profileId');
    const added = await new CalendarFeeds(service).add(profileId, { url: text(body.url, 'url'), name: typeof body.name === 'string' ? body.name : undefined });
    return { schemaVersion: '1.0.0', ...added };
  }
  if (method === 'POST' && path === '/api/calendars/remove') {
    const body = await readJson(request);
    const profileId = text(body.profileId, 'profileId');
    new CalendarFeeds(service).remove(profileId, text(body.feedId, 'feedId'));
    return { schemaVersion: '1.0.0', profileId, feeds: new CalendarFeeds(service).list(profileId) };
  }
  if (method === 'POST' && path === '/api/providers/import') {
    const body = await readJson(request);
    return service.importProvider(text(body.profileId, 'profileId'), text(body.providerId, 'providerId') as ProviderId, {
      consent: body.consent === true,
      locator: typeof body.locator === 'string' ? body.locator : undefined,
      hidden: body.hidden === true,
    });
  }
  if (method === 'GET' && path === '/api/exclusions') {
    const profileId = text(query.get('profileId'), 'profileId');
    return { schemaVersion: '1.0.0', profileId, exclusions: service.reviewExclusions(profileId) };
  }
  if (method === 'POST' && path === '/api/exclusions') {
    const body = await readJson(request);
    const exclusion = service.addReviewExclusion(text(body.profileId, 'profileId'), {
      kind: text(body.kind, 'kind'),
      value: text(body.value, 'value'),
      providerId: typeof body.providerId === 'string' ? body.providerId : null,
    });
    return { schemaVersion: '1.0.0', exclusion };
  }
  const exclusionMatch = /^\/api\/exclusions\/([^/]+)$/.exec(path);
  if (method === 'DELETE' && exclusionMatch) {
    service.removeReviewExclusion(text(query.get('profileId'), 'profileId'), decodeURIComponent(exclusionMatch[1] ?? ''));
    return { ok: true };
  }
  if (method === 'POST' && path === '/api/preview-import') {
    const body = await readJson(request);
    return service.previewImport(text(body.profileId, 'profileId'), text(body.type, 'type') as SourceType, text(body.locator, 'locator'));
  }
  if (method === 'POST' && path === '/api/import') {
    const body = await readJson(request);
    const type = text(body.type, 'type');
    const profileId = text(body.profileId, 'profileId');
    if (type === 'issue-catalog') return service.importIssues(profileId, text(body.locator, 'locator'));
    if (type === 'policy') return service.importPolicy(profileId, body.document);
    return service.import(profileId, type as SourceType, text(body.locator, 'locator'), { consent: body.consent === true, hidden: body.hidden === true });
  }
  if (method === 'POST' && path === '/api/policy/import') {
    const body = await readJson(request);
    return service.importPolicy(text(body.profileId, 'profileId'), body.document);
  }
  if (method === 'DELETE' && path.startsWith('/api/policy/')) {
    const profileId = text(query.get('profileId'), 'profileId');
    service.removePolicy(profileId, decodeURIComponent(path.slice('/api/policy/'.length)));
    return { ok: true };
  }
  if (method === 'POST' && path === '/api/selection') {
    const body = await readJson(request);
    return service.createSelection(text(body.profileId, 'profileId'), {
      evidenceIds: stringArray(body.evidenceIds), evidenceParts: (body.evidenceParts as Record<string, string[]> | undefined) ?? {},
      start: typeof body.start === 'string' ? body.start : undefined, end: typeof body.end === 'string' ? body.end : undefined,
      now: typeof body.now === 'string' ? body.now : undefined,
    });
  }
  if (method === 'POST' && path === '/api/activity') {
    const body = await readJson(request);
    return service.addManualActivity(text(body.profileId, 'profileId'), {
      title: text(body.title, 'title'), status: body.status as never, project: typeof body.project === 'string' ? body.project : null,
      client: typeof body.client === 'string' ? body.client : null, issue: typeof body.issue === 'string' ? body.issue : null,
      clientId: optionalId(body.clientId), projectId: optionalId(body.projectId),
      role: typeof body.role === 'string' ? body.role : null,
      context: typeof body.context === 'string' ? body.context : null, blocker: typeof body.blocker === 'string' ? body.blocker : null,
      workDate: typeof body.workDate === 'string' ? body.workDate : undefined,
      confirmedSeconds: body.confirmedSeconds === null || body.confirmedSeconds === undefined ? null : Number(body.confirmedSeconds),
      billability: body.billability as never,
    });
  }
  if (method === 'POST' && path === '/api/activity/merge') {
    const body = await readJson(request);
    return service.mergeActivities(text(body.profileId, 'profileId'), text(body.targetId, 'targetId'), text(body.sourceId, 'sourceId'));
  }
  const activityMatch = /^\/api\/activity\/([^/]+)(?:\/(split|time))?$/.exec(path);
  if (activityMatch) {
    const activityId = decodeURIComponent(activityMatch[1] ?? '');
    const action = activityMatch[2];
    if (method === 'PATCH' && !action) {
      const body = await readJson(request);
      return service.updateActivity(text(body.profileId, 'profileId'), activityId, (body.changes as Record<string, unknown> | undefined) ?? {});
    }
    if (method === 'POST' && action === 'split') {
      const body = await readJson(request);
      if (Array.isArray(body.partIds)) {
        return service.splitActivityParts(text(body.profileId, 'profileId'), activityId, stringArray(body.partIds), text(body.title, 'title', false));
      }
      return service.splitActivity(text(body.profileId, 'profileId'), activityId, stringArray(body.evidenceIds), text(body.title, 'title', false));
    }
    if (method === 'POST' && action === 'time') {
      const body = await readJson(request);
      return service.confirmTime(text(body.profileId, 'profileId'), activityId, {
        entryId: typeof body.entryId === 'string' ? body.entryId : undefined,
        workDate: typeof body.workDate === 'string' ? body.workDate : undefined,
        confirmedSeconds: Number(body.confirmedSeconds), startAt: typeof body.startAt === 'string' && body.startAt ? body.startAt : null,
        billability: body.billability as never, origin: body.origin as never,
      });
    }
  }
  const evidenceMatch = /^\/api\/evidence\/([^/]+)(?:\/(source))?$/.exec(path);
  if (evidenceMatch) {
    const evidenceId = decodeURIComponent(evidenceMatch[1] ?? '');
    if (method === 'DELETE' && !evidenceMatch[2]) {
      service.deleteEvidence(text(query.get('profileId'), 'profileId'), evidenceId);
      return { ok: true };
    }
    if (method === 'GET' && evidenceMatch[2] === 'source') {
      return { source: service.resolveEvidence(text(query.get('profileId'), 'profileId'), evidenceId) };
    }
  }
  if (method === 'GET' && path === '/api/days') {
    const from = query.get('from') ?? undefined;
    const to = query.get('to') ?? undefined;
    const valid = (value: string | undefined): boolean => value === undefined || /^\d{4}-\d{2}-\d{2}$/.test(value);
    if (!valid(from) || !valid(to)) throw new HttpError(400, 'from and to must be YYYY-MM-DD dates');
    return service.daySummaries(text(query.get('profileId'), 'profileId'), from, to);
  }
  if (method === 'GET' && path === '/api/report/latest') {
    const profileId = text(query.get('profileId'), 'profileId');
    const audience = text(query.get('audience'), 'audience') as Audience;
    service.repo.requireProfile(profileId);
    return { report: service.repo.latestReport(profileId, audience) };
  }
  if (method === 'GET' && path === '/api/policy') {
    const profileId = text(query.get('profileId'), 'profileId');
    service.repo.requireProfile(profileId);
    return { policy: service.repo.latestPolicy(profileId) };
  }
  if (method === 'POST' && path === '/api/day/confirm') {
    const body = await readJson(request);
    return service.confirmDay(text(body.profileId, 'profileId'), text(body.selectionId, 'selectionId'));
  }
  if (method === 'POST' && path === '/api/needs/dismiss') {
    const body = await readJson(request);
    return service.dismissNeed(text(body.profileId, 'profileId'), text(body.needId, 'needId'));
  }
  if (method === 'POST' && path === '/api/day/reopen') {
    const body = await readJson(request);
    return service.reopenDay(text(body.profileId, 'profileId'), text(body.date, 'date'));
  }
  if (method === 'POST' && path === '/api/report') {
    const body = await readJson(request);
    return service.report(text(body.profileId, 'profileId'), {
      selectionId: text(body.selectionId, 'selectionId'), audience: text(body.audience, 'audience') as Audience,
      locale: (body.locale as Locale | undefined) ?? undefined, format: (body.format as OutputFormat | undefined) ?? undefined,
      excel: body.excel === true,
      clientId: optionalId(body.clientId), projectId: optionalId(body.projectId),
    });
  }
  if (method === 'POST' && path === '/api/finalize') {
    const body = await readJson(request);
    return { profile: service.finalize(text(body.profileId, 'profileId'), text(body.selectionId, 'selectionId')) };
  }
  if (method === 'POST' && path === '/api/undo') {
    const body = await readJson(request);
    return service.repo.undo(text(body.profileId, 'profileId'));
  }
  if (method === 'GET' && path === '/api/allocations') {
    const profileId = text(query.get('profileId'), 'profileId');
    return { allocations: service.allocationsDetailed(profileId, { clientId: queryId(query.get('clientId')), projectId: queryId(query.get('projectId')) }) };
  }
  const allocationMatch = /^\/api\/allocation\/([^/]+)\/split$/.exec(path);
  if (method === 'POST' && allocationMatch) {
    const body = await readJson(request);
    const lines = Array.isArray(body.lines) ? body.lines.map((line) => {
      const value = line as Record<string, unknown>;
      return { seconds: Number(value.seconds), phase: typeof value.phase === 'string' ? value.phase : null, workType: typeof value.workType === 'string' ? value.workType : null };
    }) : [];
    return { allocations: service.splitAllocation(text(body.profileId, 'profileId'), decodeURIComponent(allocationMatch[1] ?? ''), lines) };
  }
  const profileMatch = /^\/api\/profile\/([^/]+)$/.exec(path);
  if (profileMatch && method === 'PATCH') {
    const body = await readJson(request);
    const profileId = decodeURIComponent(profileMatch[1] ?? '');
    service.repo.requireProfile(profileId);
    return service.repo.updateProfile(profileId, {
      locale: body.locale as Locale | undefined, noDiacritics: typeof body.noDiacritics === 'boolean' ? body.noDiacritics : undefined,
      timezone: typeof body.timezone === 'string' ? body.timezone : undefined,
      checkpoint: body.checkpoint === null ? null : typeof body.checkpoint === 'string' ? body.checkpoint : undefined,
      exclusions: Array.isArray(body.exclusions) ? stringArray(body.exclusions) : undefined,
      name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : undefined,
      workMode: typeof body.workMode === 'string' ? body.workMode as WorkMode : undefined,
      activeClientId: optionalId(body.activeClientId !== undefined ? body.activeClientId : body.clientId),
      activeProjectId: optionalId(body.activeProjectId !== undefined ? body.activeProjectId : body.projectId),
      clientBoundary: body.clientBoundary === undefined ? undefined : typeof body.clientBoundary === 'string' ? body.clientBoundary : null,
    });
  }
  if (method === 'POST' && path === '/api/profile/rebuild') {
    const body = await readJson(request);
    return service.rebuildIndex(text(body.profileId, 'profileId'));
  }
  if (method === 'POST' && path === '/api/profile/purge') {
    const body = await readJson(request);
    const profileId = text(body.profileId, 'profileId');
    if (body.confirm !== true) throw new HttpError(400, 'Purge requires explicit confirm=true');
    service.purge(profileId);
    return { purged: profileId };
  }
  if (method === 'POST' && path === '/api/retention/delete-before') {
    const body = await readJson(request);
    return { deleted: service.deleteBefore(text(body.profileId, 'profileId'), text(body.before, 'before')) };
  }
  if (path.startsWith('/api/jira/')) {
    const jira = new JiraService({ repo: service.repo });
    const profileIdFrom = (body?: Record<string, unknown>): string => text(body?.profileId ?? query.get('profileId'), 'profileId');
    if (method === 'GET' && path === '/api/jira/deliveries') return { schemaVersion: '1.0.0', deliveries: jira.listDeliveries(text(query.get('profileId'), 'profileId'), (query.get('state') as never) ?? undefined) };
    if (method === 'GET' && path === '/api/jira/ready') return jira.readyWorklogs(text(query.get('profileId'), 'profileId'));
    if (method === 'GET' && path === '/api/jira/events') {
      return { events: jira.listEvents(text(query.get('profileId'), 'profileId'), text(query.get('deliveryId'), 'deliveryId')) };
    }
    if (method === 'POST' && path === '/api/jira/proposals') {
      const body = await readJson(request);
      return { schemaVersion: '1.0.0', ...jira.createProposals(profileIdFrom(body), text(body.selectionId, 'selectionId'), (body.locale as Locale | undefined) ?? undefined) };
    }
    if (method === 'POST' && path === '/api/jira/day') {
      const body = await readJson(request);
      return { schemaVersion: '1.0.0', ...jira.dayWorklogs(profileIdFrom(body), text(body.selectionId, 'selectionId'), (body.locale as Locale | undefined) ?? undefined) };
    }
    if (method === 'POST' && path === '/api/jira/approve') {
      const body = await readJson(request);
      return { schemaVersion: '1.0.0', delivery: jira.approveDelivery(profileIdFrom(body), text(body.deliveryId, 'deliveryId'), 'local-ui-user') };
    }
    if (method === 'POST' && path === '/api/jira/mark-logged') {
      const body = await readJson(request);
      const jiraWorklogId = typeof body.jiraWorklogId === 'string' ? body.jiraWorklogId : null;
      return { schemaVersion: '1.0.0', ...jira.markLogged(profileIdFrom(body), text(body.deliveryId, 'deliveryId'), { jiraWorklogId, reportedBy: 'local-ui-user' }) };
    }
    if (method === 'POST' && path === '/api/jira/discard') {
      const body = await readJson(request);
      return { schemaVersion: '1.0.0', delivery: jira.discardDelivery(profileIdFrom(body), text(body.deliveryId, 'deliveryId')) };
    }
    throw new HttpError(404, 'Jira API route not found');
  }
  if (method === 'GET' && path === '/api/storage') {
    const profileId = query.get('profileId');
    if (profileId) service.repo.requireProfile(profileId);
    return service.storageStats();
  }
  if (method === 'POST' && path === '/api/storage/compact') {
    const body = await readJson(request);
    const profileId = text(body.profileId, 'profileId');
    service.repo.requireProfile(profileId);
    return { schemaVersion: '1.0.0', ...service.compactStorage(body.vacuum === true) };
  }
  if (method === 'POST' && path === '/api/demo/seed') {
    const { seedDemo, demoFixturesRoot } = await import('../demo/seed.js');
    const result = seedDemo(service, options.fixturesRoot ?? demoFixturesRoot(), { dbPath: 'local' });
    return result;
  }
  if (method === 'GET' && path === '/api/meta') {
    return { demo: Boolean(options.demo), defaultProfileId: options.profileId ?? null, profileIds: service.repo.listProfiles().map((profile) => profile.id) };
  }
  throw new HttpError(404, 'API route not found');
}
