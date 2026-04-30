import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { WebSocketServer, type WebSocket } from 'ws';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { appendGatewayAuditEntry, makeGatewayAuditEntry } from './gateway/gatewayAudit.js';
import {
  assertEnrollmentMachineAllowed,
  authenticateClientRequest,
  authenticateEnrollmentRequest,
  readGatewayConfig,
  resolveGatewayPath,
  requireClientUserId,
  type GatewayClientPrincipal,
  type GatewayEnrollmentPrincipal,
} from './gateway/gatewayAuth.js';
import { loadMachineRegistry, markMachineStatus, upsertMachineRecord, type MachineRegistryFile } from './gateway/machineRegistry.js';
import { routeRequest, type MachineRecord, type UserRecord } from './gateway/gatewayRouter.js';

type PendingRequest = { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: NodeJS.Timeout };
type ConnectedMachine = MachineRecord & { socket: WebSocket; pending: Map<string, PendingRequest>; tokenId?: string };

function readJson<T>(file: string, fallback: T): T {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) as T; } catch { return fallback; }
}

function writeJson(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function env(name: string, fallback = ''): string {
  return process.env[name] ?? fallback;
}

const rootDir = process.env.MCP_INSTALL_DIR ? path.resolve(process.env.MCP_INSTALL_DIR) : process.cwd();
const appConfig = readJson<{ mode?: string; hubPort?: number; hubHost?: string }>(path.join(rootDir, 'config/app.config.json'), { mode: 'gateway', hubPort: 37373, hubHost: '127.0.0.1' });
const gatewayConfig = readGatewayConfig(rootDir);
const machinesFile = resolveGatewayPath(rootDir, gatewayConfig.machineRegistryPath, 'config/machines.json');
const usersFile = path.join(rootDir, 'config/users.json');
const auditLogPath = resolveGatewayPath(rootDir, gatewayConfig.auditLogPath, 'logs/gateway-audit.jsonl');
const connectedMachines = new Map<string, ConnectedMachine>();

function configuredMachines(): MachineRecord[] {
  return loadMachineRegistry(machinesFile);
}

function persistMachineRegistry(machines: MachineRecord[]): void {
  writeJson(machinesFile, { machines });
}

function publicMachineRecord(machine: MachineRecord | ConnectedMachine): MachineRecord {
  const { socket: _socket, pending: _pending, tokenId: _tokenId, ...safeMachine } = machine as ConnectedMachine;
  return safeMachine;
}

function machines(): MachineRecord[] {
  const configured = configuredMachines();
  const merged = new Map(configured.map((machine) => [machine.machineId, machine]));
  for (const [machineId, machine] of connectedMachines) {
    merged.set(machineId, publicMachineRecord({
      ...merged.get(machineId),
      ...machine,
      status: machine.status,
      lastSeen: new Date().toISOString(),
    } as ConnectedMachine));
  }
  return [...merged.values()];
}

function users(): UserRecord[] {
  return readJson<{ users: UserRecord[] }>(usersFile, { users: [] }).users;
}

function recordAudit(event: string, outcome: 'ok' | 'denied' | 'error', details: Record<string, unknown>): void {
  appendGatewayAuditEntry(auditLogPath, makeGatewayAuditEntry({ event, outcome, userId: typeof details.userId === 'string' ? details.userId : undefined, machineId: typeof details.machineId === 'string' ? details.machineId : undefined, tokenId: typeof details.tokenId === 'string' ? details.tokenId : undefined, toolName: typeof details.toolName === 'string' ? details.toolName : undefined, requestId: typeof details.requestId === 'string' ? details.requestId : undefined, details }));
}

function policySummary(machineId: string) {
  const machine = machines().find((entry) => entry.machineId === machineId);
  if (!machine) throw new Error(`unknown machineId: ${machineId}`);
  const policyFile = path.resolve(rootDir, machine.policyFile || 'config/access-policy.json');
  const policy = readJson<any>(policyFile, {});
  return { machineId, allowedPathCount: policy.filesystem?.allowedPaths?.length ?? 0, deniedPathCount: policy.filesystem?.deniedPaths?.length ?? 0, deniedGlobCount: policy.filesystem?.deniedGlobs?.length ?? 0, shellDefaultSecurityLevel: policy.shell?.defaultSecurityLevel ?? 'unknown' };
}

function forwardTool(machineId: string, toolName: string, args: Record<string, unknown>, timeoutMs = 10000): Promise<unknown> {
  const machine = connectedMachines.get(machineId);
  if (!machine || machine.socket.readyState !== machine.socket.OPEN) throw new Error(`machineId is not connected: ${machineId}`);
  const requestId = randomUUID();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { machine.pending.delete(requestId); reject(new Error(`Machine Node request timed out: ${machineId}`)); }, timeoutMs);
    machine.pending.set(requestId, { resolve, reject, timer });
    machine.socket.send(JSON.stringify({ type: 'tool_request', requestId, machineId, toolName, arguments: args, timeout: timeoutMs }));
  });
}

