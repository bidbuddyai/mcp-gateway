import fs from 'node:fs';
import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { ensureAllowedOperation, loadAccessPolicy, type PolicyContext } from './policy/accessPolicy.js';
import { defaultShellForOs, detectHostOs, type HostOs } from './policy/platformPaths.js';

function env(name: string, fallback = ''): string {
  return process.env[name] ?? fallback;
}

function resolveBase(): string {
  return path.resolve(env('FS_BASE_DIRECTORY', process.cwd()));
}

function readContext(): PolicyContext {
  const policyFile = env('ACCESS_POLICY_FILE');
  if (!policyFile) throw new Error('ACCESS_POLICY_FILE is required');
  const policy = loadAccessPolicy(policyFile);
  const hostOs = detectHostOs(env('HOST_OS'));
  const installDir = path.resolve(env('MCP_INSTALL_DIR', process.cwd()));
  const workspaceDir = path.resolve(env('MCP_WORKSPACE', resolveBase()));
  const userHome = path.resolve(env('USER_HOME', process.env.HOME ?? process.env.USERPROFILE ?? installDir));
  return {
    policy,
    hostOs,
    installDir,
    workspaceDir,
    userHome,
    userProfile: process.env.USERPROFILE,
    appData: process.env.APPDATA,
    localAppData: process.env.LOCALAPPDATA,
    fsBaseDirectory: resolveBase(),
    currentDirectory: resolveBase(),
  };
}

function readTextFile(filePath: string): string {
  return fs.readFileSync(filePath, 'utf8');
}

function ensureParentDir(filePath: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
}

function listFilesRecursive(root: string, depth: number, maxDepth: number, acc: string[], limit: number): void {
  if (depth > maxDepth || acc.length >= limit) return;
  const entries = fs.readdirSync(root, { withFileTypes: true });
  for (const entry of entries) {
    if (acc.length >= limit) return;
    const full = path.join(root, entry.name);
    acc.push(full);
    if (entry.isDirectory() && !entry.isSymbolicLink()) {
      listFilesRecursive(full, depth + 1, maxDepth, acc, limit);
    }
  }
}

const server = new McpServer({ name: 'policy-filesystem-server', version: '0.1.0' });

let currentDefault = resolveBase();

server.registerTool(
  'set_filesystem_default',
  {
    description: 'Set the default filesystem directory used for relative paths.',
    inputSchema: z.object({ path: z.string().min(1) }),
},
  async (args: { path: string }) => {
    const { path: newDefault } = args;
    const ctx = readContext();
    const resolved = ensureAllowedOperation(newDefault, 'list', { ...ctx, currentDirectory: currentDefault });
    currentDefault = resolved;
    return { content: [{ type: 'text', text: JSON.stringify({ ok: true, default: currentDefault }) }] };
  },
);

server.registerTool('read_file', {
  description: 'Read a text file subject to policy.',
  inputSchema: z.object({ path: z.string().min(1), encoding: z.string().optional() }),
}, async (args: { path: string; encoding?: string }) => {
  const { path: filePath } = args;
  const ctx = readContext();
  const resolved = ensureAllowedOperation(filePath, 'read', { ...ctx, currentDirectory: currentDefault });
  const stat = fs.statSync(resolved);
  if (stat.size > ctx.policy.defaults.maxReadBytes) throw new Error('Read denied: file too large');
  const text = readTextFile(resolved);
  return { content: [{ type: 'text', text }] };
});

server.registerTool('write_file', {
  description: 'Write a file subject to policy.',
  inputSchema: z.object({
    path: z.string().min(1),
    content: z.string(),
    overwrite: z.boolean().optional().default(false),
    confirmOverwrite: z.boolean().optional().default(false),
  }),
}, async (args: { path: string; content: string; overwrite?: boolean; confirmOverwrite?: boolean }) => {
  const { path: filePath, content, overwrite = false, confirmOverwrite = false } = args;
  const ctx = readContext();
  const resolved = ensureAllowedOperation(filePath, 'write', { ...ctx, currentDirectory: currentDefault });
  const exists = fs.existsSync(resolved);
  if (exists && !overwrite) throw new Error('Write denied: file exists');
  if (exists && ctx.policy.defaults.requireApprovalForOverwrite && !confirmOverwrite) throw new Error('Write denied: overwrite requires confirmation');
  const size = Buffer.byteLength(content, 'utf8');
  if (size > ctx.policy.defaults.maxWriteBytes) throw new Error('Write denied: content too large');
  ensureParentDir(resolved);
  fs.writeFileSync(resolved, content, 'utf8');
  return { content: [{ type: 'text', text: JSON.stringify({ ok: true, path: resolved }) }] };
});

server.registerTool('update_file', {
  description: 'Update a file with full replacement or simple text replace.',
  inputSchema: z.object({
    path: z.string().min(1),
    content: z.string().optional(),
    search: z.string().optional(),
    replace: z.string().optional(),
  }),
}, async (args: { path: string; content?: string; search?: string; replace?: string }) => {
  const { path: filePath, content, search, replace } = args;
  const ctx = readContext();
  const resolved = ensureAllowedOperation(filePath, 'update', { ...ctx, currentDirectory: currentDefault });
  const existing = fs.existsSync(resolved) ? readTextFile(resolved) : '';
  const next = content ?? (search !== undefined && replace !== undefined ? existing.replaceAll(search, replace) : existing);
  if (Buffer.byteLength(next, 'utf8') > ctx.policy.defaults.maxWriteBytes) throw new Error('Update denied: content too large');
  ensureParentDir(resolved);
  fs.writeFileSync(resolved, next, 'utf8');
  return { content: [{ type: 'text', text: JSON.stringify({ ok: true, path: resolved }) }] };
});

