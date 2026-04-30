#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

set -a
# shellcheck disable=SC1091
source .env
set +a

node --input-type=module <<'NODE'
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const workspace = path.resolve(process.env.MCP_WORKSPACE);
const configPath = path.resolve('config/mcp-servers.json');
const hubBin = path.resolve('node_modules/.bin/mcp-hub');
const fsServer = path.resolve('dist/policy-filesystem-server.js');

for (const required of [hubBin, fsServer, configPath]) {
  if (!fs.existsSync(required)) throw new Error(`missing required artifact: ${required}`);
}
fs.mkdirSync(workspace, { recursive: true });
const probeFile = path.join(workspace, `smoke-${Date.now()}.txt`);
fs.writeFileSync(probeFile, 'smoke-ok', 'utf8');

const child = spawn('node', [fsServer], {
  cwd: process.cwd(),
  env: {
    ...process.env,
    MCP_INSTALL_DIR: path.resolve(process.env.MCP_INSTALL_DIR),
    MCP_WORKSPACE: workspace,
    FS_BASE_DIRECTORY: workspace,
    ACCESS_POLICY_FILE: path.resolve(process.env.ACCESS_POLICY_FILE),
  },
  stdio: ['pipe', 'pipe', 'pipe'],
});

let buffer = '';
let stderr = '';
child.stdout.setEncoding('utf8');
child.stderr.setEncoding('utf8');
child.stdout.on('data', chunk => { buffer += chunk; });
child.stderr.on('data', chunk => { stderr += chunk; });

function send(msg) {
  child.stdin.write(JSON.stringify(msg) + '\n');
}
function waitFor(predicate, timeoutMs = 5000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      const lines = buffer.split(/\r?\n/).filter(Boolean);
      for (const line of lines) {
        try {
          const parsed = JSON.parse(line);
          if (predicate(parsed)) return resolve(parsed);
        } catch {}
      }
      if (Date.now() - start > timeoutMs) return reject(new Error(`timeout waiting for MCP response; stderr=${stderr}; stdout=${buffer}`));
      setTimeout(tick, 50);
    };
    tick();
  });
}

const initId = randomUUID();
send({ jsonrpc: '2.0', id: initId, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'smoke-test', version: '0.1.0' } } });
await waitFor(msg => msg.id === initId && msg.result);
send({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} });

const listId = randomUUID();
send({ jsonrpc: '2.0', id: listId, method: 'tools/list', params: {} });
const listed = await waitFor(msg => msg.id === listId && msg.result);
const names = listed.result.tools.map(t => t.name);
for (const name of ['read_file', 'write_file', 'list_files']) {
  if (!names.includes(name)) throw new Error(`missing filesystem tool ${name}`);
}

const readId = randomUUID();
send({ jsonrpc: '2.0', id: readId, method: 'tools/call', params: { name: 'read_file', arguments: { path: probeFile } } });
const read = await waitFor(msg => msg.id === readId);
if (read.error) throw new Error(`read_file failed: ${JSON.stringify(read.error)}`);
const text = read.result?.content?.[0]?.text ?? '';
if (text !== 'smoke-ok') throw new Error(`unexpected read_file text: ${text}`);

child.kill('SIGTERM');
console.log('OK');
NODE
