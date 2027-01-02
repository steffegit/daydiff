import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { DaydiffService } from '../app/service.js';
import { errorCode } from '../agent/errors.js';
import { AGENT_INSTRUCTIONS, AGENT_TOOLS, createToolContext } from '../agent/tools.js';
import type { JiraService } from '../integrations/jira-service.js';

export interface McpServerOptions {
  service: DaydiffService;
  profileId?: string;
  jira?: JiraService;
}

type ToolResult = {
  content: Array<{ type: 'text'; text: string }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
};

function ok(value: Record<string, unknown>): ToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }], structuredContent: value };
}

function fail(code: string, message: string): ToolResult {
  const value = { error: { code, message } };
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }], structuredContent: value, isError: true };
}

/** Serves the shared agent tools (src/agent/tools.ts) over MCP. `daydiff agent` serves the same list on the command line. */
export function createDaydiffMcpServer(options: McpServerOptions): McpServer {
  const context = createToolContext({ service: options.service, ...(options.jira ? { jira: options.jira } : {}), ...(options.profileId ? { profileId: options.profileId } : {}), caller: 'mcp-agent' });
  const server = new McpServer({ name: 'daydiff', version: '0.2.0' }, { instructions: AGENT_INSTRUCTIONS });

  for (const tool of AGENT_TOOLS) {
    server.registerTool(tool.name, {
      title: tool.title,
      description: tool.description,
      inputSchema: tool.input,
      annotations: tool.readOnly
        ? { readOnlyHint: true, openWorldHint: false }
        : { readOnlyHint: false, destructiveHint: false, ...(tool.idempotent ? { idempotentHint: true } : {}), openWorldHint: false },
    }, (input: Record<string, unknown>) => Promise.resolve()
      .then(() => ok(tool.run(context, input as never)))
      .catch((error: unknown) => {
        const mapped = errorCode(error);
        return fail(mapped.code, mapped.message);
      }));
  }

  return server;
}
