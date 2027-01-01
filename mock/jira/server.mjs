#!/usr/bin/env node
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8' };

function send(res, status, body, extraHeaders = {}) {
  const payload = body === undefined ? '' : JSON.stringify(body);
  res.writeHead(status, { ...JSON_HEADERS, 'Content-Length': Buffer.byteLength(payload), ...extraHeaders });
  res.end(payload);
}

function sendError(res, status, message, extra = {}) {
  send(res, status, { errorMessages: [message], errors: {}, ...extra }, extra.headers ?? {});
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1024 * 1024) throw new Error('Request body too large');
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

function defaultIssues() {
  return [
    { id: '10042', key: 'APP-42', summary: 'Customer portal validation rules', projectKey: 'APP', projectName: 'Customer Portal', status: 'In Draft', remainingEstimateSeconds: 28800, timeSpentSeconds: 0 },
    { id: '10017', key: 'OPS-17', summary: 'Invoice export failure investigation', projectKey: 'OPS', projectName: 'Internal Operations', status: 'In Progress', remainingEstimateSeconds: 14400, timeSpentSeconds: 0 },
  ];
}

function formatTimeSpent(seconds) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return [hours ? `${hours}h` : '', minutes ? `${minutes}m` : ''].filter(Boolean).join(' ') || `${seconds}s`;
}

function parseEstimate(value) {
  if (typeof value === 'number') return value;
  if (typeof value !== 'string') return 0;
  if (/^\d+$/.test(value.trim())) return Number(value);
  let total = 0;
  for (const match of value.matchAll(/(\d+)\s*([wdhm])/gi)) {
    const amount = Number(match[1]);
    const unit = match[2].toLowerCase();
    total += amount * ({ w: 5 * 8 * 3600, d: 8 * 3600, h: 3600, m: 60 }[unit] ?? 0);
  }
  return total;
}

function validAdf(comment) {
  return Boolean(comment && typeof comment === 'object' && comment.type === 'doc' && Array.isArray(comment.content));
}

