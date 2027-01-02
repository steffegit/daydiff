# Global Settings

Daydiff's settings live in a single dialog (`src/web/settings/SettingsDialog.tsx`) opened from the sidebar **Settings** button (or `Cmd/Ctrl+,`). The main review screen stays focused on the day's evidence and outputs.

## Sections

- **General & appearance** — theme (`dark`, `light`, `system`), language (`en`, `ro`), active-profile timezone.
- **Providers** — integrated `ProvidersSettings` panel (agent providers, local reader consent, review exclusions) plus saved provider defaults. Also supports a `providers` slot override.
- **Clients & projects** — integrated work-context manager (work mode, clients, projects, roles) plus profile summary and saved client defaults. Also supports a `clientsAndProjects` slot override.
- **Sources & imports** — source list, local discovery, preview/consent/import.
- **Policy** — active policy status, JSON file/editor import, remove.
- **Jira** — prepare worklog drafts for the day, approve them, mark them logged or discard them. The agent posts approved worklogs with its own Jira MCP server.
- **Retention & storage** — friendly disk usage, tidy/reclaim maintenance, retention cutoff preference/apply, rebuild, purge, encryption note.
- **Advanced & developer** — raw SQLite diagnostics, table/profile counts, persisted global settings JSON, app/schema info, restore appearance defaults.

Technical copy (parser versions, source paths, raw payloads, SQLite journal/WAL details) lives in collapsed `<details>` blocks or the Advanced section.

## Backend API

Migration `008_global_settings.sql` adds a singleton `global_settings` row. Profile tables are untouched, so profile isolation is preserved.

- `GET /api/settings` returns the persisted `GlobalSettings` document:
  `{ schemaVersion, locale, theme, timezone, retention: { cutoff }, providerDefaults, clientDefaults, updatedAt }`.
- `PATCH /api/settings` accepts a partial update of the same fields. Unknown fields, invalid locale/theme/timezone/cutoff, and secret-like keys or values are rejected with `400`.
  Secret key patterns include `secret`, `token`, `password`, `apiKey`, `authorization`, `cookie`, `credential`, `privateKey`, `accessKey`, `bearer` (recursively in `providerDefaults` / `clientDefaults`). Credentials must stay in env vars or the OS keychain.
- `PATCH /api/profile/:id` additionally accepts `timezone` (validated IANA name). Existing fields and behavior are unchanged.
- Language changes also patch the active profile's `locale`; theme is stored globally and mirrored to `localStorage` for immediate rendering.

## Integrating provider and client/project workspaces

The two extension sections are plain slots. Each slot receives:

```ts
interface SettingsSlotProps {
  settings: GlobalSettings;        // includes providerDefaults / clientDefaults
  updateSettings: (patch: GlobalSettingsPatch) => Promise<GlobalSettings>;
  profile: Profile;
  locale: Locale;
  state: ReviewState;
  onChanged: () => Promise<void>;
  onOpenManualImport?: () => void;
  onToast: (message: string) => void;
  onError: (message: string) => void;
}
```

Two ways to fill a slot:

1. Pass components to the dialog from `App.tsx`:

```tsx
<SettingsDialog
  ...
  slots={{
    providers: ProviderSettingsPanel,
    clientsAndProjects: ClientsProjectsSettingsPanel,
  }}
/>
```

2. Register from the owning workspace module (no dialog internals needed):

```ts
import { registerSettingsSlot } from './settings/index.js';

registerSettingsSlot('providers', ProviderSettingsPanel);
registerSettingsSlot('clientsAndProjects', ClientsProjectsSettingsPanel);
```

Persist non-secret defaults with `updateSettings({ providerDefaults: { ... } })` or `updateSettings({ clientDefaults: { ... } })`. Never send tokens/passwords; the backend rejects secret-like fields. Keep profile evidence in profile APIs, not in global defaults.

Styling is self-contained in `src/web/settings/settings.css` and relies only on the shared CSS variables (`--surface`, `--border`, `--accent`, etc.), so it can follow a foundation/theme overhaul without component rewrites.
