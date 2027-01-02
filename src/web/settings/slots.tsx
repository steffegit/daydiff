import type { ComponentType } from 'react';
import type { GlobalSettings, GlobalSettingsPatch, Locale, Profile, ReviewState } from '../../contracts.js';

export type SettingsSlotId = 'providers' | 'clientsAndProjects';

export interface SettingsSlotProps {
  settings: GlobalSettings;
  updateSettings: (patch: GlobalSettingsPatch) => Promise<GlobalSettings>;
  profile: Profile;
  locale: Locale;
  state: ReviewState;
  onChanged: () => Promise<void>;
  onOpenManualImport?: () => void;
  onToast: (message: string) => void;
  onError: (message: string) => void;
}

export type SettingsSlots = Partial<Record<SettingsSlotId, ComponentType<SettingsSlotProps>>>;

const slotRegistry: Partial<Record<SettingsSlotId, ComponentType<SettingsSlotProps>>> = {};

/**
 * Optional registration hook so provider/client workspaces can install their
 * settings panel without editing the SettingsPage internals. Passing `slots`
 * to the settings page still takes precedence.
 */
export function registerSettingsSlot(id: SettingsSlotId, component: ComponentType<SettingsSlotProps>): void {
  slotRegistry[id] = component;
}

export function getSettingsSlot(id: SettingsSlotId): ComponentType<SettingsSlotProps> | undefined {
  return slotRegistry[id];
}

export function resolveSettingsSlot(
  id: SettingsSlotId,
  slots?: SettingsSlots,
): ComponentType<SettingsSlotProps> | undefined {
  return slots?.[id] ?? getSettingsSlot(id);
}
