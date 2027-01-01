import { createHash, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createDaydiffMcpServer, type McpServerOptions } from './server.js';
import { sessionToken } from '../util/id.js';

export interface McpHttpOptions extends McpServerOptions {
  port?: number;
  host?: string;
  token?: string;
  allowedHosts?: string[];
  allowNonLoopback?: boolean;
}

export interface RunningMcpHttpServer {
  url: string;
  port: number;
  token: string;
  close(): Promise<void>;
}

function tokenMatches(provided: string, expected: string): boolean {
  const left = createHash('sha256').update(provided).digest();
  const right = createHash('sha256').update(expected).digest();
  return timingSafeEqual(left, right);
}

function hostnameOf(value: string): string | null {
  try { return new URL(value.includes('://') ? value : `http://${value}`).hostname.toLowerCase(); }
  catch { return null; }
}

async function readBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = chunk as Buffer;
    size += buffer.length;
    if (size > 1024 * 1024) throw new Error('Request body exceeds 1 MiB');
    chunks.push(buffer);
  }
  if (chunks.length === 0) return undefined;
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
}

export async function startMcpHttpServer(options: McpHttpOptions): Promise<RunningMcpHttpServer> {
  const host = options.host ?? '127.0.0.1';
  const loopback = ['127.0.0.1', 'localhost', '::1'].includes(host);
  if (!loopback && !options.allowNonLoopback) {
    throw new Error('Refusing to bind MCP HTTP beyond loopback without explicit allowNonLoopback=true');
  }
  const token = options.token ?? sessionToken();
  const allowedHosts = new Set(['127.0.0.1', 'localhost', '::1', '[::1]', ...(options.allowedHosts ?? []).map((value) => value.toLowerCase())]);
  let boundPort = options.port ?? 0;

  const handler = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cache-Control', 'no-store');
    const url = new URL(request.url ?? '/', `http://127.0.0.1:${boundPort}`);
    if (request.method === 'GET' && url.pathname === '/health') {
      const body = JSON.stringify({ ok: true, service: 'daydiff-mcp', transport: 'streamable-http' });
      response.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) });
      response.end(body);
      return;
    }
    const hostname = hostnameOf(request.headers.host ?? '');
    if (!hostname || !allowedHosts.has(hostname)) {
      const body = JSON.stringify({ error: 'Host header is not allowed' });
      response.writeHead(403, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) });
      response.end(body);
      return;
    }
    const origin = request.headers.origin;
    if (origin) {
      const originHost = hostnameOf(origin);
      if (!originHost || !allowedHosts.has(originHost)) {
        const body = JSON.stringify({ error: 'Origin is not allowed' });
        response.writeHead(403, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) });
        response.end(body);
        return;
      }
    }
    if (url.pathname !== '/mcp') {
      response.writeHead(404, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ error: 'Not found' }));
      return;
    }
    const authorization = request.headers.authorization ?? '';
    const match = /^Bearer\s+(.+)$/i.exec(authorization);
    if (!match || !tokenMatches(match[1] ?? '', token)) {
      response.writeHead(401, { 'Content-Type': 'application/json', 'WWW-Authenticate': 'Bearer realm="daydiff-mcp"' });
      response.end(JSON.stringify({ error: 'Bearer token is required' }));
      return;
    }
    if (request.method !== 'POST') {
      response.writeHead(405, { 'Content-Type': 'application/json', Allow: 'POST' });
      response.end(JSON.stringify({ error: 'Use POST /mcp with the Streamable HTTP transport' }));
      return;
    }
    let body: unknown;
    try { body = await readBody(request); }
    catch {
      response.writeHead(400, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }));
      return;
    }
    const server = createDaydiffMcpServer(options);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    let cleaned = false;
    const cleanup = (): void => {
      if (cleaned) return;
      cleaned = true;
      void transport.close().catch(() => undefined);
      void server.close().catch(() => undefined);
    };
    response.on('close', cleanup);
    try {
      await server.connect(transport);
      await transport.handleRequest(request, response, body);
    } catch (error) {
      cleanup();
      if (!response.headersSent) {
        response.writeHead(500, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32603, message: error instanceof Error ? error.message : 'MCP request failed' } }));
      } else if (!response.writableEnded) response.end();
    }
  };

  const server: Server = createServer((request, response) => { void handler(request, response); });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port ?? 0, host, () => resolve());
  });
  boundPort = (server.address() as AddressInfo).port;
  const displayHost = host === '::1' ? '[::1]' : host;
  return {
    url: `http://${displayHost}:${boundPort}/mcp`, port: boundPort, token,
    close: () => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())),
  };
}
