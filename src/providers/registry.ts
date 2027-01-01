import { realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve, sep } from 'node:path';
import type { ProviderId, ProviderStatus, SourceType } from '../contracts.js';
import type {
  ProviderCandidateDefinition, ProviderDefinition, ProviderPathContext, ProviderStatusInput,
} from './types.js';

export function expandHomePath(value: string, home: string): string {
  const trimmed = value.trim();
  if (trimmed === '~') return home;
  if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) return resolve(home, trimmed.slice(2));
  return resolve(trimmed);
}

export function providerPathContext(overrides: { home?: string; env?: NodeJS.ProcessEnv; platform?: NodeJS.Platform } = {}): ProviderPathContext {
  const env = overrides.env ?? process.env;
  const platform = overrides.platform ?? process.platform;
  const envHome = platform === 'win32' ? env.USERPROFILE ?? env.HOME : env.HOME ?? env.USERPROFILE;
  return { home: overrides.home ?? (envHome || homedir()), env, platform };
}

function uniqueCandidates(candidates: ProviderCandidateDefinition[]): ProviderCandidateDefinition[] {
  const seen = new Set<string>();
  const result: ProviderCandidateDefinition[] = [];
  for (const candidate of candidates) {
    if (seen.has(candidate.path)) continue;
    seen.add(candidate.path);
    result.push(candidate);
  }
  return result;
}

const LOCAL_ADAPTER_SUMMARY = 'Reads local session files only after explicit consent. Cloud-only chats are never accessed.';

