import { homedir } from 'node:os';
import { basename } from 'node:path';
import type { Activity, SourceType, WorkRule } from '../contracts.js';
import type { Repository } from '../index/repository.js';

/**
 * Work rules: "work from this folder goes to this project". Daydiff never makes one by itself. It
 * only suggests one after the person moved work from the same folder to the same project a few
 * times, and the person accepts it.
 */

/** How many matching corrections make a suggestion. */
export const RULE_THRESHOLD = 3;

export interface Workspace { key: string; label: string }

/** Claude Code names a project folder after its path with every non-alphanumeric character as "-". */
function encodePath(path: string): string {
  return path.replace(/[^A-Za-z0-9]/g, '-');
}

function labelFromEncoded(encoded: string, home: string): string {
  const prefix = `${encodePath(home)}-`;
  const trimmed = encoded.startsWith(prefix) ? encoded.slice(prefix.length) : encoded.replace(/^-+/, '');
  // "Developer-portal" reads better as "portal"; the usual code folders are dropped.
  const short = trimmed.replace(/^(?:Developer|Projects|projects|Code|code|src|repos|work|dev)-(?=.)/, '');
  return short || encoded;
}

/**
 * The folder or repository a piece of work came from, so the same repository matches across
 * Claude Code, git and Aider. null when the source does not say (Codex, Cursor, calendars).
 */
export function workspaceOf(type: SourceType | undefined, locator: string, title: string, home = homedir()): Workspace | null {
  const path = locator.split('#')[0] ?? locator;
  if (type === 'claude-code') {
    const match = /[\\/]projects[\\/]([^\\/]+)[\\/]/.exec(path);
    if (!match?.[1]) return null;
    return { key: `dir:${match[1].toLowerCase()}`, label: labelFromEncoded(match[1], home) };
  }
  if (type === 'git') return { key: `dir:${encodePath(path).toLowerCase()}`, label: basename(path) };
  if (type === 'aider') {
    const folder = path.replace(/[\\/]\.aider\.chat\.history\.md$/, '');
    return { key: `dir:${encodePath(folder).toLowerCase()}`, label: basename(folder) };
  }
  if (type === 'forge') {
    const repo = /\b([\w.-]+\/[\w.-]+)[#!]\d+/.exec(title)?.[1];
    return repo ? { key: `repo:${repo.toLowerCase()}`, label: repo } : null;
  }
  return null;
}

/** The workspace most of an activity's evidence comes from. */
export function activityWorkspace(activity: Activity, sourceTypes: Map<string, SourceType>): Workspace | null {
  const counts = new Map<string, { workspace: Workspace; count: number }>();
  for (const evidence of activity.evidence) {
    const workspace = workspaceOf(sourceTypes.get(evidence.sourceId), evidence.locator, evidence.title);
    if (!workspace) continue;
    const entry = counts.get(workspace.key) ?? { workspace, count: 0 };
    entry.count += 1;
    counts.set(workspace.key, entry);
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.workspace.key.localeCompare(b.workspace.key))[0]?.workspace ?? null;
}

export interface RuleSuggestion { workspace: string; label: string; projectId: string; project: string; count: number }

export class WorkRules {
  constructor(private readonly repo: Repository) {}

  private sourceTypes(profileId: string): Map<string, SourceType> {
    return new Map(this.repo.listSources(profileId).map((source) => [source.id, source.type]));
  }

  /** Remembers that the person put this activity's work under a project. */
  recordProjectChange(profileId: string, activity: Activity): void {
    if (!activity.projectId) return;
    const workspace = activityWorkspace(activity, this.sourceTypes(profileId));
    if (!workspace) return;
    this.repo.db.prepare(`INSERT INTO work_corrections(profile_id,activity_id,workspace,label,project_id,created_at) VALUES (?,?,?,?,?,?)
      ON CONFLICT(profile_id,activity_id) DO UPDATE SET workspace=excluded.workspace,label=excluded.label,project_id=excluded.project_id,created_at=excluded.created_at`)
      .run(profileId, activity.id, workspace.key, workspace.label, activity.projectId, this.repo.clock());
  }

  list(profileId: string): WorkRule[] {
    const rows = this.repo.db.prepare(`SELECT r.id, r.workspace, r.label, r.project_id, p.name AS project, r.created_at FROM work_rules r
      JOIN projects p ON p.id = r.project_id WHERE r.profile_id=? ORDER BY r.label`).all(profileId) as Array<{
      id: string; workspace: string; label: string; project_id: string; project: string; created_at: string;
    }>;
    return rows.map((row) => ({ id: row.id, workspace: row.workspace, label: row.label, projectId: row.project_id, project: row.project, createdAt: row.created_at }));
  }

  /** Folders moved to the same project often enough, with no rule yet. */
  suggestions(profileId: string): RuleSuggestion[] {
    const rows = this.repo.db.prepare(`SELECT c.workspace, MAX(c.label) AS label, c.project_id, p.name AS project, COUNT(*) AS count
      FROM work_corrections c JOIN projects p ON p.id = c.project_id
      WHERE c.profile_id=? AND NOT EXISTS (SELECT 1 FROM work_rules r WHERE r.profile_id=c.profile_id AND r.workspace=c.workspace)
      GROUP BY c.workspace, c.project_id HAVING COUNT(*) >= ?`).all(profileId, RULE_THRESHOLD) as Array<{
      workspace: string; label: string; project_id: string; project: string; count: number;
    }>;
    return rows.map((row) => ({ workspace: row.workspace, label: row.label, projectId: row.project_id, project: row.project, count: row.count }));
  }

  /** Creates the rule and puts earlier work from the folder without a project under it. */
  create(profileId: string, input: { workspace: string; label: string; projectId: string }): { rule: WorkRule; applied: number } {
    const project = this.repo.listProjects(profileId).find((item) => item.id === input.projectId);
    if (!project) throw new Error('Project not found');
    const id = `rule_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    this.repo.db.prepare(`INSERT INTO work_rules(id,profile_id,workspace,label,project_id,created_at) VALUES (?,?,?,?,?,?)
      ON CONFLICT(profile_id,workspace) DO UPDATE SET project_id=excluded.project_id,label=excluded.label`)
      .run(id, profileId, input.workspace, input.label.slice(0, 200), input.projectId, this.repo.clock());
    const types = this.sourceTypes(profileId);
    let applied = 0;
    for (const activity of this.repo.listActivities(profileId)) {
      if (activity.projectId || activity.project) continue;
      if (activityWorkspace(activity, types)?.key !== input.workspace) continue;
      this.repo.updateActivity(activity.id, { projectId: input.projectId }, 'Work rule');
      applied += 1;
    }
    const rule = this.list(profileId).find((item) => item.workspace === input.workspace)!;
    return { rule, applied };
  }

  remove(profileId: string, id: string): void {
    this.repo.db.prepare('DELETE FROM work_rules WHERE profile_id=? AND id=?').run(profileId, id);
  }

  /** The project a rule gives new work from this source, if any. */
  projectFor(profileId: string, type: SourceType, locator: string, title: string): string | null {
    const workspace = workspaceOf(type, locator, title);
    if (!workspace) return null;
    const row = this.repo.db.prepare('SELECT project_id FROM work_rules WHERE profile_id=? AND workspace=?').get(profileId, workspace.key) as { project_id: string } | undefined;
    return row?.project_id ?? null;
  }
}