export async function startMockJira(options = {}) {
  const state = {
    options: {
      email: options.email ?? process.env.MOCK_JIRA_EMAIL ?? 'demo@example.invalid',
      token: options.token ?? process.env.MOCK_JIRA_API_TOKEN ?? 'local-demo-token',
      displayName: options.displayName ?? 'Demo Jira User',
      accountId: options.accountId ?? 'mock-account-1',
      timeZone: options.timeZone ?? 'Europe/Bucharest',
      timeTrackingEnabled: options.timeTrackingEnabled ?? true,
      denyWork: options.denyWork ?? false,
      denyBrowse: options.denyBrowse ?? false,
      delayPostMs: options.delayPostMs ?? 0,
      delayPutMs: options.delayPutMs ?? 0,
      rateLimitNextPost: options.rateLimitNextPost ?? false,
      serverErrorNextPost: options.serverErrorNextPost ?? false,
      baseUrl: options.baseUrl ?? null,
      title: options.title ?? 'Daydiff Local Jira Mock',
    },
    issues: new Map((options.issues ?? defaultIssues()).map((issue) => [issue.key, { ...issue }])),
    worklogs: new Map(),
    nextWorklogId: 20001,
    requests: [],
  };
  let boundPort = 0;
  const baseUrl = () => state.options.baseUrl ?? `http://127.0.0.1:${boundPort}`;
  const account = () => ({
    accountId: state.options.accountId, displayName: state.options.displayName,
    emailAddress: state.options.email, timeZone: state.options.timeZone, active: true,
  });
  const issueJson = (issue) => ({
    id: issue.id, key: issue.key, self: `${baseUrl()}/rest/api/3/issue/${issue.id}`,
    fields: {
      summary: issue.summary,
      project: { id: `P-${issue.projectKey}`, key: issue.projectKey, name: issue.projectName },
      status: { name: issue.status },
      timetracking: {
        remainingEstimate: formatTimeSpent(issue.remainingEstimateSeconds),
        remainingEstimateSeconds: issue.remainingEstimateSeconds,
        timeSpent: formatTimeSpent(issue.timeSpentSeconds),
        timeSpentSeconds: issue.timeSpentSeconds,
      },
    },
  });

  const handler = async (req, res) => {
    const url = new URL(req.url ?? '/', baseUrl());
    const method = req.method ?? 'GET';
    state.requests.push({ method, path: url.pathname });
    if (method === 'GET' && url.pathname === '/health') {
      send(res, 200, { ok: true, mock: true, service: 'daydiff-jira-mock' });
      return;
    }
    const auth = req.headers.authorization ?? '';
    const expected = `Basic ${Buffer.from(`${state.options.email}:${state.options.token}`).toString('base64')}`;
    if (auth !== expected) {
      sendError(res, 401, 'Client must be authenticated to access this resource.');
      return;
    }
    if (method === 'GET' && url.pathname === '/__mock/state') {
      send(res, 200, {
        issues: [...state.issues.values()], worklogs: [...state.worklogs.values()],
        postCount: state.requests.filter((item) => item.method === 'POST').length,
        putCount: state.requests.filter((item) => item.method === 'PUT').length,
      });
      return;
    }
    if (method === 'GET' && url.pathname === '/rest/api/3/myself') { send(res, 200, account()); return; }
    if (method === 'GET' && url.pathname === '/rest/api/3/serverInfo') {
      send(res, 200, {
        baseUrl: baseUrl(), version: '1001.0.0-mock', deploymentType: 'Cloud',
        serverTitle: state.options.title, buildNumber: 100001, serverTime: new Date().toISOString(),
      });
      return;
    }
    if (method === 'GET' && url.pathname === '/rest/api/3/configuration') {
      send(res, 200, {
        timeTrackingEnabled: state.options.timeTrackingEnabled,
        attachmentsEnabled: true, issueLinkingEnabled: true, subTasksEnabled: true,
        timeTrackingConfiguration: { defaultUnit: 'hour', timeFormat: 'pretty', workingDaysPerWeek: 5, workingHoursPerDay: 8 },
      });
      return;
    }
    if (method === 'GET' && url.pathname === '/rest/api/3/mypermissions') {
      const keys = (url.searchParams.get('permissions') ?? '').split(',').map((key) => key.trim()).filter(Boolean);
      const permissions = {};
      for (const key of keys) {
        let havePermission = false;
        if (key === 'BROWSE_PROJECTS') havePermission = !state.options.denyBrowse;
        else if (key === 'WORK_ON_ISSUES' || key === 'WORK_ISSUE') havePermission = !state.options.denyWork;
        permissions[key] = { id: String(keys.indexOf(key) + 1), key, name: key, description: key, havePermission, type: 'PROJECT' };
      }
      send(res, 200, { permissions });
      return;
    }
    const issueMatch = /^\/rest\/api\/3\/issue\/([^/]+)$/.exec(url.pathname);
    if (method === 'GET' && issueMatch) {
      const key = decodeURIComponent(issueMatch[1]);
      const issue = state.issues.get(key);
      if (!issue) { sendError(res, 404, `Issue does not exist or you do not have permission to see it: ${key}`); return; }
      send(res, 200, issueJson(issue));
      return;
    }
    const worklogMatch = /^\/rest\/api\/3\/issue\/([^/]+)\/worklog(?:\/([^/]+))?$/.exec(url.pathname);
    if (worklogMatch) {
      const key = decodeURIComponent(worklogMatch[1]);
      const worklogId = worklogMatch[2] ? decodeURIComponent(worklogMatch[2]) : null;
      const issue = state.issues.get(key);
      if (!issue) { sendError(res, 404, `Issue does not exist: ${key}`); return; }
      if (!state.options.timeTrackingEnabled) { sendError(res, 400, 'Time tracking is disabled.'); return; }
      const issueWorklogs = () => [...state.worklogs.values()].filter((item) => item.issueKey === key);
      if (method === 'GET' && !worklogId) {
        const startAt = Math.max(0, Number(url.searchParams.get('startAt') ?? 0));
        const maxResults = Math.max(1, Math.min(100, Number(url.searchParams.get('maxResults') ?? 100)));
        const all = issueWorklogs();
        send(res, 200, { startAt, maxResults, total: all.length, worklogs: all.slice(startAt, startAt + maxResults) });
        return;
      }
      if (method === 'POST' && !worklogId) {
        if (state.options.rateLimitNextPost) {
          state.options.rateLimitNextPost = false;
          sendError(res, 429, 'Rate limit exceeded.', { headers: { 'Retry-After': '30' } });
          return;
        }
        if (state.options.serverErrorNextPost) {
          state.options.serverErrorNextPost = false;
          sendError(res, 500, 'Simulated Jira server error.');
          return;
        }
        let body;
        try { body = await readJson(req); } catch { sendError(res, 400, 'Invalid JSON body.'); return; }
        if (!Number.isInteger(body.timeSpentSeconds) || body.timeSpentSeconds <= 0) { sendError(res, 400, 'timeSpentSeconds must be a positive integer.'); return; }
        if (typeof body.started !== 'string' || Number.isNaN(new Date(body.started).getTime())) { sendError(res, 400, 'started must be a valid date-time.'); return; }
        if (body.comment !== undefined && !validAdf(body.comment)) { sendError(res, 400, 'comment must be an Atlassian Document Format document.'); return; }
        const adjustEstimate = url.searchParams.get('adjustEstimate') ?? 'auto';
        if (adjustEstimate === 'leave') {
          // Preserve remaining estimate.
        } else if (adjustEstimate === 'new') {
          issue.remainingEstimateSeconds = parseEstimate(url.searchParams.get('newEstimate') ?? '0');
        } else if (adjustEstimate === 'manual') {
          issue.remainingEstimateSeconds = Math.max(0, issue.remainingEstimateSeconds - parseEstimate(url.searchParams.get('reduceBy') ?? '0'));
        } else {
          issue.remainingEstimateSeconds = Math.max(0, issue.remainingEstimateSeconds - body.timeSpentSeconds);
        }
        const now = new Date().toISOString();
        const id = String(state.nextWorklogId++);
        const worklog = {
          id, issueId: issue.id, issueKey: key, self: `${baseUrl()}/rest/api/3/issue/${issue.id}/worklog/${id}`,
          author: { accountId: state.options.accountId, displayName: state.options.displayName, active: true },
          updateAuthor: { accountId: state.options.accountId, displayName: state.options.displayName, active: true },
          started: body.started, timeSpentSeconds: body.timeSpentSeconds, timeSpent: formatTimeSpent(body.timeSpentSeconds),
          comment: body.comment, created: now, updated: now,
        };
        state.worklogs.set(id, worklog);
        issue.timeSpentSeconds += body.timeSpentSeconds;
        if (state.options.delayPostMs > 0) await sleep(state.options.delayPostMs);
        if (!res.destroyed) send(res, 201, worklog, { Location: worklog.self });
        return;
      }
      if (method === 'PUT' && worklogId) {
        const worklog = state.worklogs.get(worklogId);
        if (!worklog || worklog.issueKey !== key) { sendError(res, 404, `Worklog ${worklogId} was not found on ${key}.`); return; }
        let body;
        try { body = await readJson(req); } catch { sendError(res, 400, 'Invalid JSON body.'); return; }
        if (!Number.isInteger(body.timeSpentSeconds) || body.timeSpentSeconds <= 0) { sendError(res, 400, 'timeSpentSeconds must be a positive integer.'); return; }
        if (typeof body.started !== 'string' || Number.isNaN(new Date(body.started).getTime())) { sendError(res, 400, 'started must be a valid date-time.'); return; }
        if (body.comment !== undefined && !validAdf(body.comment)) { sendError(res, 400, 'comment must be an Atlassian Document Format document.'); return; }
        const adjustEstimate = url.searchParams.get('adjustEstimate') ?? 'auto';
        const delta = body.timeSpentSeconds - worklog.timeSpentSeconds;
        if (adjustEstimate === 'leave') {
          // Preserve remaining estimate.
        } else if (adjustEstimate === 'new') {
          issue.remainingEstimateSeconds = parseEstimate(url.searchParams.get('newEstimate') ?? '0');
        } else if (adjustEstimate === 'manual') {
          issue.remainingEstimateSeconds = Math.max(0, issue.remainingEstimateSeconds - parseEstimate(url.searchParams.get('reduceBy') ?? '0'));
        } else {
          issue.remainingEstimateSeconds = Math.max(0, issue.remainingEstimateSeconds - delta);
        }
        worklog.started = body.started;
        worklog.timeSpentSeconds = body.timeSpentSeconds;
        worklog.timeSpent = formatTimeSpent(body.timeSpentSeconds);
        worklog.comment = body.comment ?? worklog.comment;
        worklog.updated = new Date().toISOString();
        issue.timeSpentSeconds = Math.max(0, issue.timeSpentSeconds + delta);
        if (state.options.delayPutMs > 0) await sleep(state.options.delayPutMs);
        if (!res.destroyed) send(res, 200, worklog);
        return;
      }
      sendError(res, 405, `${method} is not supported on this mock worklog endpoint.`);
      return;
    }
    sendError(res, 404, `Mock Jira route not found: ${method} ${url.pathname}`);
  };

  const server = createServer((req, res) => {
    void handler(req, res).catch((error) => {
      if (!res.headersSent) sendError(res, 500, error instanceof Error ? error.message : 'Mock Jira failure');
      else res.end();
    });
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port ?? 0, options.host ?? '127.0.0.1', resolve);
  });
  boundPort = server.address().port;
  return {
    url: baseUrl(), port: boundPort, state,
    options: state.options,
    close: () => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())),
  };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  void (async () => {
    const port = Number(process.env.PORT ?? 8080);
    const host = process.env.HOST ?? '127.0.0.1';
    const mock = await startMockJira({
      port, host,
      email: process.env.MOCK_JIRA_EMAIL,
      token: process.env.MOCK_JIRA_API_TOKEN,
      baseUrl: process.env.MOCK_JIRA_BASE_URL,
      timeTrackingEnabled: process.env.MOCK_JIRA_TIME_TRACKING !== 'false',
      denyWork: process.env.MOCK_JIRA_DENY_WORK === 'true',
      delayPostMs: Number(process.env.MOCK_JIRA_DELAY_POST_MS ?? 0),
    });
    console.log(`Daydiff local Jira mock listening on ${mock.url}`);
    const shutdown = () => { void mock.close().finally(() => process.exit(0)); };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  })().catch((error) => { console.error(error); process.exit(1); });
}
