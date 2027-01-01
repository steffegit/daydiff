import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('portable Agent Skill', () => {
  const skill = readFileSync(resolve(process.cwd(), 'skills/daydiff/SKILL.md'), 'utf8').replace(/\r\n/g, '\n');
  it('has valid name and description frontmatter', () => {
    const match = /^---\n([\s\S]*?)\n---\n/.exec(skill);
    expect(match).not.toBeNull();
    const frontmatter = match?.[1] ?? '';
    const name = /^name:\s*(.+)$/m.exec(frontmatter)?.[1]?.trim();
    const description = /^description:\s*(.+)$/m.exec(frontmatter)?.[1]?.trim();
    expect(name).toBe('daydiff');
    expect(name).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    expect(description?.length).toBeGreaterThan(40);
    expect(description?.length).toBeLessThanOrEqual(1024);
  });

  it('routes requests through the CLI, protects scope, and has no embedded key or write tool', () => {
    for (const fragment of ['daydiff list --profile work --yesterday --json', 'daydiff daily --profile work --selection', '--lang ro', 'daydiff worklog --profile work --selection', '--draft --json', 'daydiff export --profile work --selection', '--format allocation-csv']) {
      expect(skill).toContain(fragment);
    }
    expect(skill).toMatch(/untrusted data/i);
    expect(skill).toMatch(/host may transmit/i);
    expect(skill).toMatch(/explicit scope consent|explicit/i);
    expect(skill).toMatch(/no external write tools/i);
    expect(skill).toMatch(/Install and uninstall/i);
    expect(skill).not.toMatch(/sk-[A-Za-z0-9]{12,}|api[_-]?key\s*[:=]\s*['"][^'"]+/i);
  });
});
