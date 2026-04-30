import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ensureAllowedOperation, loadAccessPolicy } from './policy/accessPolicy.js';
import { detectHostOs } from './policy/platformPaths.js';
function env(name, fallback = '') { return process.env[name] ?? fallback; }
function resolveBase() { return path.resolve(env('FS_BASE_DIRECTORY', process.cwd())); }
export function readPolicyContext() {
    const policyFile = env('ACCESS_POLICY_FILE');
    if (!policyFile)
        throw new Error('ACCESS_POLICY_FILE is required');
    const policy = loadAccessPolicy(policyFile);
    const installDir = path.resolve(env('MCP_INSTALL_DIR', process.cwd()));
    const workspaceDir = path.resolve(env('MCP_WORKSPACE', resolveBase()));
    const userHome = path.resolve(env('USER_HOME', process.env.HOME ?? process.env.USERPROFILE ?? installDir));
    return { policy, hostOs: detectHostOs(env('HOST_OS')), installDir, workspaceDir, userHome, userProfile: process.env.USERPROFILE, appData: process.env.APPDATA, localAppData: process.env.LOCALAPPDATA, fsBaseDirectory: resolveBase(), currentDirectory: resolveBase() };
}
function ensureParentDir(filePath) { fs.mkdirSync(path.dirname(filePath), { recursive: true }); }
function text(v) { return typeof v === 'string' ? v : String(v ?? ''); }
export function readFileOperation(args) {
    const ctx = readPolicyContext();
    const resolved = ensureAllowedOperation(args.path, 'read', { ...ctx, currentDirectory: ctx.currentDirectory });
    const stat = fs.statSync(resolved);
    if (stat.size > ctx.policy.defaults.maxReadBytes)
        throw new Error('Read denied: file too large');
    return { content: fs.readFileSync(resolved, args.encoding === 'base64' ? 'base64' : 'utf8'), path: resolved };
}
export function writeFileOperation(args) {
    const ctx = readPolicyContext();
    const resolved = ensureAllowedOperation(args.path, 'write', { ...ctx, currentDirectory: ctx.currentDirectory });
    const exists = fs.existsSync(resolved);
    if (exists && !args.overwrite)
        throw new Error('Write denied: file exists');
    if (exists && ctx.policy.defaults.requireApprovalForOverwrite && !args.confirmOverwrite)
        throw new Error('Write denied: overwrite requires confirmation');
    if (Buffer.byteLength(args.content, 'utf8') > ctx.policy.defaults.maxWriteBytes)
        throw new Error('Write denied: content too large');
    ensureParentDir(resolved);
    fs.writeFileSync(resolved, args.content, 'utf8');
    return { ok: true, path: resolved };
}
export function updateFileOperation(args) {
    const ctx = readPolicyContext();
    const resolved = ensureAllowedOperation(args.path, 'update', { ...ctx, currentDirectory: ctx.currentDirectory });
    if (fs.existsSync(resolved) && ctx.policy.defaults.requireApprovalForOverwrite && !args.confirmOverwrite)
        throw new Error('Update denied: overwrite requires confirmation');
    const existing = fs.existsSync(resolved) ? fs.readFileSync(resolved, 'utf8') : '';
    const next = args.content ?? (args.search !== undefined && args.replace !== undefined ? existing.replaceAll(args.search, args.replace) : existing);
    if (Buffer.byteLength(next, 'utf8') > ctx.policy.defaults.maxWriteBytes)
        throw new Error('Update denied: content too large');
    ensureParentDir(resolved);
    fs.writeFileSync(resolved, next, 'utf8');
    return { ok: true, path: resolved };
}
export function listFilesOperation(args) {
    const ctx = readPolicyContext();
    const resolved = ensureAllowedOperation(args.path, 'list', { ...ctx, currentDirectory: ctx.currentDirectory });
    const stat = fs.statSync(resolved);
    if (!stat.isDirectory())
        throw new Error('List denied: not a directory');
    const items = [];
    for (const entry of fs.readdirSync(resolved)) {
        items.push(path.join(resolved, entry));
        if (items.length >= ctx.policy.defaults.maxDirectoryEntries)
            break;
    }
    return { items, path: resolved };
}
export function createDirectoryOperation(args) {
    const ctx = readPolicyContext();
    const resolved = ensureAllowedOperation(args.path, 'create', { ...ctx, currentDirectory: ctx.currentDirectory });
    fs.mkdirSync(resolved, { recursive: args.recursive ?? true });
    return { ok: true, path: resolved };
}
export function deleteFileOperation(args) {
    const ctx = readPolicyContext();
    if (ctx.policy.defaults.requireApprovalForDelete && !args.confirmDelete)
        throw new Error('Delete denied: confirmation required');
    const resolved = ensureAllowedOperation(args.path, 'delete', { ...ctx, currentDirectory: ctx.currentDirectory });
    fs.unlinkSync(resolved);
    return { ok: true, path: resolved };
}
export function deleteDirectoryOperation(args) {
    const ctx = readPolicyContext();
    if (ctx.policy.defaults.requireApprovalForDelete && !args.confirmDelete)
        throw new Error('Delete denied: confirmation required');
    const resolved = ensureAllowedOperation(args.path, 'delete', { ...ctx, currentDirectory: ctx.currentDirectory });
    fs.rmSync(resolved, { recursive: true, force: false });
    return { ok: true, path: resolved };
}
export function movePathOperation(args) {
    const ctx = readPolicyContext();
    const from = text(args.from ?? args.source);
    const to = text(args.to ?? args.destination);
    const src = ensureAllowedOperation(from, 'move', { ...ctx, currentDirectory: ctx.currentDirectory });
    const dst = ensureAllowedOperation(to, 'move', { ...ctx, currentDirectory: ctx.currentDirectory });
    if (fs.existsSync(dst) && !args.overwrite)
        throw new Error('Move denied: destination exists');
    if (fs.existsSync(dst) && ctx.policy.defaults.requireApprovalForOverwrite && !args.confirmOverwrite)
        throw new Error('Move denied: overwrite requires confirmation');
    ensureParentDir(dst);
    fs.renameSync(src, dst);
    return { ok: true, from: src, to: dst };
}
export function copyPathOperation(args) {
    const ctx = readPolicyContext();
    const from = text(args.from ?? args.source);
    const to = text(args.to ?? args.destination);
    const src = ensureAllowedOperation(from, 'copy', { ...ctx, currentDirectory: ctx.currentDirectory });
    const dst = ensureAllowedOperation(to, 'copy', { ...ctx, currentDirectory: ctx.currentDirectory });
    if (fs.existsSync(dst) && !args.overwrite)
        throw new Error('Copy denied: destination exists');
    if (fs.existsSync(dst) && ctx.policy.defaults.requireApprovalForOverwrite && !args.confirmOverwrite)
        throw new Error('Copy denied: overwrite requires confirmation');
    const stat = fs.statSync(src);
    if (stat.isDirectory())
        fs.cpSync(src, dst, { recursive: true, force: args.overwrite ?? false });
    else {
        ensureParentDir(dst);
        fs.copyFileSync(src, dst);
    }
    return { ok: true, from: src, to: dst };
}
function shellAllowed(command, ctx) {
    const trimmed = command.trim();
    if (!trimmed)
        throw new Error('Shell denied: empty command');
    if (trimmed.includes('&&') || trimmed.includes('||') || trimmed.includes(';') || trimmed.includes('|') || trimmed.includes('`') || trimmed.includes('$(') || trimmed.includes('<') || trimmed.includes('>') || trimmed.includes('&') || trimmed.includes('\n') || trimmed.includes('\r')) {
        throw new Error('Shell denied: shell metacharacters are not allowed');
    }
    const first = trimmed.split(/\s+/)[0] || '';
    const forbidden = ctx.policy.shell.forbiddenCommands.map((v) => v.toLowerCase());
    if (forbidden.includes(first.toLowerCase()) || forbidden.some((item) => trimmed.toLowerCase().includes(item.toLowerCase())))
        throw new Error('Shell denied: forbidden command');
    const safe = ctx.policy.shell.safeCommands.map((v) => v.toLowerCase());
    if (!safe.includes(first.toLowerCase()))
        throw new Error('Shell denied: command is not in safeCommands');
}
export function executeShellOperation(args) {
    const ctx = readPolicyContext();
    shellAllowed(args.command, ctx);
    const cwd = args.workingDirectory ? ensureAllowedOperation(args.workingDirectory, 'list', { ...ctx, currentDirectory: ctx.currentDirectory }) : ctx.workspaceDir;
    const shell = env('CUSTOM_SHELL', process.platform === 'win32' ? 'powershell.exe' : '/bin/bash');
    return new Promise((resolve, reject) => {
        const child = spawn(shell, ['-lc', args.command], { cwd, env: process.env });
        let stdout = '';
        let stderr = '';
        const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error('Shell denied: command timed out')); }, Math.min(args.timeout ?? 5000, 30000));
        child.stdout.on('data', (d) => { stdout += String(d); });
        child.stderr.on('data', (d) => { stderr += String(d); });
        child.on('error', (e) => { clearTimeout(timer); reject(e); });
        child.on('close', (code) => { clearTimeout(timer); resolve({ stdout, stderr, exitCode: code }); });
    });
}
export async function executeMachineNodeTool(toolName, args) {
    switch (toolName) {
        case 'filesystem__read_file':
        case 'read_file': return readFileOperation(args);
        case 'filesystem__write_file':
        case 'write_file': return writeFileOperation(args);
        case 'filesystem__update_file':
        case 'update_file': return updateFileOperation(args);
        case 'filesystem__list_files':
        case 'list_files': return listFilesOperation(args);
        case 'filesystem__delete_file':
        case 'delete_file': return deleteFileOperation(args);
        case 'filesystem__delete_directory':
        case 'delete_directory': return deleteDirectoryOperation(args);
        case 'filesystem__create_directory':
        case 'create_directory': return createDirectoryOperation(args);
        case 'filesystem__move_path':
        case 'move_path': return movePathOperation(args);
        case 'filesystem__copy_path':
        case 'copy_path': return copyPathOperation(args);
        case 'shell__execute_command':
        case 'execute_command': return executeShellOperation(args);
        case 'shell__get_platform_info': return { platform: process.platform, arch: process.arch, node: process.version };
        default: throw new Error(`Unsupported Machine Node tool: ${toolName}`);
    }
}
//# sourceMappingURL=machineNodeOperations.js.map