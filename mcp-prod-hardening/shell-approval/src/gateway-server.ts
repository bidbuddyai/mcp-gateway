import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { WebSocketServer, type WebSocket } from 'ws';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { routeRequest, type MachineRecord, type UserRecord } from './gateway/gatewayRouter.js';

type ConnectedMachine = MachineRecord & { socket: WebSocket; pending: Map<string, { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: NodeJS.Timeout }> };
function readJson<T>(file: string, fallback: T): T { try { return JSON.parse(fs.readFileSync(file, 'utf8')) as T; } catch { return fallback; } }
const rootDir = process.env.MCP_INSTALL_DIR ? path.resolve(process.env.MCP_INSTALL_DIR) : process.cwd();
const appConfig = readJson<{ mode?: string; hubPort?: number; hubHost?: string }>(path.join(rootDir, 'config/app.config.json'), { mode: 'gateway', hubPort: 37373, hubHost: '127.0.0.1' });
const machinesFile = path.join(rootDir, 'config/machines.json');
const usersFile = path.join(rootDir, 'config/users.json');
const connectedMachines = new Map<string, ConnectedMachine>();
function configuredMachines(): MachineRecord[] { return readJson<{ machines: MachineRecord[] }>(machinesFile, { machines: [] }).machines; }
function machines(): MachineRecord[] {
  const configured = configuredMachines();
  const merged = new Map(configured.map((m) => [m.machineId, m]));
  for (const [id, machine] of connectedMachines) merged.set(id, { ...merged.get(id), ...machine, status: 'connected', lastSeen: new Date().toISOString() });
  return [...merged.values()];
}
function users(): UserRecord[] { return readJson<{ users: UserRecord[] }>(usersFile, { users: [] }).users; }
function policySummary(machineId: string) {
  const machine = machines().find((m) => m.machineId === machineId);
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
  const machine = machines().find((m) => m.machineId === machineId);
  if (!machine) throw new Error(`unknown machineId: ${machineId}`);
  return { content: [{ type: 'text', text: JSON.stringify({ machineId, status: machine.status, lastSeen: machine.lastSeen ?? null }) }] };
});
server.registerTool('machines__get_capabilities', { description: 'Get Machine Node capabilities by machineId.', inputSchema: z.object({ machineId: z.string().min(1) }) }, async ({ machineId }: { machineId: string }) => {
  const machine = machines().find((m) => m.machineId === machineId);
  if (!machine) throw new Error(`unknown machineId: ${machineId}`);
  return { content: [{ type: 'text', text: JSON.stringify({ machineId, capabilities: machine.capabilities ?? [] }) }] };
});
server.registerTool('machines__get_policy_summary', { description: 'Get local Policy Engine summary for a Machine Node.', inputSchema: z.object({ machineId: z.string().min(1) }) }, async ({ machineId }: { machineId: string }) => ({ content: [{ type: 'text', text: JSON.stringify(policySummary(machineId)) }] }));
server.registerTool('machines__ping', { description: 'Ping a Machine Node registration.', inputSchema: z.object({ machineId: z.string().min(1) }) }, async ({ machineId }: { machineId: string }) => {
  const machine = machines().find((m) => m.machineId === machineId);
  if (!machine) throw new Error(`unknown machineId: ${machineId}`);
  return { content: [{ type: 'text', text: JSON.stringify({ ok: machine.status === 'connected' || machine.status === 'local-generated', machineId, status: machine.status }) }] };
});

