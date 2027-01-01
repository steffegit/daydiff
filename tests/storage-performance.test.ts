import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { DaydiffService } from '../src/app/service.js';
import { openDatabase } from '../src/db/database.js';
import { DEMO_NOW, seedDemo } from '../src/demo/seed.js';
import { MAX_STORED_PARTS_PER_THREAD } from '../src/sources/agents.js';
import { MAX_STORED_SNIPPET_CHARS } from '../src/util/redact.js';
import { cleanupTemp, createWorkProfile, fixturesRoot, tempDir, writeFile, WORK_DATE } from './helpers.js';

afterEach(cleanupTemp);

describe('SQLite tuning and storage safety', () => {
  it('uses WAL + NORMAL, bounded WAL, incremental auto-vacuum and planner optimization on new databases', () => {
    const dbPath = join(tempDir(), 'tuned.sqlite');
    const service = new DaydiffService({ dbPath, clock: () => DEMO_NOW });
    seedDemo(service, fixturesRoot(), { dbPath });
    expect(service.db.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(service.db.pragma('synchronous', { simple: true })).toBe(1);
    expect(service.db.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(service.db.pragma('temp_store', { simple: true })).toBe(2);
    expect(service.db.pragma('auto_vacuum', { simple: true })).toBe(2);
    expect(service.db.pragma('wal_autocheckpoint', { simple: true })).toBe(1000);
    expect(service.db.pragma('journal_size_limit', { simple: true })).toBe(64 * 1024 * 1024);
    const stats = service.storageStats();
    expect(stats).toMatchObject({ path: dbPath, exists: true, journalMode: 'wal', synchronous: 1, autoVacuum: 2, pageSize: 4096 });
    expect(stats.totalBytes).toBe(stats.databaseBytes + stats.walBytes + stats.shmBytes);
    expect(stats.totalBytes).toBeGreaterThan(100_000);
    expect(stats.totalBytes).toBeLessThan(2_000_000);
    expect(stats.tables.find((table) => table.table === 'evidence')).toMatchObject({ rows: 5 });
    expect(stats.tables.find((table) => table.table === 'activities')).toMatchObject({ rows: 4 });
    expect(stats.profiles[0]).toMatchObject({ profileId: 'work', evidence: 5, activities: 4, timeEntries: 3, allocations: 3 });
    expect(stats.notes.join(' ')).toMatch(/redacted excerpts/);
    service.close();
    const wal = `${dbPath}-wal`;
    expect(!existsSync(wal) || statSync(wal).size === 0).toBe(true);
  });

  it('allows opting into FULL synchronous durability explicitly', () => {
    const previous = process.env.DAYDIFF_SQLITE_SYNC;
    process.env.DAYDIFF_SQLITE_SYNC = 'FULL';
    try {
      const dbPath = join(tempDir(), 'full-sync.sqlite');
      const service = new DaydiffService({ dbPath, clock: () => DEMO_NOW });
      expect(service.db.pragma('synchronous', { simple: true })).toBe(2);
      expect(service.db.pragma('journal_mode', { simple: true })).toBe('wal');
      service.close();
    } finally {
      if (previous === undefined) delete process.env.DAYDIFF_SQLITE_SYNC;
      else process.env.DAYDIFF_SQLITE_SYNC = previous;
    }
  });

  it('optimizes and vacuums free pages without changing application data', () => {
    const dbPath = join(tempDir(), 'compact.sqlite');
    const service = new DaydiffService({ dbPath, clock: () => DEMO_NOW });
    seedDemo(service, fixturesRoot(), { dbPath });
    const now = service.repo.clock();
    service.db.prepare(`INSERT INTO reports(id,profile_id,selection_id,audience,locale,format,activity_revisions,window_start,window_end,template_version,finalized_at,content,stale,created_at)
      VALUES ('report_bloat','work',NULL,'daily','en','markdown','{}','2027-01-08T00:00:00Z','2027-01-09T00:00:00Z','A1',NULL,? ,0,?)`).run('x'.repeat(2_000_000), now);
    service.db.prepare("DELETE FROM reports WHERE id='report_bloat'").run();
    const before = service.storageStats();
    const result = service.compactStorage(true);
    expect(result.vacuumed).toBe(true);
    expect(result.after.autoVacuum).toBe(2);
    expect(result.after.totalBytes).toBeLessThan(before.totalBytes);
    expect(result.after.totalBytes).toBeLessThan(2_000_000);
    expect(service.repo.listActivities('work')).toHaveLength(4);
    expect(service.state('work', { date: WORK_DATE }).summary.confirmedSeconds).toBe(9900);
    service.close();
  });

  it('uses index-only sort paths with no temp B-tree for hot ledger queries', () => {
    const service = new DaydiffService({ dbPath: ':memory:', clock: () => DEMO_NOW });
    seedDemo(service, fixturesRoot(), { dbPath: ':memory:' });
    const plan = (sql: string): string => (service.db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as Array<{ detail: string }>).map((row) => row.detail).join(' | ');
    const evidencePlan = plan("SELECT * FROM evidence WHERE profile_id='work' AND deleted=0 ORDER BY timestamp,id");
    expect(evidencePlan).toContain('evidence_profile_live_time');
    expect(evidencePlan).not.toContain('TEMP B-TREE');
    const activityPlan = plan("SELECT * FROM activities WHERE profile_id='work' ORDER BY created_at,id");
    expect(activityPlan).toContain('activities_profile_created');
    expect(activityPlan).not.toContain('TEMP B-TREE');
    const reportPlan = plan("SELECT id FROM reports WHERE profile_id='work' AND audience='daily' ORDER BY rowid DESC LIMIT 1");
    expect(reportPlan).toContain('reports_profile_audience');
    expect(reportPlan).not.toContain('TEMP B-TREE');
    service.close();
  });

  it('keeps a realistic 2,000-activity database small (roughly single-digit megabytes)', () => {
    const dbPath = join(tempDir(), 'growth.sqlite');
    const service = new DaydiffService({ dbPath, clock: () => DEMO_NOW });
    createWorkProfile(service, tempDir());
    const db = service.db;
    const now = '2027-01-08T10:00:00.000Z';
    const iso = new Date().toISOString();
    db.prepare("INSERT INTO sources(id,profile_id,type,locator,parser_version,enabled,hidden,coverage,created_at) VALUES ('src_growth','work','claude-code','/synthetic','v1',1,0,'{}',?)").run(iso);
    const insertEvidence = db.prepare(`INSERT INTO evidence(id,profile_id,source_id,native_id,timestamp,actor,locator,digest,excerpt,evidence_type,title,project,issue,metadata,deleted,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,?)`);
    const insertActivity = db.prepare(`INSERT INTO activities(id,profile_id,title,original_title,status,original_status,project,client,issue,confidence_reason,private,excluded,revision,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,0,0,1,?,?)`);
    const insertTime = db.prepare(`INSERT INTO time_entries(id,activity_id,work_date,proposed_seconds,confirmed_seconds,origin,overlap_state,billability,revision,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,1,?,?)`);
    const link = db.prepare('INSERT INTO activity_evidence(activity_id,evidence_id,part_id) VALUES (?,?,?)');
    const parts = JSON.stringify([
      { id: 'line-1', timestamp: now, actor: 'human', text: 'x'.repeat(250) },
      { id: 'line-2', timestamp: now, actor: 'agent', text: 'y'.repeat(250) },
      { id: 'line-3', timestamp: now, actor: 'human', text: 'z'.repeat(250) },
      { id: 'line-4', timestamp: now, actor: 'agent', text: 'w'.repeat(250) },
    ]);
    db.transaction(() => {
      for (let index = 0; index < 2000; index += 1) {
        const evidenceId = `ev_growth_${index}`;
        const activityId = `act_growth_${index}`;
        insertEvidence.run(evidenceId, 'work', 'src_growth', `native-${index}`, now, 'local-user', '/synthetic/thread', `digest-${index}`, 'A short redacted preview.', 'agent-thread', `Reviewed activity ${index}`, 'Customer Portal', 'APP-42', parts, iso);
        insertActivity.run(activityId, 'work', `Reviewed activity ${index}`, `Reviewed activity ${index}`, 'drafted', 'drafted', 'Customer Portal', 'Northwind', 'APP-42', 'Exact issue key APP-42', iso, iso);
        insertTime.run(`time_growth_${index}`, activityId, '2027-01-08', 1800, 1800, 'user', 'NONE', 'UNDECIDED', iso, iso);
        link.run(activityId, evidenceId, '');
      }
    })();
    const unsettled = service.storageStats();
    expect(unsettled.tables.find((table) => table.table === 'activities')?.rows).toBe(2000);
    expect(unsettled.totalBytes).toBeLessThan(16 * 1024 * 1024);
    const settled = service.compactStorage(false).after;
    expect(settled.walBytes).toBe(0);
    expect(settled.totalBytes).toBeLessThan(8 * 1024 * 1024);
    // 30 GB would need millions of activity sets at this compact per-row footprint.
    expect(settled.totalBytes / 2000).toBeLessThan(4000);
    service.close();
  });

  it('caps stored agent snippets per thread and per snippet so giant sessions cannot explode metadata', () => {
    const root = tempDir();
    const file = writeFile(join(root, 'claude', 'giant.jsonl'), Array.from({ length: MAX_STORED_PARTS_PER_THREAD + 3 }, (_, index) => JSON.stringify({
      type: index % 2 === 0 ? 'user' : 'assistant', sessionId: 'giant-1', timestamp: new Date(Date.UTC(2027, 0, 8, 9, 0, index)).toISOString(),
      message: { role: index % 2 === 0 ? 'user' : 'assistant', content: `${'A'.repeat(MAX_STORED_SNIPPET_CHARS + 2000)} message ${index}` },
    })).join('\n') + '\n');
    const service = new DaydiffService({ dbPath: ':memory:', clock: () => DEMO_NOW });
    createWorkProfile(service, root);
    const result = service.import('work', 'claude-code', join(root, 'claude'), { consent: true });
    expect(result.imported).toBe(1);
    expect(result.warnings.join(' ')).toMatch(/later snippets omitted/);
    const evidence = service.repo.listEvidence('work')[0]!;
    expect(evidence.metadata.parts).toHaveLength(MAX_STORED_PARTS_PER_THREAD);
    expect(evidence.metadata.parts?.every((part) => part.text.length <= MAX_STORED_SNIPPET_CHARS)).toBe(true);
    expect(evidence.metadata.omittedSnippets).toBe(3);
    expect(JSON.stringify(evidence.metadata).length).toBeLessThan(MAX_STORED_PARTS_PER_THREAD * MAX_STORED_SNIPPET_CHARS + 100_000);
    expect(file).toContain('giant.jsonl');
    service.close();
  });
});
