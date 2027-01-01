import type { TranslationKey, TFunction } from '../i18n.js';

export type SettingsSectionId =
  | 'general'
  | 'providers'
  | 'clients'
  | 'sources'
  | 'policy'
  | 'jira'
  | 'retention'
  | 'advanced';

export type SettingsGroupId = 'personal' | 'workspace' | 'data' | 'system';

export interface SettingsSectionDefinition {
  id: SettingsSectionId;
  group: SettingsGroupId;
  labelKey: TranslationKey;
  descriptionKey: TranslationKey;
  keywords: string[];
}

export interface SettingsGroupDefinition {
  id: SettingsGroupId;
  labelKey: TranslationKey;
}

export const SETTINGS_GROUPS: readonly SettingsGroupDefinition[] = [
  { id: 'personal', labelKey: 'settings.group.personal' },
  { id: 'workspace', labelKey: 'settings.group.workspace' },
  { id: 'data', labelKey: 'settings.group.data' },
  { id: 'system', labelKey: 'settings.group.system' },
];

export const SETTINGS_SECTIONS: readonly SettingsSectionDefinition[] = [
  {
    id: 'general', group: 'personal',
    labelKey: 'settings.nav.general', descriptionKey: 'settings.desc.general',
    keywords: ['theme', 'dark', 'light', 'system', 'language', 'english', 'romanian', 'locale', 'timezone', 'time zone', 'appearance', 'temă', 'limbă', 'fus orar', 'aspect'],
  },
  {
    id: 'providers', group: 'personal',
    labelKey: 'settings.nav.providers', descriptionKey: 'settings.desc.providers',
    keywords: ['provider', 'providers', 'assistant', 'claude', 'codex', 'ai', 'connect', 'furnizor', 'furnizori', 'asistent', 'conectare'],
  },
  {
    id: 'clients', group: 'personal',
    labelKey: 'settings.nav.clients', descriptionKey: 'settings.desc.clients',
    keywords: ['client', 'clients', 'project', 'projects', 'boundary', 'defaults', 'work context', 'client', 'proiect', 'proiecte', 'limită', 'implicite'],
  },
  {
    id: 'sources', group: 'workspace',
    labelKey: 'settings.nav.sources', descriptionKey: 'settings.desc.sources',
    keywords: ['source', 'sources', 'import', 'imports', 'csv', 'markdown', 'note', 'notes', 'git', 'claude code', 'codex', 'folder', 'file', 'surse', 'import', 'fișier', 'folder'],
  },
  {
    id: 'policy', group: 'workspace',
    labelKey: 'settings.nav.policy', descriptionKey: 'settings.desc.policy',
    keywords: ['policy', 'policies', 'rules', 'classification', 'allocation', 'json', 'politică', 'politici', 'reguli', 'clasificare'],
  },
  {
    id: 'jira', group: 'workspace',
    labelKey: 'settings.nav.jira', descriptionKey: 'settings.desc.jira',
    keywords: ['jira', 'worklog', 'delivery', 'submit', 'draft', 'approve', 'reconcile', 'pontaj', 'livrare', 'trimitere', 'ciornă'],
  },
  {
    id: 'retention', group: 'data',
    labelKey: 'settings.nav.retention', descriptionKey: 'settings.desc.retention',
    keywords: ['retention', 'storage', 'database', 'sqlite', 'cleanup', 'delete', 'purge', 'rebuild', 'vacuum', 'disk', 'space', 'retenție', 'stocare', 'bază de date', 'curățare', 'ștergere', 'spațiu'],
  },
  {
    id: 'advanced', group: 'system',
    labelKey: 'settings.nav.advanced', descriptionKey: 'settings.desc.advanced',
    keywords: ['advanced', 'developer', 'diagnostics', 'debug', 'raw', 'json', 'database', 'sqlite', 'storage', 'technical', 'avansat', 'dezvoltator', 'diagnostic', 'tehnic'],
  },
];

function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function filterSettingsSections(
  query: string,
  t: TFunction,
  sections: readonly SettingsSectionDefinition[] = SETTINGS_SECTIONS,
): SettingsSectionDefinition[] {
  const tokens = normalizeSearchText(query).split(' ').filter(Boolean);
  if (tokens.length === 0) return [...sections];
  return sections.filter((section) => {
    const haystack = normalizeSearchText([
      t(section.labelKey),
      t(section.descriptionKey),
      ...section.keywords,
    ].join(' '));
    return tokens.every((token) => haystack.includes(token));
  });
}

export function nextSettingsSectionId(
  current: SettingsSectionId,
  key: string,
  sections: readonly SettingsSectionDefinition[] = SETTINGS_SECTIONS,
): SettingsSectionId | null {
  if (sections.length === 0) return null;
  const index = sections.findIndex((section) => section.id === current);
  let next: number | null = null;
  if (key === 'ArrowDown') next = Math.min(index + 1, sections.length - 1);
  else if (key === 'ArrowUp') next = Math.max(index - 1, 0);
  else if (key === 'Home') next = 0;
  else if (key === 'End') next = sections.length - 1;
  if (next === null) return null;
  return sections[Math.max(0, next)]?.id ?? null;
}

export function sectionGroup(
  section: SettingsSectionDefinition,
  sections: readonly SettingsSectionDefinition[] = SETTINGS_SECTIONS,
): SettingsSectionDefinition[] {
  return sections.filter((item) => item.group === section.group);
}

export function timezoneOptions(current: string): string[] {
  let supported: string[] = [];
  try {
    const intl = Intl as typeof Intl & { supportedValuesOf?: (key: string) => string[] };
    supported = typeof intl.supportedValuesOf === 'function' ? intl.supportedValuesOf('timeZone') : [];
  } catch {
    supported = [];
  }
  const fallback = ['UTC', 'Europe/Bucharest', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Los_Angeles', 'Asia/Tokyo'];
  return [...new Set([current, ...supported, ...fallback].filter(Boolean))].sort((a, b) => a.localeCompare(b));
}
