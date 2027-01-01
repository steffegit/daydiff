export type McpHost = 'generic' | 'claude-code' | 'claude-desktop' | 'codex' | 'opencode' | 't3-code';

export const MCP_HOST_ALIASES: Record<string, McpHost> = {
  generic: 'generic',
  mcp: 'generic',
  claude: 'claude-code',
  'claude-code': 'claude-code',
  'claude-desktop': 'claude-desktop',
  codex: 'codex',
  opencode: 'opencode',
  t3: 't3-code',
  't3-code': 't3-code',
};

export const MCP_HOSTS: McpHost[] = ['generic', 'claude-code', 'claude-desktop', 'codex', 'opencode', 't3-code'];

export interface McpHostConfigOptions {
  host?: string;
  command?: string;
  args?: string[];
}

export interface McpHostConfig {
  host: McpHost;
  fileName: string;
  content: string;
}

export function normalizeMcpHost(value?: string): McpHost {
  const key = (value ?? 'generic').trim().toLowerCase();
  const host = MCP_HOST_ALIASES[key];
  if (!host) throw new Error(`Unsupported MCP host: ${value}. Supported hosts: ${MCP_HOSTS.join(', ')}`);
  return host;
}

function defaultConfigFileName(host: McpHost): string {
  if (host === 'opencode') return 'opencode.json';
  if (host === 'codex') return 'codex.toml';
  if (host === 'generic') return 'mcp.json';
  return '.mcp.json';
}

function tomlString(value: string): string {
  return JSON.stringify(value);
}

export function buildMcpHostConfig(options: McpHostConfigOptions = {}): McpHostConfig {
  const host = normalizeMcpHost(options.host);
  const command = options.command?.trim() || 'daydiff';
  const args = options.args && options.args.length > 0 ? options.args : ['mcp'];
  let content: string;
  if (host === 'codex') {
    content = `[mcp_servers.daydiff]\ncommand = ${tomlString(command)}\nargs = [${args.map(tomlString).join(', ')}]\n`;
  } else if (host === 'opencode') {
    content = `${JSON.stringify({
      $schema: 'https://opencode.ai/config.json',
      mcp: {
        daydiff: {
          type: 'local',
          command: [command, ...args],
          enabled: true,
        },
      },
    }, null, 2)}\n`;
  } else {
    content = `${JSON.stringify({
      mcpServers: {
        daydiff: { command, args },
      },
    }, null, 2)}\n`;
  }
  return { host, fileName: defaultConfigFileName(host), content };
}
