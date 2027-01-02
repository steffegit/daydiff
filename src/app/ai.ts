import type { Activity, AgentCliId, AgentCliStatus, SourceType } from '../contracts.js';
import { AgentRunner, extractJson } from '../integrations/agent-runner.js';
import type { DaydiffService } from './service.js';

/**
 * AI suggestions through the person's own agent CLI. Opt-in, and nothing is applied: proposals
 * become "Needs you" items the person accepts one at a time.
 *
 * Privacy rule: text from an agent session goes only to the agent it came from. A Claude Code
 * session can be sent to Claude Code, a Codex session to Codex; sessions from other agents are
 * never sent. Titles of calendar events, commits, pull requests and notes may go to the chosen agent.
 */

const AGENT_SOURCES: Partial<Record<SourceType, AgentCliId | 'other'>> = {
  'claude-code': 'claude-code',
  codex: 'codex',
  opencode: 'other',
  'github-copilot': 'other',
  pi: 'other',
  cursor: 'other',
  'gemini-cli': 'other',
  aider: 'other',
  zed: 'other',
};

const MAX_ACTIVITIES = 25;
const SNIPPETS_PER_ACTIVITY = 3;
const SNIPPET_CHARS = 280;

export interface SuggestItem {
  id: string;
  title: string;
  project: string | null;
  client: string | null;
  issue: string | null;
  /** The person's own messages from the agent session, already redacted on import. */
  said: string[];
  /** Titles of calendar events, commits, pull requests and notes linked to the work. */
  related: string[];
}

function clip(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > SNIPPET_CHARS ? `${flat.slice(0, SNIPPET_CHARS - 1)}…` : flat;
}

/** Which agent may see this activity, and what it may see. null: nothing may be sent. */
export function routeActivity(activity: Activity, sourceTypes: Map<string, SourceType>, fallback: AgentCliId): { agent: AgentCliId; item: SuggestItem } | null {
  const origins = new Set<AgentCliId | 'other'>();
  const said: string[] = [];
  const related: string[] = [];
  for (const evidence of activity.evidence) {
    const origin = AGENT_SOURCES[sourceTypes.get(evidence.sourceId) ?? 'manual'];
    if (origin) {
      origins.add(origin);
      for (const part of evidence.metadata.parts ?? []) if (part.actor === 'human' && said.length < SNIPPETS_PER_ACTIVITY) said.push(clip(part.text));
    } else if (related.length < 5) {
      related.push(clip(evidence.title));
    }
  }
  // Sessions from two agents, or from an agent Daydiff cannot route to, are not sent at all.
  if (origins.has('other') || origins.size > 1) return null;
  const agent = ([...origins][0] as AgentCliId | undefined) ?? fallback;
  return {
    agent,
    item: { id: activity.id, title: clip(activity.title), project: activity.project, client: activity.client ?? null, issue: activity.issue, said, related },
  };
}

export function suggestPrompt(input: { items: SuggestItem[]; knownIssues: Array<{ key: string; summary: string }>; locale: string; jira: boolean }): string {
  return [
    'You help someone tidy their timesheet. For each piece of work below, propose:',
    '- "issue": the Jira issue key it belongs to, only when the text clearly supports it. Prefer keys from the known issues.'
      + (input.jira ? ' You may search Jira with your read-only Jira tools to confirm a key.' : ' Do not invent keys.'),
    `- "title": a short, plain title (at most 70 characters, in ${input.locale === 'ro' ? 'Romanian' : 'English'}) that says what was done, or null when the current title is already clear.`,
    '- "reason": one short sentence saying why.',
    'Leave out work you have nothing useful to say about. Never change times. Do not use any other tool.',
    'Answer with JSON only, exactly: {"suggestions":[{"id":"...","issue":"KEY or null","title":"... or null","reason":"..."}]}',
    '',
    `Known issues: ${JSON.stringify(input.knownIssues)}`,
    `Work: ${JSON.stringify(input.items)}`,
  ].join('\n');
}

const ISSUE_KEY = /^[A-Z][A-Z0-9]+-\d+$/;

