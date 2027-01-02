import {
  SCHEMA_VERSION,
  type AppPreferences,
  type GlobalSettings,
  type GlobalSettingsPatch,
  type Locale,
  type RetentionPreferences,
  type ThemePreference,
} from '../contracts.js';
import { assertInstant } from '../util/time.js';

export const DEFAULT_GLOBAL_SETTINGS: GlobalSettings = {
  schemaVersion: SCHEMA_VERSION,
  locale: 'en',
  theme: 'dark',
  timezone: null,
  retention: { cutoff: null },
  providerDefaults: {},
  clientDefaults: {},
  preferences: { usualDayMinutes: 480, financeEnabled: false, shortcutsEnabled: true, suggestionsEnabled: false, timesheetName: '', timesheetEmail: '', aiAgent: '' },
  updatedAt: '',
};

function normalizePreferences(value: unknown, current: AppPreferences): AppPreferences {
  if (!isPlainObject(value)) throw new Error('preferences must be an object');
  const next = { ...current };
  for (const [key, item] of Object.entries(value)) {
    if (key === 'usualDayMinutes') {
      if (typeof item !== 'number' || !Number.isInteger(item) || item < 60 || item > 960) throw new Error('preferences.usualDayMinutes must be a whole number of minutes between 60 and 960');
      next.usualDayMinutes = item;
    } else if (key === 'financeEnabled' || key === 'shortcutsEnabled' || key === 'suggestionsEnabled') {
      if (typeof item !== 'boolean') throw new Error(`preferences.${key} must be true or false`);
      next[key] = item;
    } else if (key === 'timesheetName' || key === 'timesheetEmail') {
      if (typeof item !== 'string' || item.length > 200) throw new Error(`preferences.${key} must be text of at most 200 characters`);
      const trimmed = item.trim();
      if (key === 'timesheetEmail' && trimmed && !/^[^\s@]+@[^\s@]+$/.test(trimmed)) throw new Error('preferences.timesheetEmail must be an email address');
      next[key] = trimmed;
    } else if (key === 'aiAgent') {
      if (item !== '' && item !== 'claude-code' && item !== 'codex') throw new Error('preferences.aiAgent must be claude-code, codex or empty');
      next.aiAgent = item;
    } else {
      throw new Error(`Unknown preference: ${key}`);
    }
  }
  return next;
}

const LOCALES: readonly Locale[] = ['en', 'ro'];
const THEMES: readonly ThemePreference[] = ['dark', 'light', 'system'];
const SECRET_KEY_PATTERN = /(secret|token|password|passwd|api[_-]?key|apikey|authorization|cookie|credential|private[_-]?key|access[_-]?key|bearer)/i;
const SECRET_VALUE_PATTERN = /\b(?:sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9]{12,}|xox[baprs]-[A-Za-z0-9-]{10,}|Bearer\s+[A-Za-z0-9._-]{12,})\b/i;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_DEFAULTS_BYTES = 64 * 1024;
const MAX_DEPTH = 8;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function assertNonSecretJson(value: unknown, path: string, depth = 0): unknown {
  if (depth > MAX_DEPTH) throw new Error(`${path} is nested too deeply`);
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    if (typeof value === 'string' && SECRET_VALUE_PATTERN.test(value)) {
      throw new Error(`Secrets cannot be stored in settings (${path})`);
    }
    return value;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`${path} must be a finite number`);
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item, index) => assertNonSecretJson(item, `${path}[${index}]`, depth + 1));
  }
  if (!isPlainObject(value)) throw new Error(`${path} must contain only JSON values`);
  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (FORBIDDEN_KEYS.has(key)) throw new Error(`${path}.${key} is not allowed`);
    if (SECRET_KEY_PATTERN.test(key)) throw new Error(`Secrets cannot be stored in settings (${path}.${key})`);
    result[key] = assertNonSecretJson(item, `${path}.${key}`, depth + 1);
  }
  return result;
}

function assertDefaultsObject(value: unknown, name: string): Record<string, unknown> {
  if (!isPlainObject(value)) throw new Error(`${name} must be a JSON object`);
  const clean = assertNonSecretJson(value, name) as Record<string, unknown>;
  const bytes = new TextEncoder().encode(JSON.stringify(clean)).length;
  if (bytes > MAX_DEFAULTS_BYTES) throw new Error(`${name} is too large`);
  return clean;
}

export function isValidTimezone(timezone: string): boolean {
  if (!timezone || timezone.length > 100 || /[\r\n\t]/.test(timezone)) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format(new Date(0));
    return true;
  } catch {
    return false;
  }
}

function normalizeLocale(value: unknown): Locale {
  if (value === 'en' || value === 'ro') return value;
  throw new Error('locale must be "en" or "ro"');
}

function normalizeTheme(value: unknown): ThemePreference {
  if (value === 'dark' || value === 'light' || value === 'system') return value;
  throw new Error('theme must be "dark", "light" or "system"');
}

function normalizeTimezone(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string' || !isValidTimezone(value.trim())) {
    throw new Error(`Invalid timezone: ${String(value)}`);
  }
  return value.trim();
}