const definitions: ProviderDefinition[] = [
  {
    id: 'claude-code',
    label: 'Claude Code',
    brandIconKey: 'claude-code',
    description: 'Anthropic Claude Code local JSONL session history. Existing Daydiff reader.',
    cloudChatsAccessible: false,
    reader: {
      status: 'local-adapter',
      sourceType: 'claude-code',
      parserVersion: 'claude-jsonl-2.x-tested',
      summary: `${LOCAL_ADAPTER_SUMMARY} Parses local Claude Code JSONL sessions into one redacted thread per session.`,
      whatWouldBeRead: 'Local .jsonl session files under the Claude Code projects folder (message role, text, session ID, timestamps).',
      manualImport: 'Export or paste a conversation as a UTF-8 text/Markdown note or activity CSV and import it from Sources.',
    },
    candidates: ({ home, env }) => {
      const candidates: ProviderCandidateDefinition[] = [
        { id: 'projects', label: 'Claude Code projects folder', path: join(home, '.claude', 'projects'), kind: 'directory' },
      ];
      if (env.CLAUDE_CONFIG_DIR?.trim()) {
        candidates.unshift({ id: 'config-projects', label: 'Claude config projects folder', path: join(expandHomePath(env.CLAUDE_CONFIG_DIR, home), 'projects'), kind: 'directory' });
      }
      return uniqueCandidates(candidates);
    },
  },
  {
    id: 'codex',
    label: 'Codex',
    brandIconKey: 'codex',
    description: 'OpenAI Codex local JSONL session history. Existing Daydiff reader.',
    cloudChatsAccessible: false,
    reader: {
      status: 'local-adapter',
      sourceType: 'codex',
      parserVersion: 'codex-jsonl-0.x-tested',
      summary: `${LOCAL_ADAPTER_SUMMARY} Parses local Codex session JSONL files into one redacted thread per session.`,
      whatWouldBeRead: 'Local .jsonl session files under the Codex sessions folder (session_meta IDs, response_item messages, timestamps).',
      manualImport: 'Export or paste a conversation as a UTF-8 text/Markdown note or activity CSV and import it from Sources.',
    },
    candidates: ({ home, env }) => {
      const base = env.CODEX_HOME?.trim() ? expandHomePath(env.CODEX_HOME, home) : join(home, '.codex');
      return [{ id: 'sessions', label: 'Codex sessions folder', path: join(base, 'sessions'), kind: 'directory' }];
    },
  },
  {
    id: 't3-code',
    label: 'T3 Code',
    brandIconKey: 't3-code',
    description: 'T3 Code agent workspace. Detection only: local app state is not parsed by Daydiff yet.',
    cloudChatsAccessible: false,
    reader: {
      status: 'detection-only',
      sourceType: null,
      parserVersion: null,
      summary: 'Availability check only. T3 Code keeps threads in its local app database; Daydiff does not open that database.',
      whatWouldBeRead: 'Only whether the T3 Code local data directory exists. No thread or database content is read.',
      manualImport: 'Copy or export the thread text into a UTF-8 Markdown/text note or activity CSV, then import it from Sources.',
    },
    candidates: ({ home, env }) => {
      const base = env.T3CODE_HOME?.trim() ? expandHomePath(env.T3CODE_HOME, home) : join(home, '.t3');
      return uniqueCandidates([
        { id: 'userdata', label: 'T3 Code app data', path: join(base, 'userdata'), kind: 'directory' },
        { id: 'dev', label: 'T3 Code dev state', path: join(base, 'dev'), kind: 'directory' },
      ]);
    },
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    brandIconKey: 'opencode',
    description: 'OpenCode local data directory (SQLite or legacy JSON message storage).',
    cloudChatsAccessible: false,
    reader: {
      status: 'local-adapter',
      sourceType: 'opencode',
      parserVersion: 'opencode-local-1.0',
      summary: `${LOCAL_ADAPTER_SUMMARY} Reads OpenCode local message rows (SQLite in read-only mode, or legacy JSON message files) into redacted threads.`,
      whatWouldBeRead: 'OpenCode local data: opencode.db message tables or storage/message JSON files (user/assistant text, session ID, timestamps). No credentials or settings files.',
      manualImport: 'Export or paste an OpenCode conversation as a UTF-8 text/Markdown note or activity CSV and import it from Sources.',
    },
    candidates: ({ home, env }) => {
      const roots = env.OPENCODE_DATA_DIR?.split(',').map((value) => value.trim()).filter(Boolean) ?? [];
      const dataHome = env.XDG_DATA_HOME?.trim();
      const defaults = roots.length > 0
        ? roots
        : [join(dataHome && isAbsolute(dataHome) ? dataHome : join(home, '.local', 'share'), 'opencode')];
      return uniqueCandidates(defaults.map((root, index) => ({
        id: `data-${index}`, label: roots.length > 0 ? 'OpenCode data directory (OPENCODE_DATA_DIR)' : 'OpenCode data directory',
        path: expandHomePath(root, home), kind: 'directory' as const,
      })));
    },
  },
  {
    id: 'cursor',
    label: 'Cursor',
    brandIconKey: 'cursor',
    description: 'Cursor editor and agent history. Detection only: local history format is not parsed yet.',
    cloudChatsAccessible: false,
    reader: {
      status: 'detection-only',
      sourceType: null,
      parserVersion: null,
      summary: 'Availability check only. Cursor project history and cloud chats are not read.',
      whatWouldBeRead: 'Only whether the local Cursor data directory exists. No history, credentials or cloud chats are accessed.',
      manualImport: 'Copy or export the conversation as a UTF-8 Markdown/text note or activity CSV, then import it from Sources.',
    },
    candidates: ({ home, env }) => {
      const base = env.CURSOR_DATA_DIR?.trim() ? expandHomePath(env.CURSOR_DATA_DIR, home) : join(home, '.cursor');
      return uniqueCandidates([
        { id: 'projects', label: 'Cursor project history', path: join(base, 'projects'), kind: 'directory' },
        { id: 'data', label: 'Cursor data directory', path: base, kind: 'directory' },
      ]);
    },
  },
  {
    id: 'muse',
    label: 'Muse',
    brandIconKey: 'muse',
    description: 'Muse coding agent local sessions. Detection only: session format is not parsed yet.',
    cloudChatsAccessible: false,
    reader: {
      status: 'detection-only',
      sourceType: null,
      parserVersion: null,
      summary: 'Availability check only. Muse session transcripts are not read by Daydiff.',
      whatWouldBeRead: 'Only whether a local Muse data directory exists. No session content is accessed.',
      manualImport: 'Copy or export the session as a UTF-8 Markdown/text note or activity CSV, then import it from Sources.',
    },
    candidates: ({ home, env }) => {
      const base = env.MUSE_HOME?.trim() ? expandHomePath(env.MUSE_HOME, home) : join(home, '.muse');
      return uniqueCandidates([
        { id: 'sessions', label: 'Muse sessions', path: join(base, 'sessions'), kind: 'directory' },
        { id: 'data', label: 'Muse data directory', path: base, kind: 'directory' },
      ]);
    },
  },
  {
    id: 'github-copilot',
    label: 'GitHub Copilot CLI',
    brandIconKey: 'github-copilot',
    description: 'GitHub Copilot CLI local session-state event logs.',
    cloudChatsAccessible: false,
    reader: {
      status: 'local-adapter',
      sourceType: 'github-copilot',
      parserVersion: 'copilot-events-1.0',
      summary: `${LOCAL_ADAPTER_SUMMARY} Parses explicit user/assistant message events from Copilot CLI session-state JSONL files.`,
      whatWouldBeRead: 'Local session-state events.jsonl files (explicit user/assistant message events, session ID, timestamps). Usage and credential files are ignored.',
      manualImport: 'Export or paste a Copilot CLI conversation as a UTF-8 text/Markdown note or activity CSV and import it from Sources.',
    },
    candidates: ({ home, env }) => {
      const base = env.COPILOT_HOME?.trim() ? expandHomePath(env.COPILOT_HOME, home) : join(home, '.copilot');
      return [{ id: 'session-state', label: 'Copilot CLI session state', path: join(base, 'session-state'), kind: 'directory' }];
    },
  },
  {
    id: 'kiro',
    label: 'Kiro',
    brandIconKey: 'kiro',
    description: 'Kiro agent workspace. Detection only: local session format is not parsed yet.',
    cloudChatsAccessible: false,
    reader: {
      status: 'detection-only',
      sourceType: null,
      parserVersion: null,
      summary: 'Availability check only. Kiro local sessions are not read by Daydiff.',
      whatWouldBeRead: 'Only whether a local Kiro data directory exists. No agent or session content is accessed.',
      manualImport: 'Copy or export the session as a UTF-8 Markdown/text note or activity CSV, then import it from Sources.',
    },
    candidates: ({ home, env }) => {
      const base = env.KIRO_HOME?.trim() ? expandHomePath(env.KIRO_HOME, home) : join(home, '.kiro');
      return uniqueCandidates([
        { id: 'sessions', label: 'Kiro sessions', path: join(base, 'sessions'), kind: 'directory' },
        { id: 'data', label: 'Kiro data directory', path: base, kind: 'directory' },
      ]);
    },
  },
  {
    id: 'antigravity',
    label: 'Antigravity / Gemini',
    brandIconKey: 'antigravity',
    description: 'Google Antigravity and Gemini CLI local history. Detection only: local format is not parsed yet.',
    cloudChatsAccessible: false,
    reader: {
      status: 'detection-only',
      sourceType: null,
      parserVersion: null,
      summary: 'Availability check only. Antigravity and Gemini local or cloud conversations are not read.',
      whatWouldBeRead: 'Only whether a local Antigravity or Gemini data directory exists. No conversation content is accessed.',
      manualImport: 'Copy or export the conversation as a UTF-8 Markdown/text note or activity CSV, then import it from Sources.',
    },
    candidates: ({ home, platform }) => {
      const candidates: ProviderCandidateDefinition[] = [
        { id: 'gemini', label: 'Gemini CLI data', path: join(home, '.gemini'), kind: 'directory' },
        { id: 'antigravity', label: 'Antigravity data', path: join(home, '.antigravity'), kind: 'directory' },
      ];
      if (platform === 'darwin') {
        candidates.push({ id: 'antigravity-app', label: 'Antigravity application support', path: join(home, 'Library', 'Application Support', 'Antigravity'), kind: 'directory' });
      }
      return uniqueCandidates(candidates);
    },
  },
  {
    id: 'grok',
    label: 'Grok',
    brandIconKey: 'grok',
    description: 'Grok coding agent local history. Detection only: local session format is not parsed yet.',
    cloudChatsAccessible: false,
    reader: {
      status: 'detection-only',
      sourceType: null,
      parserVersion: null,
      summary: 'Availability check only. Grok local or cloud conversations are not read by Daydiff.',
      whatWouldBeRead: 'Only whether a local Grok data directory exists. No session content is accessed.',
      manualImport: 'Copy or export the conversation as a UTF-8 Markdown/text note or activity CSV, then import it from Sources.',
    },
    candidates: ({ home, env }) => {
      const base = env.GROK_HOME?.trim() ? expandHomePath(env.GROK_HOME, home) : join(home, '.grok');
      return uniqueCandidates([
        { id: 'sessions', label: 'Grok sessions', path: join(base, 'sessions'), kind: 'directory' },
        { id: 'data', label: 'Grok data directory', path: base, kind: 'directory' },
        { id: 'config', label: 'Grok config directory', path: join(home, '.config', 'grok'), kind: 'directory' },
      ]);
    },
  },
  {
    id: 'pi',
    label: 'Pi',
    brandIconKey: 'pi',
    description: 'Pi coding agent local session JSONL history.',
    cloudChatsAccessible: false,
    reader: {
      status: 'local-adapter',
      sourceType: 'pi',
      parserVersion: 'pi-jsonl-1.0',
      summary: `${LOCAL_ADAPTER_SUMMARY} Parses Pi local session JSONL message entries into redacted threads.`,
      whatWouldBeRead: 'Local Pi session .jsonl files (session IDs, user/assistant message text, timestamps). Usage and model metadata are ignored.',
      manualImport: 'Export or paste a Pi conversation as a UTF-8 text/Markdown note or activity CSV and import it from Sources.',
    },
    candidates: ({ home, env }) => {
      const agentDir = env.PI_CODING_AGENT_DIR?.trim() ? expandHomePath(env.PI_CODING_AGENT_DIR, home) : join(home, '.pi', 'agent');
      const sessionDir = env.PI_CODING_AGENT_SESSION_DIR?.trim() ? expandHomePath(env.PI_CODING_AGENT_SESSION_DIR, home) : join(agentDir, 'sessions');
      return [{ id: 'sessions', label: 'Pi agent sessions', path: sessionDir, kind: 'directory' }];
    },
  },
];

