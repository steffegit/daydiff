#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DaydiffService } from '../app/service.js';
import { DEMO_NOW, demoFixturesRoot, seedDemo } from '../demo/seed.js';
import type { Audience, JiraDeliveryState, Locale, OutputFormat, ProfileKind, SourceType } from '../contracts.js';
import { startServer } from '../web/server.js';
import { JiraApiError } from '../integrations/jira-client.js';
import { JiraService, JiraWorkflowError } from '../integrations/jira-service.js';
import { createDaydiffMcpServer } from '../mcp/server.js';
import { startMcpHttpServer } from '../mcp/http.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

const BOOLEAN_FLAGS = new Set(['json', 'no-serve', 'open', 'consent', 'no-consent', 'hidden', 'draft', 'excel', 'yesterday', 'help', 'unattended', 'no-diacritics', 'confirm', 'vacuum']);

interface Parsed { command: string; flags: Record<string, string | boolean | string[]>; positionals: string[] }

function parseArgs(argv: string[]): Parsed {
  const command = argv[0] && !argv[0].startsWith('-') ? argv[0] : '';
  const start = command ? 1 : 0;
  const flags: Record<string, string | boolean | string[]> = {};
  const positionals: string[] = [];
  const add = (key: string, value: string | boolean): void => {
    const existing = flags[key];
    if (existing === undefined) flags[key] = value;
    else if (Array.isArray(existing)) existing.push(String(value));
    else flags[key] = [String(existing), String(value)];
  };
  for (let index = start; index < argv.length; index += 1) {
    const argument = argv[index] ?? '';
    if (argument.startsWith('--')) {
      const body = argument.slice(2);
      const equals = body.indexOf('=');
      if (equals >= 0) { add(body.slice(0, equals), body.slice(equals + 1)); continue; }
      if (BOOLEAN_FLAGS.has(body)) { add(body, true); continue; }
      const next = argv[index + 1];
      if (next !== undefined && !next.startsWith('--')) { add(body, next); index += 1; }
      else add(body, true);
    } else positionals.push(argument);
  }
  return { command, flags, positionals };
}

function flag(parsed: Parsed, name: string): string | undefined {
  const value = parsed.flags[name];
  return typeof value === 'string' ? value : Array.isArray(value) ? value.at(-1) : undefined;
}
function bool(parsed: Parsed, name: string): boolean { return parsed.flags[name] === true || parsed.flags[name] === 'true'; }
function strings(parsed: Parsed, name: string): string[] {
  const value = parsed.flags[name];
  if (value === undefined || typeof value === 'boolean') return [];
  return Array.isArray(value) ? value : [value];
}
function required(parsed: Parsed, name: string): string {
  const value = flag(parsed, name);
  if (!value) throw new CliError('E_USAGE', `Missing required option --${name}`);
  return value;
}

class CliError extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}