const server = new McpServer({ name: 'mcp-gateway', version: '0.1.0' });

server.registerTool('machines__list', { description: 'List machines in the Machine Registry.', inputSchema: z.object({}) }, async () => ({ content: [{ type: 'text', text: JSON.stringify({ machines: machines() }) }] }));
server.registerTool('machines__get_status', { description: 'Get status for a Machine Node by machineId.', inputSchema: z.object({ machineId: z.string().min(1) }) }, async ({ machineId }: { machineId: string }) => {
  const machine = machines().find((entry) => entry.machineId === machineId);
  if (!machine) throw new Error(`unknown machineId: ${machineId}`);
  return { content: [{ type: 'text', text: JSON.stringify({ machineId, status: machine.status, lastSeen: machine.lastSeen ?? null }) }] };
});
server.registerTool('machines__get_capabilities', { description: 'Get Machine Node capabilities by machineId.', inputSchema: z.object({ machineId: z.string().min(1) }) }, async ({ machineId }: { machineId: string }) => {
  const machine = machines().find((entry) => entry.machineId === machineId);
  if (!machine) throw new Error(`unknown machineId: ${machineId}`);
  return { content: [{ type: 'text', text: JSON.stringify({ machineId, capabilities: machine.capabilities ?? [] }) }] };
});
server.registerTool('machines__get_policy_summary', { description: 'Get local Policy Engine summary for a Machine Node.', inputSchema: z.object({ machineId: z.string().min(1) }) }, async ({ machineId }: { machineId: string }) => ({ content: [{ type: 'text', text: JSON.stringify(policySummary(machineId)) }] }));
server.registerTool('machines__ping', { description: 'Ping a Machine Node registration.', inputSchema: z.object({ machineId: z.string().min(1) }) }, async ({ machineId }: { machineId: string }) => {
  const machine = machines().find((entry) => entry.machineId === machineId);
  if (!machine) throw new Error(`unknown machineId: ${machineId}`);
  return { content: [{ type: 'text', text: JSON.stringify({ ok: machine.status === 'connected' || machine.status === 'local-generated', machineId, status: machine.status }) }] };
});

function resultContent(result: unknown) { return { content: [{ type: 'text' as const, text: typeof result === 'string' ? result : JSON.stringify(result) }] }; }

async function forwardGatewayTool(userId: string, toolName: string, args: Record<string, unknown>) {
  const machineId = String(args.machineId || '');
  try {
    const routed = routeRequest(appConfig.mode || 'gateway', machines(), users(), { userId, machineId, toolName, arguments: args });
    recordAudit('tool_request', 'ok', { userId: routed.userId, machineId: routed.machine.machineId, toolName, arguments: args });
    const result = await forwardTool(routed.machine.machineId, toolName, args);
    return resultContent(result);
  } catch (error) {
    recordAudit('tool_request', 'denied', { userId, machineId, toolName, arguments: args, error: error instanceof Error ? error.message : String(error) });
    throw error;
  }
}