function normalizeRetention(value: unknown, current: RetentionPreferences): RetentionPreferences {
  if (!isPlainObject(value)) throw new Error('retention must be an object');
  const allowed = new Set(['cutoff']);
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) throw new Error(`Unknown retention preference: ${key}`);
  }
  let cutoff = current.cutoff;
  if ('cutoff' in value) {
    if (value.cutoff === null || value.cutoff === '') cutoff = null;
    else if (typeof value.cutoff === 'string') cutoff = assertInstant(value.cutoff);
    else throw new Error('retention.cutoff must be an ISO timestamp or null');
  }
  return { cutoff };
}

/** Validates a partial settings update and returns the complete next settings document. */
export function applyGlobalSettingsPatch(current: GlobalSettings, patch: unknown, now: string): GlobalSettings {
  if (!isPlainObject(patch)) throw new Error('Settings update must be a JSON object');
  const allowed = new Set(['locale', 'theme', 'timezone', 'retention', 'providerDefaults', 'clientDefaults', 'preferences']);
  for (const key of Object.keys(patch)) {
    if (!allowed.has(key)) throw new Error(`Unknown setting: ${key}`);
  }
  const next: GlobalSettings = {
    schemaVersion: SCHEMA_VERSION,
    locale: 'locale' in patch ? normalizeLocale(patch.locale) : current.locale,
    theme: 'theme' in patch ? normalizeTheme(patch.theme) : current.theme,
    timezone: 'timezone' in patch ? normalizeTimezone(patch.timezone) : current.timezone,
    retention: 'retention' in patch ? normalizeRetention(patch.retention, current.retention) : { ...current.retention },
    providerDefaults: 'providerDefaults' in patch
      ? assertDefaultsObject(patch.providerDefaults, 'providerDefaults')
      : { ...current.providerDefaults },
    clientDefaults: 'clientDefaults' in patch
      ? assertDefaultsObject(patch.clientDefaults, 'clientDefaults')
      : { ...current.clientDefaults },
    preferences: 'preferences' in patch ? normalizePreferences(patch.preferences, current.preferences) : { ...current.preferences },
    updatedAt: now,
  };
  return next;
}

/** Rehydrates persisted JSON columns, falling back safely if an old row is incomplete. */
export function hydrateGlobalSettings(input: {
  locale?: unknown;
  theme?: unknown;
  timezone?: unknown;
  retention?: unknown;
  providerDefaults?: unknown;
  clientDefaults?: unknown;
  preferences?: unknown;
  updatedAt?: unknown;
}): GlobalSettings {
  let locale: Locale = DEFAULT_GLOBAL_SETTINGS.locale;
  let theme: ThemePreference = DEFAULT_GLOBAL_SETTINGS.theme;
  let timezone: string | null = DEFAULT_GLOBAL_SETTINGS.timezone;
  let retention: RetentionPreferences = { ...DEFAULT_GLOBAL_SETTINGS.retention };
  let providerDefaults: Record<string, unknown> = {};
  let clientDefaults: Record<string, unknown> = {};
  let preferences: AppPreferences = { ...DEFAULT_GLOBAL_SETTINGS.preferences };
  try {
    const parsed = typeof input.preferences === 'string' ? JSON.parse(input.preferences) as unknown : input.preferences;
    if (isPlainObject(parsed)) {
      // Keep each valid preference; ignore unknown or broken ones from older or newer versions.
      for (const [key, value] of Object.entries(parsed)) {
        try { preferences = normalizePreferences({ [key]: value }, preferences); } catch { /* keep default */ }
      }
    }
  } catch { /* keep default */ }
  try { locale = normalizeLocale(input.locale); } catch { /* keep default */ }
  try { theme = normalizeTheme(input.theme); } catch { /* keep default */ }
  try { timezone = normalizeTimezone(input.timezone); } catch { /* keep default */ }
  try {
    const parsed = typeof input.retention === 'string' ? JSON.parse(input.retention) as unknown : input.retention;
    retention = normalizeRetention(parsed, retention);
  } catch { /* keep default */ }
  try {
    const parsed = typeof input.providerDefaults === 'string' ? JSON.parse(input.providerDefaults) as unknown : input.providerDefaults;
    if (isPlainObject(parsed)) providerDefaults = assertDefaultsObject(parsed, 'providerDefaults');
  } catch { /* keep default */ }
  try {
    const parsed = typeof input.clientDefaults === 'string' ? JSON.parse(input.clientDefaults) as unknown : input.clientDefaults;
    if (isPlainObject(parsed)) clientDefaults = assertDefaultsObject(parsed, 'clientDefaults');
  } catch { /* keep default */ }
  return {
    schemaVersion: SCHEMA_VERSION,
    locale,
    theme,
    timezone,
    retention,
    providerDefaults,
    clientDefaults,
    preferences,
    updatedAt: typeof input.updatedAt === 'string' ? input.updatedAt : '',
  };
}

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

export function isThemePreference(value: unknown): value is ThemePreference {
  return typeof value === 'string' && (THEMES as readonly string[]).includes(value);
}

export type { GlobalSettingsPatch };