function mapError(error: unknown): CliError {
  if (error instanceof CliError) return error;
  if (error instanceof JiraWorkflowError || error instanceof JiraApiError) return new CliError(error.code, error.message);
  const message = error instanceof Error ? error.message : 'Unknown failure';
  if (/consent/i.test(message)) return new CliError('E_CONSENT', message);
  if (/outside the approved|canonical roots|symlink/i.test(message)) return new CliError('E_PATH', message);
  if (/expired|stale/i.test(message)) return new CliError('E_SELECTION_STALE', message);
  if (/cross-profile/i.test(message)) return new CliError('E_CROSS_PROFILE', message);
  if (/Profile not found/i.test(message)) return new CliError('E_PROFILE_NOT_FOUND', message);
  if (/Selection not found/i.test(message)) return new CliError('E_SELECTION_NOT_FOUND', message);
  if (/not found|missing|unavailable/i.test(message)) return new CliError('E_NOT_FOUND', message);
  if (/Policy|schemaVersion|hourlyCostRate|effectiveTo|projects\[|rules\[/i.test(message)) return new CliError('E_POLICY', message);
  if (/header must|Invalid work date|Invalid timestamp|must be|required/i.test(message)) return new CliError('E_VALIDATION', message);
  return new CliError('E_INTERNAL', message);
}

const HELP = `Daydiff Release A — local, reviewable daily updates, timesheets and cost allocation

Usage: daydiff <command> [options]

Commands:
  demo [--no-serve] [--port N] [--open]     Seed and open the isolated synthetic demo (frozen clock)
  init --profile ID --timezone IANA         Create a local profile (--locale en|ro, --kind work|client|personal,
                                            --root PATH, --client-boundary NAME, --holiday YYYY-MM-DD)
  sources --profile ID [--json]             Show enabled sources, coverage, errors and discovery candidates
  import --profile ID --type TYPE LOCATOR   Import a source (explicit invocation is consent; add --consent
                                            for unattended runs, --hidden for pinned personal sources)
  list --profile ID [--yesterday|--start ISO --end ISO] [--json]
                                            List reviewed activities with a revision-bound selection ID
  review --profile ID [--port N] [--open]   Start the loopback review UI
  daily|weekly|handover|client              Generate an offline report: --profile --selection
        --lang en|ro [--format markdown|json|csv] [--no-diacritics] [--json] [--out FILE]
  worklog --profile ID --selection ID [--draft] [--json] [--lang en|ro]
                                            Create local Jira worklog drafts; no network request is made
  export --profile ID --selection ID --format allocation-csv|allocation-json|allocation-md
         [--excel] [--json] [--out FILE]   Export allocation review; CSV header is documented in README
  finalize --profile ID --selection ID      Explicitly advance the daily checkpoint
  add --profile ID --title TEXT [--minutes N --date YYYY-MM-DD --project P --issue K --status S]
  undo --profile ID                         Undo the latest activity or time edit
  allocations --profile ID [--json]         Show current allocation review rows
  delete-evidence --profile ID --id EV_ID   Delete evidence and mark dependent outputs stale
  delete-before --profile ID --before ISO   Apply retention cutoff to indexed evidence
  rebuild --profile ID                      Rebuild the local index from enabled consented sources
  purge --profile ID --confirm              Delete the profile and its local indexed data (never source files)
  storage [--profile ID] [--json]           Show SQLite/WAL file sizes, table rows/bytes and per-profile counts
  compact [--vacuum]                        Optimize planner stats, checkpoint/truncate WAL; --vacuum reclaims free pages

MCP (agents):
  mcp [--profile ID] [--db PATH]            Start the Daydiff MCP server over stdio (local agent host)
  mcp-http [--profile ID] [--port 3333] [--token TOKEN] [--allowed-host HOST] [--allow-non-loopback]
                                            Start token-protected Streamable HTTP MCP on loopback
                                            (use an HTTPS tunnel/reverse proxy for remote agents)

Jira Cloud REST v3 (credentials come from JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN; never stored):
  jira verify --profile ID                  Verify site, identity, time tracking, permissions, timezone
  jira lookup --profile ID --issue KEY      Read-only issue lookup
  jira worklogs --profile ID --issue KEY    Read-only remote worklog lookup
  jira drafts --profile ID --selection ID   Prepare local DRAFT worklog deliveries (no send)
  jira deliveries --profile ID [--state S]  List local delivery journal
  jira preflight --profile ID --id ID       Check eligibility, issue, permissions and remote matches
  jira approve --profile ID --id ID         Human approval of one DRAFT (never exposed through MCP)
  jira submit --profile ID --id ID | --all-approved
                                            Send only APPROVED entries; timeout -> UNKNOWN, no blind retry
  jira reconcile --profile ID --id ID [--link-existing]
                                            Compare remote worklogs; reconcile UNKNOWN without re-posting
  jira reopen --profile ID --id ID          Reopen a FAILED delivery as DRAFT (fresh approval required)
  jira discard --profile ID --id ID         Discard a DRAFT/APPROVED/FAILED delivery
  jira correction --profile ID --id ID      Prepare a DRAFT update for a SUBMITTED delivery

Source types: text, activity-csv, calendar-csv, claude-code, codex, git, issue-catalog, policy
Global: --db PATH (default .daydiff/daydiff.sqlite; demo uses .daydiff/demo.sqlite), --help

Error codes (stderr): E_USAGE, E_CONSENT, E_PATH, E_PROFILE_NOT_FOUND, E_SELECTION_NOT_FOUND,
E_SELECTION_STALE, E_CROSS_PROFILE, E_POLICY, E_VALIDATION, E_NOT_FOUND, E_INTERNAL, and Jira codes
JIRA_NOT_CONFIGURED, JIRA_NOT_VERIFIED, PREFLIGHT_FAILED, APPROVAL_REQUIRED, RECONCILE_REQUIRED,
INVALID_STATE, AUTH_EXPIRED, PERMISSION_DENIED, RATE_LIMITED, TIMEOUT, NETWORK.
Data is written to stdout as JSON (or the requested report/CSV); diagnostics go to stderr.
`;

function databasePath(parsed: Parsed, demo = false): string {
  const explicit = flag(parsed, 'db');
  if (explicit) return resolve(explicit);
  if (demo) return resolve(process.env.DAYDIFF_DEMO_DB ?? resolve(process.cwd(), '.daydiff', 'demo.sqlite'));
  return resolve(process.env.DAYDIFF_DB ?? resolve(process.cwd(), '.daydiff', 'daydiff.sqlite'));
}

function print(value: unknown): void { process.stdout.write(`${typeof value === 'string' ? value : JSON.stringify(value, null, 2)}\n`); }

async function serve(service: DaydiffService, profileId: string, parsed: Parsed, demo: boolean): Promise<void> {
  const port = flag(parsed, 'port') ? Number(flag(parsed, 'port')) : 0;
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new CliError('E_USAGE', 'Invalid --port');
  const running = await startServer({ service, profileId, port, demo, token: flag(parsed, 'token') });
  process.stderr.write(`Daydiff review UI: ${running.url}\nBound to 127.0.0.1 only. Press Ctrl+C to stop.\n`);
  if (bool(parsed, 'open')) {
    const { spawn } = await import('node:child_process');
    const opener = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
    const args = process.platform === 'win32' ? ['/c', 'start', '', running.url] : [running.url];
    const child = spawn(opener, args, { stdio: 'ignore', detached: true });
    child.unref();
  }
  await new Promise<void>((resolvePromise) => {
    const shutdown = (): void => { void running.close().finally(resolvePromise); };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  });
}

function formatFrom(parsed: Parsed, fallback: OutputFormat): OutputFormat {
  const format = flag(parsed, 'format');
  if (!format) return fallback;
  const normalized = format === 'md' ? 'markdown' : format;
  if (!['markdown', 'json', 'csv'].includes(normalized)) throw new CliError('E_USAGE', `Unsupported format: ${format}`);
  return normalized as OutputFormat;
}

async function run(argv: string[]): Promise<void> {
  const parsed = parseArgs(argv);
  if (bool(parsed, 'help') || !parsed.command || parsed.command === 'help') { process.stdout.write(HELP); return; }
  const command = parsed.command;

  if (command === 'demo') {
    const dbPath = databasePath(parsed, true);
    const service = new DaydiffService({ dbPath, clock: () => DEMO_NOW });
    try {
      const fixtures = flag(parsed, 'fixtures') ? resolve(flag(parsed, 'fixtures') ?? '') : demoFixturesRoot();
      const result = seedDemo(service, fixtures, { dbPath });
      if (bool(parsed, 'no-serve')) { print({ schemaVersion: '1.0.0', ...result }); return; }
      process.stderr.write(`Daydiff demo ready (${result.created ? 'seeded' : 'existing profile preserved'}): ${result.confirmedMinutes} min, ${result.estimatedCost} ${result.currency}, ${result.jiraDrafts} Jira drafts.\n`);
      await serve(service, result.profileId, parsed, true);
    } finally { service.close(); }
    return;
  }

  const dbPath = databasePath(parsed);
  const nowOverride = flag(parsed, 'now');
  const service = new DaydiffService({ dbPath, clock: nowOverride ? () => new Date(nowOverride).toISOString() : undefined });
  try {
    if (command === 'init') {
      const id = required(parsed, 'profile');
      const timezone = required(parsed, 'timezone');
      try { new Intl.DateTimeFormat('en', { timeZone: timezone }); }
      catch { throw new CliError('E_VALIDATION', `Invalid IANA timezone: ${timezone}`); }
      const profile = service.initProfile({
        id, timezone, name: flag(parsed, 'name') ?? id, kind: (flag(parsed, 'kind') as ProfileKind | undefined) ?? 'work',
        locale: (flag(parsed, 'lang') as Locale | undefined) ?? 'en',
        authorizedRoots: strings(parsed, 'root').length ? strings(parsed, 'root').map((root) => resolve(root)) : [process.cwd()],
        holidays: strings(parsed, 'holiday'), exclusions: strings(parsed, 'exclude'),
        clientBoundary: flag(parsed, 'client-boundary') ?? null, noDiacritics: bool(parsed, 'no-diacritics'),
      });
      print({ schemaVersion: '1.0.0', profile });
      return;
    }
    if (command === 'sources') {
      const profileId = required(parsed, 'profile');
      const profile = service.repo.requireProfile(profileId);
      print({
        schemaVersion: '1.0.0', profileId, sources: service.repo.listSources(profileId),
        discovery: service.discoverSources(profileId),
        note: 'Discovery checks availability only. Nothing is read until an import is explicitly enabled.',
        timezone: profile.timezone,
      });
      return;
    }
    if (command === 'import') {
      const profileId = required(parsed, 'profile');
      const type = required(parsed, 'type') as SourceType | 'issue-catalog' | 'policy';
      const locator = resolve(parsed.positionals[0] ?? flag(parsed, 'path') ?? '');
      if (!parsed.positionals[0] && !flag(parsed, 'path')) throw new CliError('E_USAGE', 'Missing import file path');
      if (bool(parsed, 'unattended') && !bool(parsed, 'consent')) throw new CliError('E_CONSENT', 'Unattended import requires explicit --consent');
      if (bool(parsed, 'no-consent')) throw new CliError('E_CONSENT', 'Consent is required to read a source');
      if (type === 'issue-catalog') { print({ schemaVersion: '1.0.0', ...service.importIssues(profileId, locator) }); return; }
      if (type === 'policy') {
        const document = JSON.parse(readFileSync(locator, 'utf8')) as unknown;
        const result = service.importPolicy(profileId, document);
        print({ schemaVersion: '1.0.0', policyVersion: result.policyVersion, allocations: result.allocations.length });
        return;
      }
      const result = service.import(profileId, type, locator, { consent: true, hidden: bool(parsed, 'hidden') });
      print(result);
      return;
    }
    if (command === 'list') {
      const profileId = required(parsed, 'profile');
      const result = service.list(profileId, {
        yesterday: bool(parsed, 'yesterday'), selectionId: flag(parsed, 'selection'),
        start: flag(parsed, 'start'), end: flag(parsed, 'end'), now: flag(parsed, 'now'),
      });
      if (bool(parsed, 'json') || true) print(result);
      return;
    }
    if (command === 'review') {
      const profileId = required(parsed, 'profile');
      service.repo.requireProfile(profileId);
      await serve(service, profileId, parsed, false);
      return;
    }
    if (command === 'mcp') {
      const profileId = flag(parsed, 'profile');
      if (profileId) service.repo.requireProfile(profileId);
      const server = createDaydiffMcpServer({ service, ...(profileId ? { profileId } : {}) });
      const transport = new StdioServerTransport();
      await server.connect(transport);
      await new Promise<void>((resolvePromise) => {
        const shutdown = (): void => { void server.close().finally(resolvePromise); };
        process.stdin.once('end', shutdown);
        process.stdin.once('close', shutdown);
        process.once('SIGINT', shutdown);
        process.once('SIGTERM', shutdown);
      });
      return;
    }
    if (command === 'mcp-http') {
      const profileId = flag(parsed, 'profile');
      if (profileId) service.repo.requireProfile(profileId);
      const port = flag(parsed, 'port') ? Number(flag(parsed, 'port')) : 3333;
      if (!Number.isInteger(port) || port < 0 || port > 65535) throw new CliError('E_USAGE', 'Invalid --port');
      const running = await startMcpHttpServer({
        service, port, ...(profileId ? { profileId } : {}),
        token: flag(parsed, 'token') ?? process.env.DAYDIFF_MCP_TOKEN,
        allowedHosts: strings(parsed, 'allowed-host'),
        allowNonLoopback: bool(parsed, 'allow-non-loopback'),
      });
      process.stderr.write(`Daydiff MCP Streamable HTTP endpoint: ${running.url}\n`);
      process.stderr.write(`Authorization: Bearer ${running.token}\n`);
      process.stderr.write('Use HTTPS (tunnel/reverse proxy) and restrict allowed hosts before exposing to a cloud agent. Press Ctrl+C to stop.\n');
      await new Promise<void>((resolvePromise) => {
        const shutdown = (): void => { void running.close().finally(resolvePromise); };
        process.once('SIGINT', shutdown);
        process.once('SIGTERM', shutdown);
      });
      return;
    }
    if (command === 'jira') {
      const action = parsed.positionals[0] ?? '';
      const profileId = required(parsed, 'profile');
      service.repo.requireProfile(profileId);
      const jira = new JiraService({ repo: service.repo });
      if (action === 'verify') { print(await jira.verifyConnection(profileId)); return; }
      if (action === 'lookup') { print({ schemaVersion: '1.0.0', issue: await jira.lookupIssue(profileId, required(parsed, 'issue')) }); return; }
      if (action === 'worklogs') {
        const worklogs = await jira.listRemoteWorklogs(profileId, required(parsed, 'issue'));
        print({ schemaVersion: '1.0.0', issueKey: required(parsed, 'issue'), worklogs });
        return;
      }
      if (action === 'drafts') {
        const result = jira.createProposals(profileId, required(parsed, 'selection'), (flag(parsed, 'lang') as Locale | undefined));
        print({ schemaVersion: '1.0.0', ...result, approvalRequired: true, sent: false });
        return;
      }
      if (action === 'deliveries') {
        const state = flag(parsed, 'state') as JiraDeliveryState | undefined;
        const allowedStates = ['DRAFT', 'APPROVED', 'SENDING', 'SENDING', 'SUBMITTED', 'UNKNOWN', 'FAILED', 'REJECTED', 'SUPERSEDED'];
        if (state && !allowedStates.includes(state)) throw new CliError('E_USAGE', `Invalid delivery state: ${state}`);
        print({ schemaVersion: '1.0.0', profileId, deliveries: jira.listDeliveries(profileId, state) });
        return;
      }
      if (action === 'preflight') { print({ schemaVersion: '1.0.0', preflight: await jira.preflightDelivery(profileId, required(parsed, 'id')) }); return; }
      if (action === 'approve') {
        const delivery = await jira.approveDelivery(profileId, required(parsed, 'id'), 'local-cli-user');
        print({ schemaVersion: '1.0.0', delivery });
        return;
      }
      if (action === 'submit') {
        if (bool(parsed, 'all-approved')) {
          const approved = jira.listDeliveries(profileId, 'APPROVED');
          const results: Array<Record<string, unknown>> = [];
          for (const item of approved) {
            try { results.push({ deliveryId: item.id, ...(await jira.submitDelivery(profileId, item.id)) }); }
            catch (error) {
              if (error instanceof JiraWorkflowError || error instanceof JiraApiError) results.push({ deliveryId: item.id, outcome: 'BLOCKED', error: { code: error.code, message: error.message } });
              else throw error;
            }
          }
          print({ schemaVersion: '1.0.0', partialBatch: true, results });
          return;
        }
        const id = required(parsed, 'id');
        print({ schemaVersion: '1.0.0', ...(await jira.submitDelivery(profileId, id)) });
        return;
      }
      if (action === 'reconcile') {
        const result = await jira.reconcileDelivery(profileId, required(parsed, 'id'), { linkExisting: bool(parsed, 'link-existing') });
        print({ schemaVersion: '1.0.0', ...result, posted: false });
        return;
      }
      if (action === 'reopen') { print({ schemaVersion: '1.0.0', delivery: jira.reopenDelivery(profileId, required(parsed, 'id')) }); return; }
      if (action === 'discard') { print({ schemaVersion: '1.0.0', delivery: jira.discardDelivery(profileId, required(parsed, 'id')) }); return; }
      if (action === 'correction') {
        print({ schemaVersion: '1.0.0', delivery: jira.createCorrection(profileId, required(parsed, 'id'), (flag(parsed, 'lang') as Locale | undefined)), approvalRequired: true, sent: false });
        return;
      }
      throw new CliError('E_USAGE', `Unknown jira action: ${action || '(missing)'}`);
    }
    if (['daily', 'weekly', 'handover', 'client'].includes(command)) {
      const profileId = required(parsed, 'profile');
      const selectionId = required(parsed, 'selection');
      const lang = (flag(parsed, 'lang') as Locale | undefined) ?? service.repo.requireProfile(profileId).locale;
      if (!['en', 'ro'].includes(lang)) throw new CliError('E_USAGE', '--lang must be en or ro');
      if (bool(parsed, 'no-diacritics')) service.repo.updateProfile(profileId, { noDiacritics: true });
      const report = service.report(profileId, {
        selectionId, audience: command as Audience, locale: lang,
        format: formatFrom(parsed, 'markdown'), excel: bool(parsed, 'excel'),
      });
      const out = flag(parsed, 'out');
      if (out) {
        writeFileSync(resolve(out), report.content, 'utf8');
        print({ schemaVersion: '1.0.0', reportId: report.id, written: resolve(out), stale: report.stale, warnings: report.warnings });
      } else if (bool(parsed, 'json')) print(report);
      else process.stdout.write(report.content);
      return;
    }
    if (command === 'worklog') {
      const profileId = required(parsed, 'profile');
      const selectionId = required(parsed, 'selection');
      const lang = (flag(parsed, 'lang') as Locale | undefined) ?? service.repo.requireProfile(profileId).locale;
      if (bool(parsed, 'json') || formatFrom(parsed, 'json') === 'json') {
        const result = service.worklogDrafts(profileId, selectionId, lang);
        const out = flag(parsed, 'out');
        const payload = { schemaVersion: '1.0.0', sent: false, drafts: result.drafts, warnings: result.warnings };
        if (out) { writeFileSync(resolve(out), JSON.stringify(payload, null, 2), 'utf8'); print({ written: resolve(out), drafts: result.drafts.length }); }
        else print(payload);
      } else {
        const report = service.report(profileId, { selectionId, audience: 'worklog', locale: lang, format: formatFrom(parsed, 'markdown') });
        const out = flag(parsed, 'out');
        if (out) { writeFileSync(resolve(out), report.content, 'utf8'); print({ reportId: report.id, written: resolve(out) }); }
        else process.stdout.write(report.content);
      }
      return;
    }
    if (command === 'export') {
      const profileId = required(parsed, 'profile');
      const selectionId = required(parsed, 'selection');
      const formatName = flag(parsed, 'format') ?? 'allocation-csv';
      const mapping: Record<string, { audience: Audience; format: OutputFormat }> = {
        'allocation-csv': { audience: 'allocation', format: 'csv' },
        'allocation-json': { audience: 'allocation', format: 'json' },
        'allocation-md': { audience: 'allocation', format: 'markdown' },
        'worklog-csv': { audience: 'worklog', format: 'csv' },
        'worklog-json': { audience: 'worklog', format: 'json' },
      };
      const selected = mapping[formatName];
      if (!selected) throw new CliError('E_USAGE', `Unsupported export format: ${formatName}`);
      const report = service.report(profileId, { selectionId, ...selected, locale: (flag(parsed, 'lang') as Locale | undefined) ?? 'en', excel: bool(parsed, 'excel') });
      const out = flag(parsed, 'out');
      if (out) {
        writeFileSync(resolve(out), report.content, 'utf8');
        print({ schemaVersion: '1.0.0', reportId: report.id, written: resolve(out), warnings: report.warnings });
      } else if (bool(parsed, 'json')) print(report);
      else process.stdout.write(report.content);
      return;
    }
    if (command === 'finalize') {
      print({ schemaVersion: '1.0.0', profile: service.finalize(required(parsed, 'profile'), required(parsed, 'selection')) });
      return;
    }
    if (command === 'add') {
      const profileId = required(parsed, 'profile');
      const minutes = flag(parsed, 'minutes');
      const activity = service.addManualActivity(profileId, {
        title: required(parsed, 'title'), project: flag(parsed, 'project') ?? null, issue: flag(parsed, 'issue') ?? null,
        status: (flag(parsed, 'status') as never) ?? 'unknown', workDate: flag(parsed, 'date'),
        confirmedSeconds: minutes === undefined ? null : Math.round(Number(minutes) * 60),
      });
      print({ schemaVersion: '1.0.0', activity });
      return;
    }
    if (command === 'undo') { print({ schemaVersion: '1.0.0', ...service.repo.undo(required(parsed, 'profile')) }); return; }
    if (command === 'allocations') {
      const profileId = required(parsed, 'profile');
      service.repo.requireProfile(profileId);
      print({ schemaVersion: '1.0.0', allocations: service.repo.listAllocations(profileId) });
      return;
    }
    if (command === 'delete-evidence') {
      service.deleteEvidence(required(parsed, 'profile'), required(parsed, 'id'));
      print({ schemaVersion: '1.0.0', deleted: true });
      return;
    }
    if (command === 'delete-before') {
      const deleted = service.deleteBefore(required(parsed, 'profile'), required(parsed, 'before'));
      print({ schemaVersion: '1.0.0', deleted });
      return;
    }
    if (command === 'storage') {
      if (flag(parsed, 'profile')) service.repo.requireProfile(required(parsed, 'profile'));
      print(service.storageStats());
      return;
    }
    if (command === 'compact') {
      print({ schemaVersion: '1.0.0', ...service.compactStorage(bool(parsed, 'vacuum')) });
      return;
    }
    if (command === 'rebuild') { print({ schemaVersion: '1.0.0', ...service.rebuildIndex(required(parsed, 'profile')) }); return; }
    if (command === 'purge') {
      const profileId = required(parsed, 'profile');
      if (!bool(parsed, 'confirm')) throw new CliError('E_USAGE', 'purge requires explicit --confirm');
      service.purge(profileId);
      print({ schemaVersion: '1.0.0', purged: profileId, note: 'Indexed local data was removed; original source files and previously exported files were not touched.' });
      return;
    }
    throw new CliError('E_USAGE', `Unknown command: ${command}`);
  } finally { service.close(); }
}

run(process.argv.slice(2)).catch((error: unknown) => {
  const mapped = mapError(error);
  process.stderr.write(`[${mapped.code}] ${mapped.message}\n`);
  if (mapped.code === 'E_USAGE') process.stderr.write('Run "daydiff --help" for usage.\n');
  process.exitCode = 1;
});