const byId = new Map<string, ProviderDefinition>(definitions.map((definition) => [definition.id, definition]));

export function providerDefinitions(): ProviderDefinition[] {
  return [...definitions];
}

export function getProviderDefinition(id: string): ProviderDefinition | undefined {
  return byId.get(id);
}

export function requireProviderDefinition(id: string): ProviderDefinition {
  const definition = byId.get(id);
  if (!definition) throw new Error(`Unknown provider: ${id}`);
  return definition;
}

export function providerIdForSourceType(type: SourceType): ProviderId | null {
  for (const definition of definitions) {
    if (definition.reader.sourceType === type) return definition.id;
  }
  return null;
}

function isInside(root: string, candidate: string): boolean {
  return candidate === root || candidate.startsWith(`${root}${sep}`);
}

function canonicalOrResolved(path: string): string {
  try { return realpathSync(path); } catch { return resolve(path); }
}

export function isPathAuthorized(path: string, authorizedRoots: string[]): boolean {
  const candidate = canonicalOrResolved(path);
  return authorizedRoots.some((root) => isInside(canonicalOrResolved(root), candidate));
}

function pathAvailable(kind: ProviderCandidateDefinition['kind'], path: string): boolean {
  try {
    const stats = statSync(path);
    if (kind === 'directory') return stats.isDirectory();
    if (kind === 'file') return stats.isFile();
    return true;
  } catch {
    return false;
  }
}