server.registerTool('filesystem__read_file', { description: 'Gateway-routed read_file. Requires machineId and forwards to the connected Machine Node.', inputSchema: z.object({ machineId: z.string().min(1), path: z.string().min(1), encoding: z.string().optional() }) }, async (args: { machineId: string; path: string; encoding?: string }, extra) => forwardGatewayTool(requireClientUserId(extra.authInfo), 'filesystem__read_file', args as unknown as Record<string, unknown>));
server.registerTool('filesystem__write_file', { description: 'Gateway-routed write_file. Requires machineId and forwards to the connected Machine Node.', inputSchema: z.object({ machineId: z.string().min(1), path: z.string().min(1), content: z.string(), overwrite: z.boolean().optional(), confirmOverwrite: z.boolean().optional() }) }, async (args: any, extra) => forwardGatewayTool(requireClientUserId(extra.authInfo), 'filesystem__write_file', args));
server.registerTool('filesystem__update_file', { description: 'Gateway-routed update_file. Requires machineId and forwards to the connected Machine Node.', inputSchema: z.object({ machineId: z.string().min(1), path: z.string().min(1), content: z.string().optional(), search: z.string().optional(), replace: z.string().optional(), confirmOverwrite: z.boolean().optional() }) }, async (args: any, extra) => forwardGatewayTool(requireClientUserId(extra.authInfo), 'filesystem__update_file', args));
server.registerTool('filesystem__list_files', { description: 'Gateway-routed list_files. Requires machineId and forwards to the connected Machine Node.', inputSchema: z.object({ machineId: z.string().min(1), path: z.string().min(1), recursive: z.boolean().optional(), depth: z.number().int().optional() }) }, async (args: any, extra) => forwardGatewayTool(requireClientUserId(extra.authInfo), 'filesystem__list_files', args));
server.registerTool('filesystem__delete_file', { description: 'Gateway-routed delete_file. Requires machineId and confirmDelete.', inputSchema: z.object({ machineId: z.string().min(1), path: z.string().min(1), confirmDelete: z.boolean().optional() }) }, async (args: any, extra) => forwardGatewayTool(requireClientUserId(extra.authInfo), 'filesystem__delete_file', args));
server.registerTool('filesystem__delete_directory', { description: 'Gateway-routed delete_directory. Requires machineId and confirmDelete.', inputSchema: z.object({ machineId: z.string().min(1), path: z.string().min(1), confirmDelete: z.boolean().optional() }) }, async (args: any, extra) => forwardGatewayTool(requireClientUserId(extra.authInfo), 'filesystem__delete_directory', args));
server.registerTool('filesystem__create_directory', { description: 'Gateway-routed create_directory. Requires machineId.', inputSchema: z.object({ machineId: z.string().min(1), path: z.string().min(1), recursive: z.boolean().optional() }) }, async (args: any, extra) => forwardGatewayTool(requireClientUserId(extra.authInfo), 'filesystem__create_directory', args));
server.registerTool('filesystem__move_path', { description: 'Gateway-routed move_path. Requires machineId.', inputSchema: z.object({ machineId: z.string().min(1), from: z.string().optional(), to: z.string().optional(), source: z.string().optional(), destination: z.string().optional(), overwrite: z.boolean().optional(), confirmOverwrite: z.boolean().optional() }) }, async (args: any, extra) => forwardGatewayTool(requireClientUserId(extra.authInfo), 'filesystem__move_path', args));
server.registerTool('filesystem__copy_path', { description: 'Gateway-routed copy_path. Requires machineId.', inputSchema: z.object({ machineId: z.string().min(1), from: z.string().optional(), to: z.string().optional(), source: z.string().optional(), destination: z.string().optional(), overwrite: z.boolean().optional(), confirmOverwrite: z.boolean().optional() }) }, async (args: any, extra) => forwardGatewayTool(requireClientUserId(extra.authInfo), 'filesystem__copy_path', args));
server.registerTool('shell__get_platform_info', { description: 'Gateway-routed platform info. Requires machineId.', inputSchema: z.object({ machineId: z.string().min(1) }) }, async (args: any, extra) => forwardGatewayTool(requireClientUserId(extra.authInfo), 'shell__get_platform_info', args));
server.registerTool('shell__execute_command', { description: 'Gateway-routed conservative shell execution. Requires machineId; Machine Node allows only safeCommands.', inputSchema: z.object({ machineId: z.string().min(1), command: z.string().min(1), workingDirectory: z.string().optional(), timeout: z.number().int().optional() }) }, async (args: any, extra) => forwardGatewayTool(requireClientUserId(extra.authInfo), 'shell__execute_command', args));

async function readBody(req: http.IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : undefined;
}

const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: () => randomUUID() });
await server.connect(transport);

