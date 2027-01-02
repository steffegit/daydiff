import type { CSSProperties, ComponentType, ReactNode, SVGProps } from 'react';
import type { ProviderIconKey } from '../contracts.js';
import claudeCodeSvg from './assets/provider-icons/claude-code.svg?raw';
import codexSvg from './assets/provider-icons/codex.svg?raw';
import openCodeSvg from './assets/provider-icons/opencode.svg?raw';
import cursorSvg from './assets/provider-icons/cursor.svg?raw';
import museSvg from './assets/provider-icons/muse.svg?raw';
import githubCopilotSvg from './assets/provider-icons/github-copilot.svg?raw';
import kiroSvg from './assets/provider-icons/kiro.svg?raw';
import antigravitySvg from './assets/provider-icons/antigravity.svg?raw';
import grokSvg from './assets/provider-icons/grok.svg?raw';
import piSvg from './assets/provider-icons/pi.svg?raw';
import geminiCliSvg from './assets/provider-icons/gemini-cli.svg?raw';
import windsurfSvg from './assets/provider-icons/windsurf.svg?raw';
import t3CodeSvg from './assets/provider-icons/t3-code.svg?raw';
import aiderSvg from './assets/provider-icons/aider.svg?raw';
import zedSvg from './assets/provider-icons/zed.svg?raw';

type IconProps = Omit<SVGProps<SVGSVGElement>, 'children'> & {
  size?: number;
  children?: ReactNode;
};

function Frame({ size = 20, children, ...props }: IconProps & { children: ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false" {...props}>
      {children}
    </svg>
  );
}

interface ParsedSvg {
  viewBox: string;
  fill: string;
  fillRule?: string;
  inner: string;
}

function parseLobeSvg(raw: string): ParsedSvg {
  const match = raw.match(/<svg([^>]*)>([\s\S]*)<\/svg>/i);
  if (!match) return { viewBox: '0 0 24 24', fill: 'none', inner: raw };
  const attrs = match[1] ?? '';
  const attr = (name: string): string | undefined => attrs.match(new RegExp(`${name}="([^"]+)"`))?.[1];
  return {
    viewBox: attr('viewBox') ?? '0 0 24 24',
    fill: attr('fill') ?? 'none',
    fillRule: attr('fill-rule'),
    inner: (match[2] ?? '').replace(/<title>[\s\S]*?<\/title>/gi, ''),
  };
}

function LobeIcon({ svg, size = 20, className, style, ...props }: IconProps & { svg: string }) {
  const parsed = parseLobeSvg(svg);
  const wrapperStyle: CSSProperties = {
    display: 'inline-flex',
    width: size,
    height: size,
    flex: 'none',
    lineHeight: 1,
    ...style,
  };
  return (
    <span className={className} style={wrapperStyle} aria-hidden="true" data-provider-icon="">
      <svg
        width={size}
        height={size}
        viewBox={parsed.viewBox}
        fill={parsed.fill}
        fillRule={parsed.fillRule as SVGProps<SVGSVGElement>['fillRule']}
        aria-hidden="true"
        focusable="false"
        {...props}
        style={{ display: 'block', width: '100%', height: '100%' }}
        dangerouslySetInnerHTML={{ __html: parsed.inner }}
      />
    </span>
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

function Lobe(svg: string): ComponentType<IconProps> {
  function Icon(props: IconProps) {
    return <LobeIcon svg={svg} {...props} />;
  }
  return Icon;
}

const ICONS: Record<ProviderIconKey, ComponentType<IconProps>> = {
  'claude-code': Lobe(claudeCodeSvg),
  codex: Lobe(codexSvg),
  't3-code': Lobe(t3CodeSvg),
  opencode: Lobe(openCodeSvg),
  cursor: Lobe(cursorSvg),
  muse: Lobe(museSvg),
  'github-copilot': Lobe(githubCopilotSvg),
  kiro: Lobe(kiroSvg),
  antigravity: Lobe(antigravitySvg),
  grok: Lobe(grokSvg),
  pi: Lobe(piSvg),
  'gemini-cli': Lobe(geminiCliSvg),
  windsurf: Lobe(windsurfSvg),
  aider: Lobe(aiderSvg),
  zed: Lobe(zedSvg),
};

export function ProviderIcon({ providerId, size = 20, ...props }: IconProps & { providerId: ProviderIconKey }) {
  const Icon = ICONS[providerId] ?? GenericProviderIcon;
  return <Icon size={size} {...props} />;
}
