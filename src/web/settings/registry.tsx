import {
  Building2, Database, FolderInput, Palette, Plug, ShieldCheck, Ticket, Wrench, type LucideIcon,
} from 'lucide-react';
import type { ComponentType } from 'react';
import type { TranslationKey } from '../i18n.js';
import { AdvancedSection } from './sections/AdvancedSection.js';
import { ClientsSection } from './sections/ClientsSection.js';
import { GeneralSection } from './sections/GeneralSection.js';
import { JiraSection } from './sections/JiraSection.js';
import { PolicySection } from './sections/PolicySection.js';
import { ProvidersSection } from './sections/ProvidersSection.js';
import { SourcesSection } from './sections/SourcesSection.js';
import { StorageSection } from './sections/StorageSection.js';
import type { SettingsSectionProps } from './types.js';

export type SettingsGroup = 'workspace' | 'integrations' | 'system';

export interface SettingsSectionDef {
  id: string;
  labelKey: TranslationKey;
  icon: LucideIcon;
  group: SettingsGroup;
  component: ComponentType<SettingsSectionProps>;
  /** Shown only while this optional feature is on. */
  requires?: 'finance';
}

/**
 * Modular settings registry. Other workspace modules (for example provider or
 * client integrations) can call `registerSettingsSection` to add a section, or
 * replace a section's component in place. Sections are rendered as vertical
 * Radix tabs inside `SettingsPage`.
 */
const sections: SettingsSectionDef[] = [
  { id: 'general', labelKey: 'settings.section.general', icon: Palette, group: 'workspace', component: GeneralSection },
  { id: 'sources', labelKey: 'settings.section.sources', icon: FolderInput, group: 'workspace', component: SourcesSection },
  { id: 'clients', labelKey: 'settings.section.clients', icon: Building2, group: 'workspace', component: ClientsSection },
  { id: 'policy', labelKey: 'settings.section.policy', icon: ShieldCheck, group: 'workspace', component: PolicySection, requires: 'finance' },
  { id: 'providers', labelKey: 'settings.section.providers', icon: Plug, group: 'integrations', component: ProvidersSection },
  { id: 'jira', labelKey: 'settings.section.jira', icon: Ticket, group: 'integrations', component: JiraSection },
  { id: 'storage', labelKey: 'settings.section.storage', icon: Database, group: 'system', component: StorageSection },
  { id: 'advanced', labelKey: 'settings.section.advanced', icon: Wrench, group: 'system', component: AdvancedSection },
];

export function registerSettingsSection(definition: SettingsSectionDef): void {
  const index = sections.findIndex((section) => section.id === definition.id);
  if (index >= 0) sections[index] = definition;
  else sections.push(definition);
}

export function getSettingsSections(): SettingsSectionDef[] {
  return [...sections];
}
