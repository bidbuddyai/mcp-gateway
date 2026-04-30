import WebSocket from 'ws';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { executeMachineNodeTool } from './machineNodeOperations.js';
function env(name, fallback = '') { return process.env[name] ?? fallback; }
function readJson(file, fallback) { try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
}
catch {
    return fallback;
} }
const rootDir = path.resolve(env('MCP_INSTALL_DIR', process.cwd()));
const app = readJson(path.join(rootDir, 'config/app.config.json'), {});
const machineId = env('MCP_MACHINE_ID', app.machineId || os.hostname().toLowerCase().replace(/[^a-z0-9_-]+/g, '-'));
const displayName = env('MCP_MACHINE_DISPLAY_NAME', app.machineDisplayName || os.hostname());
const gatewayUrl = env('MCP_GATEWAY_URL', 'ws://127.0.0.1:37473/node-connector');
const token = env('MCP_ENROLLMENT_TOKEN', '');
const ws = new WebSocket(gatewayUrl, { headers: token ? { Authorization: `Bearer ${token}` } : undefined });
function send(message) { ws.send(JSON.stringify(message)); }
ws.on('open', () => {
    send({ type: 'enroll', machineId, displayName, os: process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'macos' : 'linux', hostname: os.hostname(), capabilities: ['filesystem'], policySummary: { policyFile: 'config/access-policy.json' } });
});
ws.on('message', async (raw) => {
    let message;
    try {
        message = JSON.parse(String(raw));
    }
    catch {
        return;
    }
    if (message.type !== 'tool_request')
        return;
    try {
        const result = await executeMachineNodeTool(message.toolName, message.arguments || {});
        send({ type: 'tool_result', requestId: message.requestId, ok: true, result });
    }
    catch (error) {
        send({ type: 'tool_result', requestId: message.requestId, ok: false, error: error instanceof Error ? error.message : String(error) });
    }
});
ws.on('close', () => process.exit(0));
ws.on('error', (error) => { console.error(error); process.exit(1); });
//# sourceMappingURL=machine-node.js.map