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
import { loadAccessPolicy, validateFilesystemPath } from './dist/policy/accessPolicy.js';
import { detectHostOs } from './dist/policy/platformPaths.js';

const policy = loadAccessPolicy(process.env.ACCESS_POLICY_FILE);
const workspaceDir = path.resolve(process.env.MCP_WORKSPACE);
const ctx = {
  policy,
  hostOs: detectHostOs(process.env.HOST_OS),
  installDir: path.resolve(process.env.MCP_INSTALL_DIR),
  workspaceDir,
  userHome: path.resolve(process.env.USER_HOME),
  userProfile: process.env.USERPROFILE,
  appData: process.env.APPDATA,
  localAppData: process.env.LOCALAPPDATA,
  fsBaseDirectory: path.resolve(process.env.FS_BASE_DIRECTORY),
  currentDirectory: workspaceDir,
};

fs.mkdirSync(workspaceDir, { recursive: true });
const okRead = validateFilesystemPath(path.join(workspaceDir, 'allowed.txt'), 'read', ctx);
if (!okRead.ok) throw new Error(`expected managed workspace read allowed: ${okRead.reason}`);
const okWrite = validateFilesystemPath(path.join(workspaceDir, 'allowed.txt'), 'write', ctx);
if (!okWrite.ok) throw new Error(`expected managed workspace write allowed: ${okWrite.reason}`);
const denyOutside = validateFilesystemPath('/etc/passwd', 'read', ctx);
if (denyOutside.ok) throw new Error('expected /etc/passwd to be denied');
const denySecret = validateFilesystemPath(path.join(workspaceDir, '.env'), 'read', ctx);
if (denySecret.ok) throw new Error('expected .env to be denied by deniedGlobs');
const denyExe = validateFilesystemPath(path.join(workspaceDir, 'payload.exe'), 'write', ctx);
if (denyExe.ok) throw new Error('expected .exe write to be denied');
console.log('OK');
NODE