export function providerCandidateStatuses(
  definition: ProviderDefinition,
  context: ProviderPathContext,
  authorizedRoots: string[],
) {
  return definition.candidates(context).map((candidate) => ({
    ...candidate,
    available: pathAvailable(candidate.kind, candidate.path),
    authorized: isPathAuthorized(candidate.path, authorizedRoots),
  }));
}

export function matchesProviderCandidate(
  definition: ProviderDefinition,
  context: ProviderPathContext,
  canonicalPath: string,
): boolean {
  return definition.candidates(context).some((candidate) => {
    try { return realpathSync(resolve(candidate.path)) === canonicalPath; } catch { return false; }
  });
}

export function isInsideProviderHome(canonicalPath: string, context: ProviderPathContext): boolean {
  try { return isInside(realpathSync(context.home), canonicalPath); } catch { return false; }
}

export function providerStatuses(input: ProviderStatusInput): ProviderStatus[] {
  const preferences = new Map(input.preferences.map((preference) => [preference.providerId, preference]));
  return definitions.map((definition) => {
    const candidates = providerCandidateStatuses(definition, input.context, input.authorizedRoots);
    const preference = preferences.get(definition.id) ?? null;
    const sources = definition.reader.sourceType
      ? input.sources.filter((source) => source.type === definition.reader.sourceType).map((source) => ({
        id: source.id, enabled: source.enabled, hidden: source.hidden, parserVersion: source.parserVersion,
        coverage: source.coverage, lastError: source.lastError,
      }))
      : [];
    const availableCandidate = candidates.find((candidate) => candidate.available);
    return {
      id: definition.id,
      label: definition.label,
      brandIconKey: definition.brandIconKey,
      description: definition.description,
      cloudChatsAccessible: false,
      reader: definition.reader,
      candidates,
      available: Boolean(availableCandidate),
      enabled: preference ? preference.enabled : sources.length > 0,
      consented: preference?.consented ?? false,
      locator: preference?.locator ?? availableCandidate?.path ?? null,
      preference,
      sources,
    };
  });
}
