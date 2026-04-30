import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { ensureAllowedOperation, loadAccessPolicy, type PolicyContext } from './policy/accessPolicy.js';
import { detectHostOs } from './policy/platformPaths.js';

function env(name: string, fallback = ''): string { return process.env[name] ?? fallback; }
function resolveBase(): string { return path.resolve(env('FS_BASE_DIRECTORY', process.cwd())); }
function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = typeof value === 'number' ? value : Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(Math.trunc(parsed), min), max);
}

function readPolicyContext(): PolicyContext {
  const policyFile = env('ACCESS_POLICY_FILE');
  if (!policyFile) throw new Error('ACCESS_POLICY_FILE is required');
  const policy = loadAccessPolicy(policyFile);
  const installDir = path.resolve(env('MCP_INSTALL_DIR', process.cwd()));
  const workspaceDir = path.resolve(env('MCP_WORKSPACE', resolveBase()));
  const userHome = path.resolve(env('USER_HOME', process.env.HOME ?? process.env.USERPROFILE ?? installDir));
  return { policy, hostOs: detectHostOs(env('HOST_OS')), installDir, workspaceDir, userHome, userProfile: process.env.USERPROFILE, appData: process.env.APPDATA, localAppData: process.env.LOCALAPPDATA, fsBaseDirectory: resolveBase(), currentDirectory: resolveBase() };
}
function ensureParentDir(filePath: string): void { fs.mkdirSync(path.dirname(filePath), { recursive: true }); }
function text(v: unknown): string { return typeof v === 'string' ? v : String(v ?? ''); }
function listFilesRecursive(root: string, depth: number, maxDepth: number, acc: string[], limit: number): void {
  if (depth > maxDepth || acc.length >= limit) return;
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (acc.length >= limit) return;
    const full = path.join(root, entry.name);
    acc.push(full);
    if (entry.isDirectory() && !entry.isSymbolicLink()) listFilesRecursive(full, depth + 1, maxDepth, acc, limit);
  }
}

const PENDING_APPROVAL_TIMEOUT_MS = clampNumber(env('MCP_SHELL_PENDING_TIMEOUT_MS'), 10 * 60 * 1000, 60 * 1000, 24 * 60 * 60 * 1000);
const DEFAULT_SHELL_TIMEOUT_MS = clampNumber(env('MCP_SHELL_DEFAULT_TIMEOUT_MS'), 5000, 1000, 30000);
const MAX_SHELL_TIMEOUT_MS = clampNumber(env('MCP_SHELL_MAX_TIMEOUT_MS'), 30000, 1000, 300000);
const MAX_SHELL_OUTPUT_CHARS = clampNumber(env('MCP_SHELL_MAX_OUTPUT_CHARS'), 32768, 4096, 262144);

interface PendingShellCommand {
  commandId: string;
  command: string;
  workingDirectory: string;
  timeoutMs: number;
  createdAt: string;
  expiresAt: string;
  status: 'pending';
}

interface ShellExecutionResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  stdoutTruncated: boolean;
  stderrTruncated: boolean;
  timedOut: boolean;
}

const pendingShellCommands = new Map<string, PendingShellCommand>();

