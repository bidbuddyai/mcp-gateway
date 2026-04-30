#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const args = process.argv.slice(2);
const getArg = (name) => { const i=args.indexOf(name); return i>=0 ? args[i+1] : undefined; };
const yes = args.includes('--yes');
const configPath = getArg('--config');
const hostOs = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'macos' : 'linux';
const hostname = os.hostname();
const userHome = os.homedir();
const runtimeUser = os.userInfo().username;
const sanitize = (v) => String(v).toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'machine-node';
const defaultInstallDir = hostOs === 'windows' ? path.join(process.env.LOCALAPPDATA || userHome, 'Programs', 'mcp-shell-filesystem-hub') : hostOs === 'macos' ? path.join(userHome, '.local', 'mcp-shell-filesystem-hub') : '/opt/mcp-shell-filesystem-hub';
const defaultWorkspace = hostOs === 'windows' ? path.join(process.env.TEMP || userHome, 'mcp-workspace') : '/tmp/mcp-workspace';
const defaultShell = hostOs === 'windows' ? 'powershell.exe' : hostOs === 'macos' && fs.existsSync('/bin/zsh') ? '/bin/zsh' : '/bin/bash';
const serviceManager = hostOs === 'windows' ? 'task-scheduler' : hostOs === 'macos' ? 'launchd' : 'systemd';

function backup(file) {
  if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.bak.${Date.now()}`);
}
function writeJson(rel, data) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  backup(file);
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
}

function shellQuote(value) {
  return String(value).replace(/\n/g, '').replace(/([\\"$` ])/g, '\\$1');
}

function writeText(rel, text) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  backup(file);
  fs.writeFileSync(file, text.trim() + '\n');
}
async function ask(rl, question, fallback) {
  if (yes) return fallback;
  const ans = await rl.question(`${question} [${fallback}]: `);
  return ans.trim() || fallback;
}
let answers = {};
if (configPath) answers = JSON.parse(fs.readFileSync(path.resolve(configPath), 'utf8'));
const rl = readline.createInterface({ input, output });
const mode = answers.mode || await ask(rl, 'Mode (local/direct/gateway/hybrid)', 'local');
const installDir = answers.installDir && answers.installDir !== '__AUTO__' ? answers.installDir : await ask(rl, 'Install directory', defaultInstallDir);
const machineId = answers.machineId || await ask(rl, 'Machine ID', sanitize(hostname));
const machineDisplayName = answers.machineDisplayName || await ask(rl, 'Machine display name', `${hostname} ${hostOs}`);
const serviceName = answers.serviceName || sanitize(`mcp-shell-filesystem-hub-${machineId}`);
const serviceLabel = answers.serviceLabel || `com.local.${serviceName}`;
const serviceDescription = answers.serviceDescription || `MCP Shell Filesystem Hub (${machineDisplayName})`;
const shellEnabled = answers.shellEnabled ?? ((await ask(rl, 'Enable shell tools? yes/no', 'yes')).toLowerCase().startsWith('y'));
const shell = answers.shell && answers.shell !== '__AUTO__' ? answers.shell : await ask(rl, 'Shell command', defaultShell);
const enrollWithGateway = answers.enrollWithGateway ?? ['gateway','hybrid'].includes(mode);
const gatewayUrl = answers.gatewayUrl || (enrollWithGateway ? await ask(rl, 'Gateway URL', 'https://YOUR_DOMAIN') : '');
if (!yes) {
  output.write(`\nSummary\nMode: ${mode}\nInstall: ${installDir}\nMachine ID: ${machineId}\nDisplay: ${machineDisplayName}\nService: ${serviceName}\nGateway enrollment: ${enrollWithGateway}\n`);
  const confirm = await ask(rl, 'Write config? yes/no', 'yes');
  if (!confirm.toLowerCase().startsWith('y')) process.exit(1);
}
rl.close();

