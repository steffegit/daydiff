import type { ReactNode } from 'react';

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function SettingsCard({
  title, description, children, tone = 'default', className = '',
}: {
  title?: string;
  description?: string;
  children: ReactNode;
  tone?: 'default' | 'danger' | 'info';
  className?: string;
}) {
  return (
    <section className={`settings-card settings-card-${tone} ${className}`.trim()}>
      {(title || description) && (
        <header className="settings-card-head">
          {title && <h3>{title}</h3>}
          {description && <p className="settings-card-desc">{description}</p>}
        </header>
      )}
      {children}
    </section>
  );
}

export function SettingsDetails({
  summary, children, open = false,
}: {
  summary: string;
  children: ReactNode;
  open?: boolean;
}) {
  return (
    <details className="settings-details" open={open}>
      <summary>{summary}</summary>
      <div className="settings-details-body">{children}</div>
    </details>
  );
}

export function SettingsNotice({
  tone = 'info', title, children,
}: {
  tone?: 'info' | 'success' | 'warning' | 'danger';
  title?: string;
  children?: ReactNode;
}) {
  return (
    <div className={`settings-notice settings-notice-${tone}`} role={tone === 'danger' ? 'alert' : 'status'}>
      {title && <strong>{title}</strong>}
      {children && <div>{children}</div>}
    </div>
  );
}

export function SettingsKeyValue({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="settings-kv">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

export function SettingsDefaultsView({ value, empty }: { value: Record<string, unknown>; empty: string }) {
  const entries = Object.entries(value);
  if (entries.length === 0) return <p className="settings-muted">{empty}</p>;
  return (
    <dl className="settings-defaults">
      {entries.map(([key, item]) => (
        <div key={key}>
          <dt>{key}</dt>
          <dd><code>{typeof item === 'string' ? item : JSON.stringify(item)}</code></dd>
        </div>
      ))}
    </dl>
  );
}