export function parseSuggestions(answer: string, allowed: Set<string>): Array<{ activityId: string; issue: string | null; title: string | null; reason: string | null }> {
  const parsed = extractJson<{ suggestions?: unknown }>(answer);
  if (!parsed || !Array.isArray(parsed.suggestions)) return [];
  const result: Array<{ activityId: string; issue: string | null; title: string | null; reason: string | null }> = [];
  for (const raw of parsed.suggestions) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const id = typeof item.id === 'string' ? item.id : '';
    if (!allowed.has(id)) continue;
    const issue = typeof item.issue === 'string' && ISSUE_KEY.test(item.issue.trim().toUpperCase()) ? item.issue.trim().toUpperCase() : null;
    const title = typeof item.title === 'string' && item.title.trim() ? item.title.trim().slice(0, 120) : null;
    const reason = typeof item.reason === 'string' && item.reason.trim() ? item.reason.trim().slice(0, 240) : null;
    if (issue || title) result.push({ activityId: id, issue, title, reason });
  }
  return result;
}

export interface AiStatus {
  enabled: boolean;
  agents: AgentCliStatus[];
  /** The agent jobs go to: the chosen one, else the first installed. */
  agent: AgentCliId | null;
}

export class AiAssistant {
  constructor(private readonly service: DaydiffService, private readonly runner: AgentRunner = new AgentRunner(service.dbPath)) {}

  async status(options: { checkServers?: boolean } = {}): Promise<AiStatus> {
    const preferences = this.service.repo.getGlobalSettings().preferences;
    const agents = await this.runner.status(options);
    const installed = agents.filter((agent) => agent.installed);
    const agent = installed.find((item) => item.id === preferences.aiAgent)?.id ?? installed[0]?.id ?? null;
    return { enabled: preferences.suggestionsEnabled, agents, agent };
  }

  private requireEnabled(): void {
    if (!this.service.repo.getGlobalSettings().preferences.suggestionsEnabled) throw new Error('AI suggestions are off. Turn them on in Settings, General.');
  }

  private knownIssues(profileId: string): Array<{ key: string; summary: string }> {
    const catalog = this.service.repo.db.prepare('SELECT key, summary FROM issue_catalog WHERE profile_id=? ORDER BY key LIMIT 200').all(profileId) as Array<{ key: string; summary: string }>;
    const seen = new Set(catalog.map((row) => row.key));
    const recent: Array<{ key: string; summary: string }> = [];
    for (const activity of this.service.repo.listActivities(profileId)) {
      if (!activity.issue || seen.has(activity.issue) || recent.length >= 100) continue;
      seen.add(activity.issue);
      recent.push({ key: activity.issue, summary: clip(activity.title) });
    }
    return [...catalog.map((row) => ({ key: row.key, summary: clip(row.summary) })), ...recent];
  }

  /** Asks the agent about the day's work without an issue key or with an unclear title. */
  async suggestDay(profileId: string, selectionId: string): Promise<{ suggested: number; skipped: number; agents: AgentCliId[] }> {
    this.requireEnabled();
    const status = await this.status({ checkServers: true });
    if (!status.agent) throw new Error('Install Claude Code or Codex to get suggestions');
    const installed = new Set(status.agents.filter((agent) => agent.installed).map((agent) => agent.id));
    const state = this.service.state(profileId, { selectionId });
    const selected = new Set(state.selection.evidenceIds);
    const sourceTypes = new Map(state.sources.map((source) => [source.id, source.type]));
    const included = state.activities.filter((activity) => !activity.excluded && !activity.private && activity.evidence.some((evidence) => selected.has(evidence.id)));
    const batches = new Map<AgentCliId, SuggestItem[]>();
    let skipped = 0;
    for (const activity of included.slice(0, MAX_ACTIVITIES)) {
      const routed = routeActivity(activity, sourceTypes, status.agent);
      if (!routed || !installed.has(routed.agent)) { skipped += 1; continue; }
      batches.set(routed.agent, [...(batches.get(routed.agent) ?? []), routed.item]);
    }
    const knownIssues = this.knownIssues(profileId);
    const locale = state.profile.locale;
    let suggested = 0;
    for (const [agent, items] of batches) {
      const jiraServer = status.agents.find((item) => item.id === agent)?.jiraServer ?? null;
      const answer = await this.runner.run(agent, {
        prompt: suggestPrompt({ items, knownIssues, locale, jira: Boolean(jiraServer) }),
        jiraServer, jira: jiraServer ? 'read' : 'none', timeoutMs: 240_000,
      });
      const suggestions = parseSuggestions(answer, new Set(items.map((item) => item.id)));
      this.service.saveAiSuggestions(profileId, suggestions.map((item) => ({ ...item, agent })));
      suggested += suggestions.length;
    }
    // While the agent is at it, fill in titles for the day's issue keys (best effort, read-only).
    const keys = included.map((activity) => activity.issue).filter((key): key is string => Boolean(key));
    if (keys.length > 0 && status.agents.find((item) => item.id === status.agent)?.jiraServer) {
      try { await this.lookupIssueTitles(profileId, keys); } catch { /* titles are optional */ }
    }
    return { suggested, skipped, agents: [...batches.keys()] };
  }

