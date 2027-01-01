#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(process.cwd());
const cli = resolve(root, 'dist/node/cli/main.js');
const db = resolve(root, '.daydiff/docker-smoke.sqlite');
const baseUrl = process.env.JIRA_BASE_URL ?? 'http://127.0.0.1:8089';
const env = {
  ...process.env,
  JIRA_BASE_URL: baseUrl,
  JIRA_EMAIL: process.env.JIRA_EMAIL ?? 'demo@example.invalid',
  JIRA_API_TOKEN: process.env.JIRA_API_TOKEN ?? 'local-demo-token',
  JIRA_TIMEOUT_MS: process.env.JIRA_TIMEOUT_MS ?? '5000',
};

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd: root, encoding: 'utf8', env: options.env ?? process.env, timeout: options.timeout ?? 60_000 });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} failed (${result.status})\nstdout: ${result.stdout}\nstderr: ${result.stderr}`);
  }
  return result;
}

function cliJson(args, extraEnv = env) {
  const result = run(process.execPath, [cli, ...args], { env: extraEnv });
  try { return JSON.parse(result.stdout); }
  catch { throw new Error(`CLI did not return JSON for ${args.join(' ')}:\n${result.stdout}\n${result.stderr}`); }
}

function assert(condition, message) {
  if (!condition) throw new Error(`Docker Jira smoke assertion failed: ${message}`);
}

if (!existsSync(cli)) throw new Error('Built CLI is missing. Run npm run build first.');
if (existsSync(db)) rmSync(db, { force: true });

let started = false;
try {
  process.stderr.write('Starting Docker Jira mock (docker compose up --build --wait)...\n');
  run('docker', ['compose', 'up', '-d', '--build', '--wait', 'jira-mock'], { timeout: 180_000 });
  started = true;
  const health = await fetch(`${baseUrl}/health`);
  assert(health.ok, 'mock health endpoint is not ok');

  const demo = cliJson(['demo', '--no-serve', '--db', db]);
  assert(demo.confirmedMinutes === 165 && demo.jiraDrafts === 2, 'demo fixture did not seed expected totals');
  const listed = cliJson(['list', '--profile', 'work', '--db', db, '--start', '2027-01-07T22:00:00Z', '--end', '2027-01-08T22:00:00Z', '--json']);
  assert(listed.selectionId && listed.items.length === 3, 'selection was not created');

  const verified = cliJson(['jira', 'verify', '--profile', 'work', '--db', db]);
  assert(verified.verified === true, `connection not verified: ${JSON.stringify(verified.issues)}`);
  assert(verified.account.accountId === 'mock-account-1', 'unexpected mock account');
  assert(verified.account.timeTrackingEnabled === true, 'time tracking not detected');

  const drafts = cliJson(['jira', 'drafts', '--profile', 'work', '--selection', listed.selectionId, '--db', db]);
  assert(drafts.deliveries.length === 2, 'expected two Jira drafts');
  assert(drafts.deliveries.every((delivery) => delivery.state === 'DRAFT'), 'drafts must start DRAFT');
  const target = drafts.deliveries.find((delivery) => delivery.issueKey === 'APP-42');
  assert(target && target.durationSeconds === 5400, 'APP-42 draft duration mismatch');

  const preflight = cliJson(['jira', 'preflight', '--profile', 'work', '--id', target.id, '--db', db]);
  assert(preflight.preflight.eligible === true, `preflight blocked: ${JSON.stringify(preflight.preflight.issues)}`);
  assert(preflight.preflight.issue.remainingEstimateSeconds === 28800, 'unexpected remaining estimate before submit');

  const approved = cliJson(['jira', 'approve', '--profile', 'work', '--id', target.id, '--db', db]);
  assert(approved.delivery.state === 'APPROVED', 'human approval did not transition to APPROVED');

  const submitted = cliJson(['jira', 'submit', '--profile', 'work', '--id', target.id, '--db', db]);
  assert(submitted.outcome === 'SUBMITTED', `submit outcome ${submitted.outcome}: ${JSON.stringify(submitted.error)}`);
  assert(submitted.delivery.state === 'SUBMITTED' && submitted.delivery.remoteId, 'submitted delivery missing remote ID');

  const remote = cliJson(['jira', 'worklogs', '--profile', 'work', '--issue', 'APP-42', '--db', db]);
  assert(remote.worklogs.length === 1, 'expected exactly one remote worklog');
  assert(remote.worklogs[0].timeSpentSeconds === 5400, 'remote duration mismatch');
  assert(remote.worklogs[0].id === submitted.delivery.remoteId, 'remote ID mismatch');

  const lookup = cliJson(['jira', 'lookup', '--profile', 'work', '--issue', 'APP-42', '--db', db]);
  assert(lookup.issue.remainingEstimateSeconds === 28800, 'remaining estimate was not preserved');

  process.stdout.write(`${JSON.stringify({
    ok: true, mock: baseUrl, mockIsSynthetic: true, verifiedAccount: verified.account.accountId,
    drafts: drafts.deliveries.length, submittedRemoteId: submitted.delivery.remoteId,
    remoteSeconds: remote.worklogs[0].timeSpentSeconds, remainingEstimatePreserved: lookup.issue.remainingEstimateSeconds,
  }, null, 2)}\n`);
} finally {
  if (started && process.env.KEEP_JIRA_MOCK !== '1') {
    process.stderr.write('Stopping Docker Jira mock...\n');
    spawnSync('docker', ['compose', 'down', '-v'], { cwd: root, encoding: 'utf8', timeout: 60_000 });
  }
}