const appConfig = { installDir, hostOs, mode, runtimeUser, userHome, workspaceDir: defaultWorkspace, hubHost: '127.0.0.1', hubPort: 37373, publicBaseUrl: gatewayUrl || '', logLevel: 'info', serviceManager, serviceName, serviceLabel, serviceDescription, transport: 'sse-or-streamable-http', enableLocalMcp: mode === 'local' || mode === 'hybrid' || mode === 'direct', enableGatewayEnrollment: enrollWithGateway, machineId, machineDisplayName };
const gatewayConfig = { gatewayEnabled: mode === 'gateway' || mode === 'hybrid', gatewayHost: '127.0.0.1', gatewayPort: 37373, publicBaseUrl: gatewayUrl, clientAuthRequired: true, clientTokens: [], enrollmentEnabled: enrollWithGateway, enrollmentTokens: [], nodeConnectorTransport: 'websocket', tokenStorage: 'config', auditLogPath: 'logs/gateway-audit.jsonl', requireMachineId: mode === 'gateway', allowAnonymousMachines: false, exposeAdminApi: false };
const allowedPaths = [
  { path: userHome, recursive: true, permissions: ['read','list'], note: 'User home read/list default' },
  { path: path.join(userHome, 'Desktop'), recursive: true, permissions: ['read','list','write','create','update','copy','move'], note: 'Desktop default' },
  { path: path.join(userHome, 'Documents'), recursive: true, permissions: ['read','list','write','create','update','copy','move'], note: 'Documents default' },
  { path: path.join(userHome, 'Downloads'), recursive: true, permissions: ['read','list'], note: 'Downloads read/list default' },
  { path: path.join(userHome, 'projects'), recursive: true, permissions: ['read','list','write','create','update','copy','move','delete'], note: 'Projects default' },
  { path: defaultWorkspace, recursive: true, permissions: ['read','list','write','create','update','copy','move','delete'], note: 'Managed workspace default' }
];
const deniedPaths = hostOs === 'windows' ? [path.join(userHome,'.ssh'), path.join(userHome,'.aws'), 'C:\\Windows', 'C:\\Program Files', 'C:\\Program Files (x86)'] : [path.join(userHome,'.ssh'), path.join(userHome,'.gnupg'), path.join(userHome,'.aws'), path.join(userHome,'.docker'), '/etc', '/root', '/proc', '/sys', '/dev'];
const policy = JSON.parse(fs.readFileSync(path.join(root, 'config/access-policy.example.json'), 'utf8'));
policy.filesystem.allowedPaths = allowedPaths;
policy.filesystem.deniedPaths = deniedPaths;
policy.shell.allowedWorkingDirectories = [defaultWorkspace];
if (!shellEnabled) policy.shell.safeCommands = [];
writeJson('config/app.config.json', appConfig);
writeJson('config/gateway.config.json', gatewayConfig);
writeJson('config/machines.json', { machines: [{ machineId, displayName: machineDisplayName, os: hostOs, hostname, status: 'local-generated', capabilities: shellEnabled ? ['filesystem','shell'] : ['filesystem'], policyFile: 'config/access-policy.json', lastSeen: null, allowedUsers: ['default'] }] });
writeJson('config/users.json', { users: [{ userId: 'default', displayName: 'Default User', allowedMachineIds: [machineId], allowedToolFamilies: shellEnabled ? ['machines','filesystem','shell'] : ['machines','filesystem'], shellAllowed: shellEnabled, writeAllowed: true, deleteAllowed: false }] });
writeJson('config/access-policy.json', policy);
const envValues = {
  MCP_HUB_PORT: '37373',
  MCP_HUB_HOST: '127.0.0.1',
  MCP_INSTALL_DIR: installDir,
  MCP_RUNTIME_USER: runtimeUser,
  USER_HOME: userHome,
  FS_BASE_DIRECTORY: defaultWorkspace,
  ACCESS_POLICY_FILE: path.join(installDir, 'config', 'access-policy.json'),
  MCP_WORKSPACE: defaultWorkspace,
  MCP_GATEWAY_URL: gatewayUrl,
  MCP_MACHINE_ID: machineId,
  MCP_MACHINE_DISPLAY_NAME: machineDisplayName,
  CUSTOM_SHELL: shell,
  SUPER_SHELL_USE_SHELL: 'false',
  SUPER_SHELL_COMMAND_TIMEOUT: '30000',
  NODE_ENV: 'production',
  HOST_OS: hostOs,
};
writeText('.env', Object.entries(envValues).map(([key, value]) => `${key}=${shellQuote(value)}`).join('\n'));
fs.mkdirSync(defaultWorkspace, { recursive: true });
fs.mkdirSync(path.join(root, 'logs'), { recursive: true });
console.log('setup wizard generated config successfully');