server.registerTool('list_files', {
  description: 'List files and directories subject to policy.',
  inputSchema: z.object({ path: z.string().min(1), recursive: z.boolean().optional().default(false), depth: z.number().int().optional() }),
}, async (args: { path: string; recursive?: boolean; depth?: number }) => {
  const { path: dirPath, recursive = false, depth } = args;
  const ctx = readContext();
  const resolved = ensureAllowedOperation(dirPath, 'list', { ...ctx, currentDirectory: currentDefault });
  const stat = fs.statSync(resolved);
  if (!stat.isDirectory()) throw new Error('List denied: not a directory');
  const maxDepth = depth ?? ctx.policy.defaults.maxRecursiveDepth;
  const items: string[] = [];
  if (recursive) {
    listFilesRecursive(resolved, 0, maxDepth, items, ctx.policy.defaults.maxDirectoryEntries);
  } else {
    for (const entry of fs.readdirSync(resolved)) {
      items.push(path.join(resolved, entry));
      if (items.length >= ctx.policy.defaults.maxDirectoryEntries) break;
    }
  }
  return { content: [{ type: 'text', text: JSON.stringify({ ok: true, items }) }] };
});

server.registerTool('delete_file', {
  description: 'Delete a file with confirmation requirement.',
  inputSchema: z.object({ path: z.string().min(1), confirmDelete: z.boolean().optional().default(false) }),
}, async (args: { path: string; confirmDelete?: boolean }) => {
  const { path: filePath, confirmDelete = false } = args;
  const ctx = readContext();
  if (ctx.policy.defaults.requireApprovalForDelete && !confirmDelete) throw new Error('Delete denied: confirmation required');
  const resolved = ensureAllowedOperation(filePath, 'delete', { ...ctx, currentDirectory: currentDefault });
  fs.unlinkSync(resolved);
  return { content: [{ type: 'text', text: JSON.stringify({ ok: true, path: resolved }) }] };
});

server.registerTool('delete_directory', {
  description: 'Delete a directory with confirmation requirement.',
  inputSchema: z.object({ path: z.string().min(1), confirmDelete: z.boolean().optional().default(false) }),
}, async (args: { path: string; confirmDelete?: boolean }) => {
  const { path: dirPath, confirmDelete = false } = args;
  const ctx = readContext();
  if (ctx.policy.defaults.requireApprovalForDelete && !confirmDelete) throw new Error('Delete denied: confirmation required');
  const resolved = ensureAllowedOperation(dirPath, 'delete', { ...ctx, currentDirectory: currentDefault });
  fs.rmSync(resolved, { recursive: true, force: false });
  return { content: [{ type: 'text', text: JSON.stringify({ ok: true, path: resolved }) }] };
});

server.registerTool('create_directory', {
  description: 'Create a directory subject to policy.',
  inputSchema: z.object({ path: z.string().min(1), recursive: z.boolean().optional().default(true) }),
}, async (args: { path: string; recursive?: boolean }) => {
  const { path: dirPath, recursive = true } = args;
  const ctx = readContext();
  const resolved = ensureAllowedOperation(dirPath, 'create', { ...ctx, currentDirectory: currentDefault });
  fs.mkdirSync(resolved, { recursive: recursive ?? true });
  return { content: [{ type: 'text', text: JSON.stringify({ ok: true, path: resolved }) }] };
});

server.registerTool('move_path', {
  description: 'Move a path subject to policy.',
  inputSchema: z.object({ from: z.string().min(1), to: z.string().min(1), overwrite: z.boolean().optional().default(false) }),
}, async (args: { from: string; to: string; overwrite?: boolean }) => {
  const { from, to, overwrite = false } = args;
  const ctx = readContext();
  const src = ensureAllowedOperation(from, 'move', { ...ctx, currentDirectory: currentDefault });
  const dst = ensureAllowedOperation(to, 'move', { ...ctx, currentDirectory: currentDefault });
  if (fs.existsSync(dst) && !overwrite) throw new Error('Move denied: destination exists');
  ensureParentDir(dst);
  fs.renameSync(src, dst);
  return { content: [{ type: 'text', text: JSON.stringify({ ok: true, from: src, to: dst }) }] };
});

server.registerTool('copy_path', {
  description: 'Copy a path subject to policy.',
  inputSchema: z.object({ from: z.string().min(1), to: z.string().min(1), overwrite: z.boolean().optional().default(false) }),
}, async (args: { from: string; to: string; overwrite?: boolean }) => {
  const { from, to, overwrite = false } = args;
  const ctx = readContext();
  const src = ensureAllowedOperation(from, 'copy', { ...ctx, currentDirectory: currentDefault });
  const dst = ensureAllowedOperation(to, 'copy', { ...ctx, currentDirectory: currentDefault });
  if (fs.existsSync(dst) && !overwrite) throw new Error('Copy denied: destination exists');
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.cpSync(src, dst, { recursive: true, force: overwrite });
  } else {
    ensureParentDir(dst);
    fs.copyFileSync(src, dst);
  }
  return { content: [{ type: 'text', text: JSON.stringify({ ok: true, from: src, to: dst }) }] };
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