  /** Fills in titles for issue keys Daydiff has no title for, with the agent's read-only Jira tools. */
  async lookupIssueTitles(profileId: string, keys: string[]): Promise<{ found: number }> {
    this.requireEnabled();
    const status = await this.status({ checkServers: true });
    const agent = status.agents.find((item) => item.id === status.agent);
    if (!agent?.jiraServer) throw new Error('No Jira MCP server was found in Claude Code or Codex');
    const known = new Set((this.service.repo.db.prepare("SELECT key FROM issue_catalog WHERE profile_id=? AND summary<>''").all(profileId) as Array<{ key: string }>).map((row) => row.key));
    const missing = [...new Set(keys.map((key) => key.trim().toUpperCase()).filter((key) => ISSUE_KEY.test(key) && !known.has(key)))].slice(0, 50);
    if (missing.length === 0) return { found: 0 };
    const answer = await this.runner.run(agent.id, {
      prompt: [
        'Look up these Jira issues with your read-only Jira tools. Do not change anything in Jira.',
        'Answer with JSON only: {"issues":{"KEY":{"title":"...","project":"project name","status":"..."}}}. Leave out keys you cannot find.',
        `Keys: ${missing.join(', ')}`,
      ].join('\n'),
      jiraServer: agent.jiraServer, jira: 'read', timeoutMs: 240_000,
    });
    const parsed = extractJson<{ issues?: Record<string, { title?: unknown; project?: unknown; status?: unknown }> }>(answer);
    const statement = this.service.repo.db.prepare('INSERT INTO issue_catalog(profile_id,key,project,summary,status) VALUES (?,?,?,?,?) ON CONFLICT(profile_id,key) DO UPDATE SET project=excluded.project,summary=excluded.summary,status=excluded.status');
    let found = 0;
    for (const [key, value] of Object.entries(parsed?.issues ?? {})) {
      const upper = key.toUpperCase();
      if (!missing.includes(upper) || !value || typeof value.title !== 'string' || !value.title.trim()) continue;
      statement.run(profileId, upper, typeof value.project === 'string' ? value.project.slice(0, 120) : '', value.title.trim().slice(0, 240), typeof value.status === 'string' ? value.status.slice(0, 60) : '');
      found += 1;
    }
    return { found };
  }

  /** Hands the approved worklogs to the agent, which posts them with its Jira MCP server. */
  async sendJira(profileId: string, locale: string): Promise<{ answer: string }> {
    this.requireEnabled();
    const status = await this.status({ checkServers: true });
    const agent = status.agents.find((item) => item.id === status.agent);
    if (!agent) throw new Error('Install Claude Code or Codex to send worklogs');
    if (!agent.jiraServer) throw new Error(`No Jira MCP server was found in ${agent.label}. Add one there, or copy the prompt instead.`);
    const answer = await this.runner.run(agent.id, {
      prompt: [
        `Log the approved Daydiff time in Jira for profile "${profileId}".`,
        '1. Call daydiff_jira_ready_worklogs to get the worklogs that are ready.',
        '2. For each one, add exactly that worklog (issue, start, time spent, comment) with your Jira tool.',
        '3. Right after each one, call daydiff_jira_mark_logged with its delivery id and the new Jira worklog id.',
        'Post nothing that is not listed as ready and never post the same worklog twice. Stop on the first Jira error.',
        `Finish with one short sentence ${locale === 'ro' ? 'in Romanian ' : ''}saying how many you logged.`,
      ].join('\n'),
      profileId, daydiffTools: ['daydiff_jira_ready_worklogs', 'daydiff_jira_mark_logged'],
      jiraServer: agent.jiraServer, jira: 'worklog', timeoutMs: 300_000,
    });
    return { answer: answer.trim().slice(0, 500) };
  }
}

