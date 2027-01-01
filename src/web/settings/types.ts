import type {
  GlobalSettings,
  GlobalSettingsPatch,
  Locale,
  ReviewState,
  ThemePreference,
} from '../../contracts.js';

export interface SettingsSectionProps {
  state: ReviewState;
  settings: GlobalSettings;
  theme: ThemePreference;
  updateSettings: (patch: GlobalSettingsPatch) => Promise<GlobalSettings>;
  onLocaleChange: (locale: Locale) => void;
  onThemeChange: (theme: ThemePreference) => void;
  onTimezoneChange: (timezone: string) => Promise<void>;
  onChanged: () => Promise<void>;
  onPurged: () => Promise<void>;
  onOpenManualImport: () => void;
  onClose: () => void;
  onError: (message: string) => void;
  onToast: (message: string) => void;
}
