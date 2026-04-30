#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const envPath = path.join(root, '.env');

function fail(message) {
  console.error(message);
  process.exit(1);
}

function backup(file) {
  if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.bak.${Date.now()}`);
}

function loadEnv(file) {
  const text = fs.readFileSync(file, 'utf8');
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx < 0) continue;
    const key = trimmed.slice(0, idx);
    let value = trimmed.slice(idx + 1);
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

if (!fs.existsSync(envPath)) fail(`missing .env: ${envPath}`);
loadEnv(envPath);

const requiredEnv = [
  'MCP_INSTALL_DIR',
  'MCP_RUNTIME_USER',
  'MCP_WORKSPACE',
  'USER_HOME',
  'HOST_OS',
  'CUSTOM_SHELL',
  'MCP_HUB_PORT',
  'MCP_HUB_HOST',
  'MCP_MACHINE_ID',
  'MCP_MACHINE_DISPLAY_NAME',
  'MCP_GATEWAY_URL',
  'FS_BASE_DIRECTORY',
  'ACCESS_POLICY_FILE',
  'NODE_ENV',
  'SUPER_SHELL_USE_SHELL',
  'SUPER_SHELL_COMMAND_TIMEOUT',
];
for (const key of requiredEnv) {
  if (!process.env[key]) fail(`missing env var ${key}`);
}

const appConfig = JSON.parse(fs.readFileSync(path.join(root, 'config/app.config.json'), 'utf8'));
const installDir = process.env.MCP_INSTALL_DIR;
const runtimeUser = appConfig.runtimeUser || process.env.MCP_RUNTIME_USER;
const serviceName = appConfig.serviceName || `mcp-shell-filesystem-hub-${appConfig.machineId || process.env.MCP_MACHINE_ID}`;
const serviceLabel = appConfig.serviceLabel || `com.local.${serviceName}`;
const serviceDescription = appConfig.serviceDescription || `MCP Shell Filesystem Hub (${appConfig.machineDisplayName || process.env.MCP_MACHINE_DISPLAY_NAME})`;
const startScript = path.join(installDir, 'scripts/start.sh');
const windowsStartScript = path.join(installDir, 'scripts/start-windows.ps1');
const linuxServicePath = path.join(root, 'service/systemd', `${serviceName}.service`);
const launchdPlistPath = path.join(root, 'service/launchd', `${serviceLabel}.plist`);
const taskXmlPath = path.join(root, 'service/windows', `${serviceName}.task.xml`);

fs.mkdirSync(path.dirname(linuxServicePath), { recursive: true });
fs.mkdirSync(path.dirname(launchdPlistPath), { recursive: true });
fs.mkdirSync(path.dirname(taskXmlPath), { recursive: true });

const linuxTemplate = `# Generated from config/app.config.json and .env\n[Unit]\nDescription=${serviceDescription}\nAfter=network.target\n\n[Service]\nType=simple\nUser=${runtimeUser}\nWorkingDirectory=${installDir}\nEnvironmentFile=${installDir}/.env\nExecStart=${startScript}\nRestart=on-failure\nRestartSec=5\n\n[Install]\nWantedBy=multi-user.target\n`;
const launchdTemplate = `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n<dict>\n  <key>Label</key><string>${serviceLabel}</string>\n  <key>ProgramArguments</key>\n  <array>\n    <string>${startScript}</string>\n  </array>\n  <key>RunAtLoad</key><true/>\n  <key>KeepAlive</key><true/>\n  <key>WorkingDirectory</key><string>${installDir}</string>\n  <key>EnvironmentVariables</key>\n  <dict>\n    <key>MCP_INSTALL_DIR</key><string>${installDir}</string>\n    <key>MCP_WORKSPACE</key><string>${process.env.MCP_WORKSPACE}</string>\n    <key>CUSTOM_SHELL</key><string>${process.env.CUSTOM_SHELL}</string>\n    <key>HOST_OS</key><string>${process.env.HOST_OS}</string>\n  </dict>\n</dict>\n</plist>\n`;
const taskTemplate = `<?xml version="1.0" encoding="UTF-16"?>\n<Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">\n  <RegistrationInfo>\n    <Description>${serviceDescription}</Description>\n  </RegistrationInfo>\n  <Triggers>\n    <LogonTrigger>\n      <Enabled>true</Enabled>\n    </LogonTrigger>\n  </Triggers>\n  <Principals>\n    <Principal id="Author">\n      <RunLevel>LeastPrivilege</RunLevel>\n    </Principal>\n  </Principals>\n  <Settings>\n    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>\n    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>\n    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>\n    <AllowHardTerminate>true</AllowHardTerminate>\n    <StartWhenAvailable>true</StartWhenAvailable>\n    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>\n    <Enabled>true</Enabled>\n    <Hidden>false</Hidden>\n  </Settings>\n  <Actions Context="Author">\n    <Exec>\n      <Command>powershell.exe</Command>\n      <Arguments>-ExecutionPolicy Bypass -File &quot;${windowsStartScript}&quot;</Arguments>\n      <WorkingDirectory>${installDir}</WorkingDirectory>\n    </Exec>\n  </Actions>\n</Task>\n`;

backup(linuxServicePath);
backup(launchdPlistPath);
backup(taskXmlPath);
fs.writeFileSync(linuxServicePath, linuxTemplate);
fs.writeFileSync(launchdPlistPath, launchdTemplate);
fs.writeFileSync(taskXmlPath, taskTemplate);

console.log(JSON.stringify({ linux: linuxServicePath, macos: launchdPlistPath, windows: taskXmlPath }, null, 2));
