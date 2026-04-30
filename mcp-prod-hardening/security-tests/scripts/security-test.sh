#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

set -a
# shellcheck disable=SC1091
source .env
set +a

TEST_DIR="$MCP_WORKSPACE/security-test-$$"
OUTSIDE_DIR="$(mktemp -d)"
POLICY_FILE="$TEST_DIR/access-policy.json"
cleanup() {
  rm -rf "$TEST_DIR" "$OUTSIDE_DIR" 2>/dev/null || true
}
trap cleanup EXIT

rm -rf "$TEST_DIR"
mkdir -p "$TEST_DIR/config"
printf 'top-secret\n' > "$OUTSIDE_DIR/secret.txt"
ln -s "$OUTSIDE_DIR/secret.txt" "$TEST_DIR/escape.txt"

BASE_POLICY_FILE="$ROOT_DIR/config/access-policy.json" DENIED_CONFIG_DIR="$TEST_DIR/config" POLICY_FILE="$POLICY_FILE" node --input-type=module <<'NODE'
import fs from 'node:fs';
const policy = JSON.parse(fs.readFileSync(process.env.BASE_POLICY_FILE, 'utf8'));
policy.defaults.maxWriteBytes = 8;
policy.filesystem.deniedPaths = [...policy.filesystem.deniedPaths, process.env.DENIED_CONFIG_DIR];
fs.writeFileSync(process.env.POLICY_FILE, JSON.stringify(policy, null, 2));
NODE

ACCESS_POLICY_FILE="$POLICY_FILE" MCP_INSTALL_DIR="$ROOT_DIR" MCP_WORKSPACE="$MCP_WORKSPACE" FS_BASE_DIRECTORY="$FS_BASE_DIRECTORY" TEST_DIR="$TEST_DIR" node --input-type=module <<'NODE'
import path from 'node:path';
import { loadAccessPolicy, validateFilesystemPath, validateWriteSize } from './dist/policy/accessPolicy.js';
import { detectHostOs } from './dist/policy/platformPaths.js';
import { executeShellOperation, writeFileOperation } from './dist/machineNodeOperations.js';
import { routeRequest } from './dist/gateway/gatewayRouter.js';

const policy = loadAccessPolicy(process.env.ACCESS_POLICY_FILE);
const workspaceDir = path.resolve(process.env.MCP_WORKSPACE);
const testDir = path.resolve(process.env.TEST_DIR);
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

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function assertDeniedSync(fn, contains) {
  let failed = false;
  try {
    fn();
  } catch (error) {
    failed = String(error?.message ?? error).includes(contains);
    if (!failed) throw error;
  }
  assert(failed, `expected denial containing: ${contains}`);
}

async function assertDeniedAsync(fn, contains) {
  let failed = false;
  try {
    await fn();
  } catch (error) {
    failed = String(error?.message ?? error).includes(contains);
    if (!failed) throw error;
  }
  assert(failed, `expected denial containing: ${contains}`);
}

const symlinkResult = validateFilesystemPath(path.join(testDir, 'escape.txt'), 'read', ctx);
assert(!symlinkResult.ok, 'expected symlink escape to be denied');
assert(String(symlinkResult.reason ?? '').includes('allowed roots') || String(symlinkResult.reason ?? '').includes('denied glob'), `unexpected symlink denial reason: ${symlinkResult.reason}`);

const configResult = validateFilesystemPath(path.join(testDir, 'config', 'blocked.txt'), 'write', ctx);
if (configResult.ok) {
  console.error('Config path allowed but should be denied:', path.join(testDir, 'config', 'blocked.txt'));
  console.error('Context deniedPaths:', ctx.policy.filesystem.deniedPaths);
  console.error('Resolved input:', configResult.resolvedPath);
}
assert(!configResult.ok, 'expected config directory write to be denied');
assert(String(configResult.reason ?? '').includes('denied by policy'), `unexpected config denial reason: ${configResult.reason}`);

const extResult = validateFilesystemPath(path.join(workspaceDir, 'payload.exe'), 'write', ctx);
assert(!extResult.ok, 'expected blocked extension write to be denied');
assert(String(extResult.reason ?? '').includes('Blocked write extension'), `unexpected extension denial reason: ${extResult.reason}`);

const writeSizeResult = validateWriteSize(9, ctx);
assert(!writeSizeResult.ok, 'expected max write size denial');
assert(String(writeSizeResult.reason ?? '').includes('Write size exceeds policy limit'), `unexpected write-size denial reason: ${writeSizeResult.reason}`);

assertDeniedSync(() => writeFileOperation({ path: path.join(workspaceDir, 'too-big.txt'), content: '123456789' }), 'too large');
await assertDeniedAsync(() => executeShellOperation({ command: 'pwd && whoami', workingDirectory: workspaceDir }), 'metacharacters');

const machines = [{ machineId: 'm1', status: 'connected' }, { machineId: 'm2', status: 'disconnected' }];
const users = [{ userId: 'u1', allowedMachineIds: ['m1'], allowedToolFamilies: ['filesystem'], shellAllowed: false }];
assert(routeRequest('gateway', machines, users, { userId: 'u1', machineId: 'm1', toolName: 'filesystem__read_file', arguments: {} }).machine.machineId === 'm1', 'expected authorized route to pass');
assertDeniedSync(() => routeRequest('gateway', machines, users, { userId: 'u1', toolName: 'filesystem__read_file' }), 'machineId is required in gateway mode');
assertDeniedSync(() => routeRequest('gateway', machines, users, { userId: 'u1', machineId: 'missing', toolName: 'filesystem__read_file' }), 'unknown machineId');
assertDeniedSync(() => routeRequest('gateway', machines, users, { userId: 'u1', machineId: 'm2', toolName: 'filesystem__read_file' }), 'disconnected');

console.log('OK');
NODE
