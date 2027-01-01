import type { PolicyDocument, PolicyProject, PolicyRule } from '../contracts.js';
import { assertWorkDate } from '../util/time.js';

function stringField(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) throw new Error(`Policy field ${field} must be a non-empty string`);
  return value;
}

export function validatePolicy(input: unknown): PolicyDocument {
  if (!input || typeof input !== 'object') throw new Error('Policy must be a JSON object');
  const value = input as Record<string, unknown>;
  if (value.schemaVersion !== '1.0') throw new Error('Policy schemaVersion must be "1.0"');
  const version = stringField(value.version, 'version');
  const entity = stringField(value.entity, 'entity');
  const reportingBasis = stringField(value.reportingBasis, 'reportingBasis');
  const effectiveFrom = assertWorkDate(stringField(value.effectiveFrom, 'effectiveFrom'));
  const effectiveTo = value.effectiveTo === undefined ? undefined : assertWorkDate(stringField(value.effectiveTo, 'effectiveTo'));
  if (effectiveTo && effectiveTo < effectiveFrom) throw new Error('Policy effectiveTo must not precede effectiveFrom');
  const reviewer = stringField(value.reviewer, 'reviewer');
  const sourceReference = stringField(value.sourceReference, 'sourceReference');
  if (!Array.isArray(value.projects) || !Array.isArray(value.rules)) throw new Error('Policy projects and rules must be arrays');
  const projects: PolicyProject[] = value.projects.map((item, index) => {
    if (!item || typeof item !== 'object') throw new Error(`projects[${index}] must be an object`);
    const project = item as Record<string, unknown>;
    if (project.hourlyCostRate !== undefined && (typeof project.hourlyCostRate !== 'string' || !/^\d+(?:\.\d+)?$/.test(project.hourlyCostRate))) {
      throw new Error(`projects[${index}].hourlyCostRate must be a non-negative decimal string`);
    }
    return {
      name: stringField(project.name, `projects[${index}].name`),
      entity: stringField(project.entity, `projects[${index}].entity`),
      costCenter: stringField(project.costCenter, `projects[${index}].costCenter`),
      budgetCategory: stringField(project.budgetCategory, `projects[${index}].budgetCategory`),
      phase: typeof project.phase === 'string' ? project.phase : undefined,
      hourlyCostRate: typeof project.hourlyCostRate === 'string' ? project.hourlyCostRate : undefined,
      currency: typeof project.currency === 'string' ? project.currency : undefined,
    };
  });
  const rules: PolicyRule[] = value.rules.map((item, index) => {
    if (!item || typeof item !== 'object') throw new Error(`rules[${index}] must be an object`);
    const rule = item as Record<string, unknown>;
    const suggestion = rule.suggestion;
    if (suggestion !== undefined && !['CAPEX_CANDIDATE', 'OPEX_CANDIDATE'].includes(String(suggestion))) {
      throw new Error(`rules[${index}].suggestion is not an allowed candidate treatment`);
    }
    const from = rule.from === undefined ? undefined : assertWorkDate(stringField(rule.from, `rules[${index}].from`));
    const to = rule.to === undefined ? undefined : assertWorkDate(stringField(rule.to, `rules[${index}].to`));
    if (from && to && to < from) throw new Error(`rules[${index}] has an inverted date window`);
    if (rule.exclude !== true && suggestion === undefined) throw new Error(`rules[${index}] needs a suggestion or exclude=true`);
    if (typeof rule.rationale !== 'string' || !rule.rationale.trim()) throw new Error(`rules[${index}].rationale is required`);
    return {
      project: stringField(rule.project, `rules[${index}].project`),
      phase: typeof rule.phase === 'string' ? rule.phase : undefined,
      workType: typeof rule.workType === 'string' ? rule.workType : undefined,
      activityPattern: typeof rule.activityPattern === 'string' ? rule.activityPattern : undefined,
      costCenter: typeof rule.costCenter === 'string' ? rule.costCenter : undefined,
      budgetCategory: typeof rule.budgetCategory === 'string' ? rule.budgetCategory : undefined,
      suggestion: suggestion as PolicyRule['suggestion'],
      exclude: rule.exclude === true,
      from, to, rationale: rule.rationale,
    };
  });
  return { schemaVersion: '1.0', version, entity, reportingBasis, effectiveFrom, effectiveTo, reviewer, sourceReference, projects, rules };
}