const httpServer = http.createServer(async (req, res) => {
  if (!req.url?.startsWith('/mcp')) { res.statusCode = 404; res.end('Not Found'); return; }
  try {
    const principal = authenticateClientRequest(req.headers, gatewayConfig);
    (req as http.IncomingMessage & { auth?: unknown }).auth = principal.authInfo;
    recordAudit('mcp_request', 'ok', { userId: principal.userId, tokenId: principal.tokenId, method: req.method, url: req.url });
    await transport.handleRequest(req, res, req.method === 'POST' ? await readBody(req) : undefined);
  } catch (error) {
    recordAudit('mcp_request', 'denied', { method: req.method, url: req.url, error: error instanceof Error ? error.message : String(error) });
    res.statusCode = 401;
    res.end(error instanceof Error ? error.message : String(error));
  }
});

const wss = new WebSocketServer({ noServer: true });
httpServer.on('upgrade', (req, socket, head) => {
  if (!req.url?.startsWith('/node-connector')) { socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

wss.on('connection', (ws, req) => {
  let machineId = '';
  const pending = new Map<string, PendingRequest>();
  let enrollment: GatewayEnrollmentPrincipal | undefined;
  try {
    enrollment = authenticateEnrollmentRequest(req.headers, gatewayConfig);
    (req as http.IncomingMessage & { auth?: unknown }).auth = enrollment.authInfo;
    recordAudit('node_connector_auth', 'ok', { tokenId: enrollment.tokenId, url: req.url });
  } catch (error) {
    recordAudit('node_connector_auth', 'denied', { url: req.url, error: error instanceof Error ? error.message : String(error) });
    ws.close(1008, 'enrollment token required');
    return;
  }

  ws.on('message', (raw) => {
    let message: any;
    try { message = JSON.parse(String(raw)); } catch { return; }
    if (message.type === 'enroll') {
      machineId = String(message.machineId || '').trim();
      if (!machineId) { ws.close(1008, 'machineId required'); return; }
      assertEnrollmentMachineAllowed(enrollment!, machineId);
      const stored = upsertMachineRecord(machinesFile, {
        machineId,
        displayName: String(message.displayName || machineId),
        os: String(message.os || ''),
        hostname: String(message.hostname || ''),
        status: 'connected',
        capabilities: Array.isArray(message.capabilities) ? message.capabilities.map((value: unknown) => String(value)) : ['filesystem'],
        policyFile: 'config/access-policy.json',
        lastSeen: new Date().toISOString(),
        allowedUsers: Array.isArray(message.allowedUsers) && message.allowedUsers.length ? message.allowedUsers.map((value: unknown) => String(value)) : enrollment?.allowedUsers.length ? enrollment.allowedUsers : ['default'],
        enrollmentTokenId: enrollment?.tokenId,
        registeredAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      connectedMachines.set(machineId, { ...stored, socket: ws, pending, tokenId: enrollment.tokenId });
      recordAudit('machine_enroll', 'ok', { machineId, tokenId: enrollment.tokenId, displayName: stored.displayName, hostname: stored.hostname, os: stored.os });
      ws.send(JSON.stringify({ type: 'enrolled', machineId }));
      return;
    }
    if (message.type === 'tool_result') {
      const p = pending.get(message.requestId);
      if (!p) return;
      clearTimeout(p.timer);
      pending.delete(message.requestId);
      if (message.ok) {
        p.resolve(message.result);
        recordAudit('tool_result', 'ok', { machineId, requestId: message.requestId, toolName: message.toolName });
      } else {
        const errorMessage = message.error || 'Machine Node tool failed';
        p.reject(new Error(errorMessage));
        recordAudit('tool_result', 'error', { machineId, requestId: message.requestId, toolName: message.toolName, error: errorMessage });
      }
    }
  });

  ws.on('close', () => {
    if (machineId) {
      connectedMachines.delete(machineId);
      markMachineStatus(machinesFile, machineId, 'disconnected', { machineId, lastSeen: new Date().toISOString(), updatedAt: new Date().toISOString() });
      recordAudit('machine_disconnect', 'ok', { machineId, tokenId: enrollment?.tokenId });
    }
    for (const p of pending.values()) { clearTimeout(p.timer); p.reject(new Error('Machine Node disconnected')); }
  });
});

const port = Number(process.env.MCP_GATEWAY_PORT || appConfig.hubPort || 37373);
const host = process.env.MCP_GATEWAY_HOST || appConfig.hubHost || '127.0.0.1';
httpServer.listen(port, host, () => console.log(`Gateway Streamable HTTP MCP listening on http://${host}:${port}/mcp; Node Connector ws://${host}:${port}/node-connector`));
