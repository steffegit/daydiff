import type { ComponentType, ReactNode, SVGProps } from 'react';
import type { ProviderIconKey } from '../contracts.js';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function Frame({ size = 20, children, ...props }: IconProps & { children: ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false" {...props}>
      {children}
    </svg>
  );
}

function ClaudeIcon(props: IconProps) {
  return (
    <Frame {...props}>
      <path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6 5.6 18.4" stroke="#D97757" strokeWidth="2" strokeLinecap="round" />
      <circle cx="12" cy="12" r="2.1" fill="#D97757" />
    </Frame>
  );
}

function CodexIcon(props: IconProps) {
  return (
    <Frame {...props}>
      <g stroke="#10A37F" strokeWidth="1.55" strokeLinejoin="round">
        <ellipse cx="12" cy="7" rx="2.5" ry="4.6" />
        <ellipse cx="12" cy="7" rx="2.5" ry="4.6" transform="rotate(60 12 12)" />
        <ellipse cx="12" cy="7" rx="2.5" ry="4.6" transform="rotate(120 12 12)" />
        <ellipse cx="12" cy="7" rx="2.5" ry="4.6" transform="rotate(180 12 12)" />
        <ellipse cx="12" cy="7" rx="2.5" ry="4.6" transform="rotate(240 12 12)" />
        <ellipse cx="12" cy="7" rx="2.5" ry="4.6" transform="rotate(300 12 12)" />
      </g>
      <circle cx="12" cy="12" r="1.4" fill="#10A37F" />
    </Frame>
  );
}

function T3CodeIcon(props: IconProps) {
  return (
    <Frame {...props}>
      <rect x="2" y="2" width="20" height="20" rx="5.5" fill="#2563EB" />
      <path d="M6.5 8h6M9.5 8v8.5" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
      <path d="M14 8h3.4l-2.2 3.9h1.2a2.3 2.3 0 1 1-2 3.4" stroke="#fff" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </Frame>
  );
}

function OpenCodeIcon(props: IconProps) {
  return (
    <Frame {...props}>
      <rect x="2" y="2" width="20" height="20" rx="5.5" fill="#18181B" />
      <path d="m9 8-3.5 4L9 16M15 8l3.5 4L15 16M13.4 6.5l-2.8 11" stroke="#E4E4E7" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </Frame>
  );
}

function CursorIcon(props: IconProps) {
  return (
    <Frame {...props}>
      <path d="M5 3.2 19.2 9.8l-6.3 1.9-2.8 6.5L5 3.2Z" fill="currentColor" />
      <path d="m10.1 11.7 2.7 5.5-2.7 2.2-1.1-6.3 1.1-1.4Z" fill="currentColor" opacity="0.45" />
    </Frame>
  );
}

function MuseIcon(props: IconProps) {
  return (
    <Frame {...props}>
      <rect x="2" y="2" width="20" height="20" rx="5.5" fill="#6D28D9" />
      <path d="M6.2 16.2V7.8L12 12.8l5.8-5v8.4" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="18.1" cy="6.3" r="1.3" fill="#FDE68A" />
    </Frame>
  );
}

function CopilotIcon(props: IconProps) {
  return (
    <Frame {...props}>
      <rect x="2" y="2" width="20" height="20" rx="5.5" fill="#6E40C9" />
      <rect x="5.4" y="8" width="13.2" height="8.2" rx="3.8" stroke="#fff" strokeWidth="1.65" />
      <circle cx="9.4" cy="12.1" r="1.25" fill="#fff" />
      <circle cx="14.6" cy="12.1" r="1.25" fill="#fff" />
      <path d="M12 4.8v3.2M9.2 18.6h5.6" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" />
    </Frame>
  );
}

function KiroIcon(props: IconProps) {
  return (
    <Frame {...props}>
      <path d="M5 18V11.2a7 7 0 0 1 14 0V18l-2.3-1.6-2.4 1.6-2.3-1.6-2.3 1.6-2.4-1.6L5 18Z" fill="#7C3AED" />
      <circle cx="9.3" cy="11.4" r="1.2" fill="#fff" />
      <circle cx="14.7" cy="11.4" r="1.2" fill="#fff" />
    </Frame>
  );
}

function AntigravityIcon(props: IconProps) {
  return (
    <Frame {...props}>
      <path d="M11.5 2.5c.65 5.2 2.9 7.45 8.1 8.1-5.2.65-7.45 2.9-8.1 8.1-.65-5.2-2.9-7.45-8.1-8.1 5.2-.65 7.45-2.9 8.1-8.1Z" fill="#4285F4" />
      <path d="M18.6 15.1c.25 2 .95 2.7 2.9 2.9-1.95.25-2.65.95-2.9 2.9-.25-1.95-.95-2.65-2.9-2.9 1.95-.2 2.65-.9 2.9-2.9Z" fill="#A78BFA" />
    </Frame>
  );
}

function GrokIcon(props: IconProps) {
  return (
    <Frame {...props}>
      <circle cx="12" cy="12" r="8.8" stroke="currentColor" strokeWidth="1.7" opacity="0.55" />
      <path d="M7.2 17.2 16.8 6.8" stroke="currentColor" strokeWidth="2.7" strokeLinecap="round" />
      <path d="M15.4 4.6h3.9l-2.8 3.2" fill="currentColor" />
    </Frame>
  );
}

function PiIcon(props: IconProps) {
  return (
    <Frame {...props}>
      <circle cx="12" cy="12" r="9.5" fill="#FFF7ED" stroke="#F97316" strokeWidth="1.5" />
      <path d="M6.5 8.8h11M9.4 8.8v8M14.8 8.8c0 5.1-.3 8-2 8" stroke="#EA580C" strokeWidth="2" strokeLinecap="round" />
    </Frame>
  );
}

function GenericProviderIcon(props: IconProps) {
  return (
    <Frame {...props}>
      <rect x="3" y="3" width="18" height="18" rx="5" stroke="currentColor" strokeWidth="1.7" />
      <circle cx="12" cy="12" r="2.4" fill="currentColor" />
      <path d="M12 6.5v2M12 15.5v2M6.5 12h2M15.5 12h2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </Frame>
  );
}

const ICONS: Record<ProviderIconKey, ComponentType<IconProps>> = {
  'claude-code': ClaudeIcon,
  codex: CodexIcon,
  't3-code': T3CodeIcon,
  opencode: OpenCodeIcon,
  cursor: CursorIcon,
  muse: MuseIcon,
  'github-copilot': CopilotIcon,
  kiro: KiroIcon,
  antigravity: AntigravityIcon,
  grok: GrokIcon,
  pi: PiIcon,
};

export function ProviderIcon({ providerId, size = 20, ...props }: IconProps & { providerId: ProviderIconKey }) {
  const Icon = ICONS[providerId] ?? GenericProviderIcon;
  return <Icon size={size} {...props} />;
}