function resultContent(result: unknown) { return { content: [{ type: 'text' as const, text: typeof result === 'string' ? result : JSON.stringify(result) }] }; }
async function forwardGatewayTool(toolName: string, args: Record<string, unknown>, timeoutMs?: number) {
  const machineId = String(args.machineId || '');
  const routed = routeRequest(appConfig.mode || 'gateway', machines(), users(), { userId: 'default', machineId, toolName, arguments: args });
  const result = await forwardTool(routed.machine.machineId, toolName, args, timeoutMs);
  return resultContent(result);
}
server.registerTool('filesystem__read_file', { description: 'Gateway-routed read_file. Requires machineId and forwards to the connected Machine Node.', inputSchema: z.object({ machineId: z.string().min(1), path: z.string().min(1), encoding: z.string().optional() }) }, async (args: { machineId: string; path: string; encoding?: string }) => forwardGatewayTool('filesystem__read_file', args as unknown as Record<string, unknown>));
server.registerTool('filesystem__write_file', { description: 'Gateway-routed write_file. Requires machineId and forwards to the connected Machine Node.', inputSchema: z.object({ machineId: z.string().min(1), path: z.string().min(1), content: z.string(), overwrite: z.boolean().optional(), confirmOverwrite: z.boolean().optional() }) }, async (args: any) => forwardGatewayTool('filesystem__write_file', args));
server.registerTool('filesystem__update_file', { description: 'Gateway-routed update_file. Requires machineId and forwards to the connected Machine Node.', inputSchema: z.object({ machineId: z.string().min(1), path: z.string().min(1), content: z.string().optional(), search: z.string().optional(), replace: z.string().optional(), confirmOverwrite: z.boolean().optional() }) }, async (args: any) => forwardGatewayTool('filesystem__update_file', args));
server.registerTool('filesystem__list_files', { description: 'Gateway-routed list_files. Requires machineId and forwards to the connected Machine Node.', inputSchema: z.object({ machineId: z.string().min(1), path: z.string().min(1), recursive: z.boolean().optional(), depth: z.number().int().optional() }) }, async (args: any) => forwardGatewayTool('filesystem__list_files', args));
server.registerTool('filesystem__delete_file', { description: 'Gateway-routed delete_file. Requires machineId and confirmDelete.', inputSchema: z.object({ machineId: z.string().min(1), path: z.string().min(1), confirmDelete: z.boolean().optional() }) }, async (args: any) => forwardGatewayTool('filesystem__delete_file', args));
server.registerTool('filesystem__delete_directory', { description: 'Gateway-routed delete_directory. Requires machineId and confirmDelete.', inputSchema: z.object({ machineId: z.string().min(1), path: z.string().min(1), confirmDelete: z.boolean().optional() }) }, async (args: any) => forwardGatewayTool('filesystem__delete_directory', args));
server.registerTool('filesystem__create_directory', { description: 'Gateway-routed create_directory. Requires machineId.', inputSchema: z.object({ machineId: z.string().min(1), path: z.string().min(1), recursive: z.boolean().optional() }) }, async (args: any) => forwardGatewayTool('filesystem__create_directory', args));
server.registerTool('filesystem__move_path', { description: 'Gateway-routed move_path. Requires machineId.', inputSchema: z.object({ machineId: z.string().min(1), from: z.string().optional(), to: z.string().optional(), source: z.string().optional(), destination: z.string().optional(), overwrite: z.boolean().optional(), confirmOverwrite: z.boolean().optional() }) }, async (args: any) => forwardGatewayTool('filesystem__move_path', args));
server.registerTool('filesystem__copy_path', { description: 'Gateway-routed copy_path. Requires machineId.', inputSchema: z.object({ machineId: z.string().min(1), from: z.string().optional(), to: z.string().optional(), source: z.string().optional(), destination: z.string().optional(), overwrite: z.boolean().optional(), confirmOverwrite: z.boolean().optional() }) }, async (args: any) => forwardGatewayTool('filesystem__copy_path', args));
server.registerTool('shell__get_platform_info', { description: 'Gateway-routed platform info. Requires machineId.', inputSchema: z.object({ machineId: z.string().min(1) }) }, async (args: any) => forwardGatewayTool('shell__get_platform_info', args));
server.registerTool('shell__get_pending_commands', { description: 'Gateway-routed shell approval queue listing. Requires machineId.', inputSchema: z.object({ machineId: z.string().min(1) }) }, async (args: any) => forwardGatewayTool('shell__get_pending_commands', args));
server.registerTool('shell__execute_command', { description: 'Gateway-routed conservative shell execution. Requires machineId; Machine Node approves or queues non-safe commands.', inputSchema: z.object({ machineId: z.string().min(1), command: z.string().min(1), workingDirectory: z.string().optional(), timeout: z.number().int().optional() }) }, async (args: any) => forwardGatewayTool('shell__execute_command', args, Math.min(Math.max((typeof args.timeout === 'number' ? args.timeout : 5000) + 5000, 10000), 45000)));
server.registerTool('shell__approve_command', { description: 'Gateway-routed shell approval action. Requires machineId and commandId.', inputSchema: z.object({ machineId: z.string().min(1), commandId: z.string().min(1) }) }, async (args: any) => forwardGatewayTool('shell__approve_command', args, 45000));
server.registerTool('shell__deny_command', { description: 'Gateway-routed shell denial action. Requires machineId and commandId.', inputSchema: z.object({ machineId: z.string().min(1), commandId: z.string().min(1), reason: z.string().optional() }) }, async (args: any) => forwardGatewayTool('shell__deny_command', args));
async function readBody(req: http.IncomingMessage): Promise<unknown> { const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)); return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : undefined; }
const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: () => randomUUID() });
await server.connect(transport);
const httpServer = http.createServer(async (req, res) => { if (!req.url?.startsWith('/mcp')) { res.statusCode = 404; res.end('Not Found'); return; } try { await transport.handleRequest(req, res, req.method === 'POST' ? await readBody(req) : undefined); } catch (error) { res.statusCode = 500; res.end(error instanceof Error ? error.message : String(error)); } });
const wss = new WebSocketServer({ noServer: true });
httpServer.on('upgrade', (req, socket, head) => {
  if (!req.url?.startsWith('/node-connector')) { socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});
wss.on('connection', (ws) => {
  let machineId = '';
  const pending = new Map<string, { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: NodeJS.Timeout }>();
  ws.on('message', (raw) => {
    let message: any;
    try { message = JSON.parse(String(raw)); } catch { return; }
    if (message.type === 'enroll') {
      machineId = String(message.machineId || '');
      if (!machineId) { ws.close(1008, 'machineId required'); return; }
      connectedMachines.set(machineId, { machineId, displayName: message.displayName, os: message.os, hostname: message.hostname, status: 'connected', capabilities: message.capabilities || ['filesystem'], policyFile: 'config/access-policy.json', lastSeen: new Date().toISOString(), allowedUsers: ['default'], socket: ws, pending });
      ws.send(JSON.stringify({ type: 'enrolled', machineId }));
      return;
    }
    if (message.type === 'tool_result') {
      const p = pending.get(message.requestId);
      if (!p) return;
      clearTimeout(p.timer);
      pending.delete(message.requestId);
      message.ok ? p.resolve(message.result) : p.reject(new Error(message.error || 'Machine Node tool failed'));
    }
  });
  ws.on('close', () => { if (machineId) connectedMachines.delete(machineId); for (const p of pending.values()) { clearTimeout(p.timer); p.reject(new Error('Machine Node disconnected')); } });
});
const port = Number(process.env.MCP_GATEWAY_PORT || appConfig.hubPort || 37373);
const host = process.env.MCP_GATEWAY_HOST || appConfig.hubHost || '127.0.0.1';
httpServer.listen(port, host, () => console.log(`Gateway Streamable HTTP MCP listening on http://${host}:${port}/mcp; Node Connector ws://${host}:${port}/node-connector`));
