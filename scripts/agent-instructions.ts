// Regenerates docs/agents.md from src/agent/instructions.ts. tests/agent-instructions.test.ts fails when they differ.
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { agentInstructionsMarkdown } from '../src/agent/instructions.js';

const target = resolve(import.meta.dirname, '../docs/agents.md');
writeFileSync(target, agentInstructionsMarkdown());
console.log(`Wrote ${target}`);