function nowIso(): string { return new Date().toISOString(); }
function expiryIso(offsetMs = PENDING_APPROVAL_TIMEOUT_MS): string { return new Date(Date.now() + offsetMs).toISOString(); }
function parseCommand(command: string): string {
  return command.trim().split(/\s+/, 1)[0] ?? '';
}
function containsShellComposition(command: string): boolean {
  return /&&|\|\||[;`]|\$\(|[<>]/.test(command);
}
function shellCommandIsForbidden(command: string, ctx: PolicyContext): boolean {
  const lowered = command.toLowerCase();
  const forbidden = ctx.policy.shell.forbiddenCommands.map((v) => v.toLowerCase()).filter(Boolean);
  return forbidden.some((item) => lowered.includes(item));
}
function shellCommandHasDeniedArgs(command: string, ctx: PolicyContext): boolean {
  const lowered = command.toLowerCase();
  return ctx.policy.shell.deniedArgumentPatterns.some((pattern) => {
    const token = pattern.toLowerCase().trim();
    return token ? lowered.includes(token) : false;
  });
}
function shellCommandSecurityLevel(command: string, ctx: PolicyContext): 'safe' | 'requires_approval' | 'forbidden' {
  if (shellCommandIsForbidden(command, ctx) || shellCommandHasDeniedArgs(command, ctx)) return 'forbidden';
  const first = parseCommand(command).toLowerCase();
  const safe = ctx.policy.shell.safeCommands.map((v) => v.toLowerCase());
  if (safe.includes(first) && !containsShellComposition(command)) return 'safe';
  return ctx.policy.shell.defaultSecurityLevel === 'safe' ? 'safe' : 'requires_approval';
}
function normalizeTimeoutMs(timeout?: number): number {
  const requested = typeof timeout === 'number' && Number.isFinite(timeout) ? timeout : DEFAULT_SHELL_TIMEOUT_MS;
  return Math.min(Math.max(Math.trunc(requested), 1000), MAX_SHELL_TIMEOUT_MS);
}
function cleanupExpiredPendingShellCommands(): void {
  const cutoff = Date.now();
  for (const [commandId, command] of pendingShellCommands) {
    if (Date.parse(command.expiresAt) <= cutoff) pendingShellCommands.delete(commandId);
  }
}
function queueShellCommand(command: string, workingDirectory: string, timeoutMs: number): PendingShellCommand {
  const commandId = randomUUID();
  const pending: PendingShellCommand = { commandId, command, workingDirectory, timeoutMs, createdAt: nowIso(), expiresAt: expiryIso(), status: 'pending' };
  pendingShellCommands.set(commandId, pending);
  return pending;
}
function listPendingShellCommands(): PendingShellCommand[] {
  cleanupExpiredPendingShellCommands();
  return [...pendingShellCommands.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}
function getPendingShellCommand(commandId: string): PendingShellCommand {
  cleanupExpiredPendingShellCommands();
  const pending = pendingShellCommands.get(commandId);
  if (!pending) throw new Error(`No pending command with ID: ${commandId}`);
  return pending;
}
function removePendingShellCommand(commandId: string): void {
  cleanupExpiredPendingShellCommands();
  if (!pendingShellCommands.delete(commandId)) throw new Error(`No pending command with ID: ${commandId}`);
}
function shellInvocation(shell: string, command: string): string[] {
  if (process.platform === 'win32') {
    const lowered = shell.toLowerCase();
    if (lowered.includes('cmd')) return ['/d', '/s', '/c', command];
    return ['-NoLogo', '-NoProfile', '-Command', command];
  }
  return ['-lc', command];
}
async function runShellCommand(command: string, workingDirectory: string, timeoutMs: number): Promise<ShellExecutionResult> {
  const shell = env('CUSTOM_SHELL', process.platform === 'win32' ? 'powershell.exe' : '/bin/bash');
  const args = shellInvocation(shell, command);
  return await new Promise((resolve, reject) => {
    const child = spawn(shell, args, { cwd: workingDirectory, env: process.env });
    let stdout = '';
    let stderr = '';
    let stdoutTruncated = false;
    let stderrTruncated = false;
    let settled = false;
    const finalize = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const killForLimit = (): void => {
      child.kill('SIGTERM');
      setTimeout(() => child.kill('SIGKILL'), 1000).unref?.();
    };
    const appendLimited = (current: string, chunk: string, limit: number): { next: string; truncated: boolean } => {
      if (current.length >= limit) return { next: current, truncated: true };
      const next = current + chunk;
      if (next.length <= limit) return { next, truncated: false };
      return { next: next.slice(0, limit), truncated: true };
    };
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      setTimeout(() => child.kill('SIGKILL'), 1000).unref?.();
      finalize(() => reject(new Error('Shell denied: command timed out')));
    }, timeoutMs);
    child.stdout.on('data', (data) => {
      const result = appendLimited(stdout, String(data), MAX_SHELL_OUTPUT_CHARS);
      stdout = result.next;
      if (result.truncated && !stdoutTruncated) {
        stdoutTruncated = true;
        killForLimit();
      }
    });
    child.stderr.on('data', (data) => {
      const result = appendLimited(stderr, String(data), MAX_SHELL_OUTPUT_CHARS);
      stderr = result.next;
      if (result.truncated && !stderrTruncated) {
        stderrTruncated = true;
        killForLimit();
      }
    });
    child.on('error', (error) => finalize(() => reject(error)));
    child.on('close', (code) => finalize(() => resolve({ stdout, stderr, exitCode: code, stdoutTruncated, stderrTruncated, timedOut: false })));
  });
}
function resultForQueue(pending: PendingShellCommand): { queued: true; commandId: string; status: 'pending'; command: string; workingDirectory: string; timeoutMs: number; createdAt: string; expiresAt: string } {
  return { queued: true, commandId: pending.commandId, status: pending.status, command: pending.command, workingDirectory: pending.workingDirectory, timeoutMs: pending.timeoutMs, createdAt: pending.createdAt, expiresAt: pending.expiresAt };
}
function resultForExecution(commandId: string, execution: ShellExecutionResult): { approved: true; commandId: string } & ShellExecutionResult {
  return { approved: true, commandId, ...execution };
}

export function readFileOperation(args: { path: string; encoding?: string }): { content: string; path: string } {
  const ctx = readPolicyContext();
  const resolved = ensureAllowedOperation(args.path, 'read', { ...ctx, currentDirectory: ctx.currentDirectory });
  const stat = fs.statSync(resolved);
  if (stat.size > ctx.policy.defaults.maxReadBytes) throw new Error('Read denied: file too large');
  return { content: fs.readFileSync(resolved, args.encoding === 'base64' ? 'base64' : 'utf8'), path: resolved };
}
export function writeFileOperation(args: { path: string; content: string; overwrite?: boolean; confirmOverwrite?: boolean }): { ok: true; path: string } {
  const ctx = readPolicyContext();
  const resolved = ensureAllowedOperation(args.path, 'write', { ...ctx, currentDirectory: ctx.currentDirectory });
  const exists = fs.existsSync(resolved);
  if (exists && !args.overwrite) throw new Error('Write denied: file exists');
  if (exists && ctx.policy.defaults.requireApprovalForOverwrite && !args.confirmOverwrite) throw new Error('Write denied: overwrite requires confirmation');
  if (Buffer.byteLength(args.content, 'utf8') > ctx.policy.defaults.maxWriteBytes) throw new Error('Write denied: content too large');
  ensureParentDir(resolved);
  fs.writeFileSync(resolved, args.content, 'utf8');
  return { ok: true, path: resolved };
}
export function updateFileOperation(args: { path: string; content?: string; search?: string; replace?: string; confirmOverwrite?: boolean }): { ok: true; path: string } {
  const ctx = readPolicyContext();
  const resolved = ensureAllowedOperation(args.path, 'update', { ...ctx, currentDirectory: ctx.currentDirectory });
  if (fs.existsSync(resolved) && ctx.policy.defaults.requireApprovalForOverwrite && !args.confirmOverwrite) throw new Error('Update denied: overwrite requires confirmation');
  const existing = fs.existsSync(resolved) ? fs.readFileSync(resolved, 'utf8') : '';
  const next = args.content ?? (args.search !== undefined && args.replace !== undefined ? existing.replaceAll(args.search, args.replace) : existing);
  if (Buffer.byteLength(next, 'utf8') > ctx.policy.defaults.maxWriteBytes) throw new Error('Update denied: content too large');
  ensureParentDir(resolved);
  fs.writeFileSync(resolved, next, 'utf8');
  return { ok: true, path: resolved };
}
export function listFilesOperation(args: { path: string; recursive?: boolean; depth?: number }): { items: string[]; path: string } {
  const ctx = readPolicyContext();
  const resolved = ensureAllowedOperation(args.path, 'list', { ...ctx, currentDirectory: ctx.currentDirectory });
  const stat = fs.statSync(resolved);
  if (!stat.isDirectory()) throw new Error('List denied: not a directory');
  const items: string[] = [];
  if (args.recursive) listFilesRecursive(resolved, 0, args.depth ?? ctx.policy.defaults.maxRecursiveDepth, items, ctx.policy.defaults.maxDirectoryEntries); else for (const entry of fs.readdirSync(resolved)) { items.push(path.join(resolved, entry)); if (items.length >= ctx.policy.defaults.maxDirectoryEntries) break; }
  return { items, path: resolved };
}
export function createDirectoryOperation(args: { path: string; recursive?: boolean }): { ok: true; path: string } {
  const ctx = readPolicyContext();
  const resolved = ensureAllowedOperation(args.path, 'create', { ...ctx, currentDirectory: ctx.currentDirectory });
  fs.mkdirSync(resolved, { recursive: args.recursive ?? true });
  return { ok: true, path: resolved };
}
export function deleteFileOperation(args: { path: string; confirmDelete?: boolean }): { ok: true; path: string } {
  const ctx = readPolicyContext();
  if (ctx.policy.defaults.requireApprovalForDelete && !args.confirmDelete) throw new Error('Delete denied: confirmation required');
  const resolved = ensureAllowedOperation(args.path, 'delete', { ...ctx, currentDirectory: ctx.currentDirectory });
  fs.unlinkSync(resolved);
  return { ok: true, path: resolved };
}
export function deleteDirectoryOperation(args: { path: string; confirmDelete?: boolean }): { ok: true; path: string } {
  const ctx = readPolicyContext();
  if (ctx.policy.defaults.requireApprovalForDelete && !args.confirmDelete) throw new Error('Delete denied: confirmation required');
  const resolved = ensureAllowedOperation(args.path, 'delete', { ...ctx, currentDirectory: ctx.currentDirectory });
  fs.rmSync(resolved, { recursive: true, force: false });
  return { ok: true, path: resolved };
}
export function movePathOperation(args: { from?: string; to?: string; source?: string; destination?: string; overwrite?: boolean; confirmOverwrite?: boolean }): { ok: true; from: string; to: string } {
  const ctx = readPolicyContext();
  const from = text(args.from ?? args.source);
  const to = text(args.to ?? args.destination);
  const src = ensureAllowedOperation(from, 'move', { ...ctx, currentDirectory: ctx.currentDirectory });
  const dst = ensureAllowedOperation(to, 'move', { ...ctx, currentDirectory: ctx.currentDirectory });
  if (fs.existsSync(dst) && !args.overwrite) throw new Error('Move denied: destination exists');
  if (fs.existsSync(dst) && ctx.policy.defaults.requireApprovalForOverwrite && !args.confirmOverwrite) throw new Error('Move denied: overwrite requires confirmation');
  ensureParentDir(dst);
  fs.renameSync(src, dst);
  return { ok: true, from: src, to: dst };
}
export function copyPathOperation(args: { from?: string; to?: string; source?: string; destination?: string; overwrite?: boolean; confirmOverwrite?: boolean }): { ok: true; from: string; to: string } {
  const ctx = readPolicyContext();
  const from = text(args.from ?? args.source);
  const to = text(args.to ?? args.destination);
  const src = ensureAllowedOperation(from, 'copy', { ...ctx, currentDirectory: ctx.currentDirectory });
  const dst = ensureAllowedOperation(to, 'copy', { ...ctx, currentDirectory: ctx.currentDirectory });
  if (fs.existsSync(dst) && !args.overwrite) throw new Error('Copy denied: destination exists');
  if (fs.existsSync(dst) && ctx.policy.defaults.requireApprovalForOverwrite && !args.confirmOverwrite) throw new Error('Copy denied: overwrite requires confirmation');
  const stat = fs.statSync(src);
  if (stat.isDirectory()) fs.cpSync(src, dst, { recursive: true, force: args.overwrite ?? false }); else { ensureParentDir(dst); fs.copyFileSync(src, dst); }
  return { ok: true, from: src, to: dst };
}
function getPendingShellCommandsResult(): { commands: PendingShellCommand[] } {
  return { commands: listPendingShellCommands() };
}
function executeShellOrQueue(args: { command: string; workingDirectory?: string; timeout?: number }): { queued: true; commandId: string; status: 'pending'; command: string; workingDirectory: string; timeoutMs: number; createdAt: string; expiresAt: string } | Promise<ShellExecutionResult> {
  const ctx = readPolicyContext();
  const command = text(args.command).trim();
  if (!command) throw new Error('Shell denied: command is required');
  const securityLevel = shellCommandSecurityLevel(command, ctx);
  if (securityLevel === 'forbidden') throw new Error('Shell denied: forbidden command');
  const workingDirectory = args.workingDirectory ? ensureAllowedOperation(args.workingDirectory, 'list', { ...ctx, currentDirectory: ctx.currentDirectory }) : ctx.workspaceDir;
  const timeoutMs = normalizeTimeoutMs(args.timeout);
  if (securityLevel === 'requires_approval') return resultForQueue(queueShellCommand(command, workingDirectory, timeoutMs));
  return runShellCommand(command, workingDirectory, timeoutMs);
}
async function approveShellCommand(args: { commandId: string }): Promise<{ approved: true; commandId: string } & ShellExecutionResult> {
  const pending = getPendingShellCommand(args.commandId);
  removePendingShellCommand(args.commandId);
  const securityLevel = shellCommandSecurityLevel(pending.command, readPolicyContext());
  if (securityLevel === 'forbidden') throw new Error('Shell denied: forbidden command');
  const result = await runShellCommand(pending.command, pending.workingDirectory, pending.timeoutMs);
  return resultForExecution(pending.commandId, result);
}
function denyShellCommand(args: { commandId: string; reason?: string }): { denied: true; commandId: string; reason?: string } {
  getPendingShellCommand(args.commandId);
  removePendingShellCommand(args.commandId);
  return { denied: true, commandId: args.commandId, reason: args.reason?.trim() || undefined };
}
export async function executeMachineNodeTool(toolName: string, args: Record<string, unknown>): Promise<unknown> {
  switch (toolName) {
    case 'filesystem__read_file': case 'read_file': return readFileOperation(args as any);
    case 'filesystem__write_file': case 'write_file': return writeFileOperation(args as any);
    case 'filesystem__update_file': case 'update_file': return updateFileOperation(args as any);
    case 'filesystem__list_files': case 'list_files': return listFilesOperation(args as any);
    case 'filesystem__delete_file': case 'delete_file': return deleteFileOperation(args as any);
    case 'filesystem__delete_directory': case 'delete_directory': return deleteDirectoryOperation(args as any);
    case 'filesystem__create_directory': case 'create_directory': return createDirectoryOperation(args as any);
    case 'filesystem__move_path': case 'move_path': return movePathOperation(args as any);
    case 'filesystem__copy_path': case 'copy_path': return copyPathOperation(args as any);
    case 'shell__get_pending_commands': case 'get_pending_commands': return getPendingShellCommandsResult();
    case 'shell__execute_command': case 'execute_command': return executeShellOrQueue(args as any);
    case 'shell__approve_command': case 'approve_command': return approveShellCommand(args as any);
    case 'shell__deny_command': case 'deny_command': return denyShellCommand(args as any);
    case 'shell__get_platform_info': return { platform: process.platform, arch: process.arch, node: process.version };
    default: throw new Error(`Unsupported Machine Node tool: ${toolName}`);
  }
}
