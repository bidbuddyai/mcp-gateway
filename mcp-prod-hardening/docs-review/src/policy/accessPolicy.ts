import fs from 'node:fs';
import path from 'node:path';
import { accessPolicySchema, type AccessPolicy, type PathRule } from './schema.js';
import { detectHostOs, isCaseSensitiveForOs, normalizePathForOs, pathApiFor, type HostOs } from './platformPaths.js';
import { matchesGlob, normalizeGlobPath } from './globPolicy.js';

export interface PolicyContext {
  policy: AccessPolicy;
  hostOs: HostOs;
  installDir: string;
  workspaceDir: string;
  userHome: string;
  userProfile?: string;
  appData?: string;
  localAppData?: string;
  fsBaseDirectory: string;
  currentDirectory?: string;
}

export interface ValidationResult {
  ok: boolean;
  reason?: string;
  resolvedPath?: string;
  matchedRule?: PathRule;
}

export function loadAccessPolicy(policyPath: string): AccessPolicy {
  const raw = fs.readFileSync(policyPath, 'utf8');
  const parsed = JSON.parse(raw);
  return accessPolicySchema.parse(parsed);
}

export function resolveTemplateValue(value: string, ctx: PolicyContext): string {
  return value
    .replaceAll('${HOME}', ctx.userHome)
    .replaceAll('${USER_HOME}', ctx.userHome)
    .replaceAll('${MCP_WORKSPACE}', ctx.workspaceDir)
    .replaceAll('${MCP_INSTALL_DIR}', ctx.installDir)
    .replaceAll('${APPDATA}', ctx.appData ?? '')
    .replaceAll('${LOCALAPPDATA}', ctx.localAppData ?? '')
    .replaceAll('\\\\', '\\');
}

export function resolvePolicyPath(input: string, ctx: PolicyContext): string {
  const os = ctx.hostOs;
  const p = pathApiFor(os);
  const expanded = resolveTemplateValue(input, ctx);
  const base = ctx.currentDirectory ?? ctx.fsBaseDirectory;
  if (p.isAbsolute(expanded)) return p.normalize(expanded);
  return p.normalize(p.resolve(base, expanded));
}

function rulePath(rule: PathRule, ctx: PolicyContext): string {
  return resolvePolicyPath(rule.path, ctx);
}

function pathWithin(child: string, parent: string, caseSensitive: boolean): boolean {
  const normalize = (v: string) => (caseSensitive ? v : v.toLowerCase());
  const c = normalize(child);
  const p = normalize(parent);
  return c === p || c.startsWith(p.endsWith(path.sep) ? p : `${p}${path.sep}`);
}

function nearestExistingParent(candidate: string): string {
  let current = candidate;
  while (!fs.existsSync(current)) {
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return current;
}

function fileModeAllows(rule: PathRule, op: string): boolean {
  return rule.permissions.includes(op as never);
}

export function validateFilesystemPath(
  inputPath: string,
  op: 'read' | 'list' | 'write' | 'create' | 'update' | 'copy' | 'move' | 'delete',
  ctx: PolicyContext,
): ValidationResult {
  const os = ctx.hostOs;
  const p = pathApiFor(os);
  const caseSensitive = isCaseSensitiveForOs(os, ctx.policy.defaults.caseSensitive);
  const normalizedInput = normalizePathForOs(os, resolvePolicyPath(inputPath, ctx));
  const parentForEscape = nearestExistingParent(normalizedInput);
  let resolvedPath = normalizedInput;
  try {
    resolvedPath = fs.realpathSync.native(parentForEscape === normalizedInput && fs.existsSync(normalizedInput) ? normalizedInput : parentForEscape);
  } catch {
    resolvedPath = normalizedInput;
  }

  const normalizedCheckPath = normalizePathForOs(os, resolvedPath);
  const finalResolvedPath = normalizePathForOs(os, normalizedInput);
  const deniedPaths = ctx.policy.filesystem.deniedPaths.map((item) => normalizePathForOs(os, resolveTemplateValue(item, ctx)));
  if (deniedPaths.some((denied) => pathWithin(normalizedCheckPath, denied, caseSensitive) || pathWithin(normalizedInput, denied, caseSensitive))) {
    return { ok: false, reason: 'Path is denied by policy', resolvedPath: finalResolvedPath };
  }

  const globCandidatePaths = [normalizeGlobPath(normalizedCheckPath), normalizeGlobPath(normalizedInput)];
  if (globCandidatePaths.some((candidate) => matchesGlob(candidate, ctx.policy.filesystem.deniedGlobs, caseSensitive))) {
    return { ok: false, reason: 'Path matches denied glob', resolvedPath: finalResolvedPath };
  }

  const allowedRules = ctx.policy.filesystem.allowedPaths.map((rule) => ({ rule, path: normalizePathForOs(os, rulePath(rule, ctx)) }));
  const matchingRule = allowedRules.find(({ path: rulePathValue }) => pathWithin(normalizedCheckPath, rulePathValue, caseSensitive) || pathWithin(normalizedInput, rulePathValue, caseSensitive));
  if (!matchingRule && ctx.policy.defaults.denyByDefault) {
    return { ok: false, reason: 'Path is outside allowed roots', resolvedPath: finalResolvedPath };
  }

  if (matchingRule && !fileModeAllows(matchingRule.rule, op)) {
    return { ok: false, reason: `Operation ${op} not allowed on this path`, resolvedPath: finalResolvedPath, matchedRule: matchingRule.rule };
  }

  if (op === 'write' || op === 'create' || op === 'update' || op === 'copy' || op === 'move') {
    const ext = p.extname(normalizedInput).toLowerCase() || p.extname(normalizedCheckPath).toLowerCase();
    if (ctx.policy.filesystem.blockedWriteExtensions.map((e) => e.toLowerCase()).includes(ext)) {
      return { ok: false, reason: 'Blocked write extension', resolvedPath: finalResolvedPath };
    }
    const readOnly = globCandidatePaths.some((candidate) => matchesGlob(candidate, ctx.policy.filesystem.readOnlyGlobs, caseSensitive));
    if (readOnly) {
      return { ok: false, reason: 'Path is read-only by policy', resolvedPath: finalResolvedPath };
    }
  }

  return { ok: true, resolvedPath: finalResolvedPath, matchedRule: matchingRule?.rule };
}

export function validateRecursiveDepth(depth: number, ctx: PolicyContext): ValidationResult {
  if (depth > ctx.policy.defaults.maxRecursiveDepth) {
    return { ok: false, reason: 'Recursive depth exceeds policy limit' };
  }
  return { ok: true };
}

export function validateDirectoryEntryCount(count: number, ctx: PolicyContext): ValidationResult {
  if (count > ctx.policy.defaults.maxDirectoryEntries) {
    return { ok: false, reason: 'Directory entry count exceeds policy limit' };
  }
  return { ok: true };
}

export function validateReadSize(size: number, ctx: PolicyContext): ValidationResult {
  if (size > ctx.policy.defaults.maxReadBytes) {
    return { ok: false, reason: 'Read size exceeds policy limit' };
  }
  return { ok: true };
}

export function validateWriteSize(size: number, ctx: PolicyContext): ValidationResult {
  if (size > ctx.policy.defaults.maxWriteBytes) {
    return { ok: false, reason: 'Write size exceeds policy limit' };
  }
  return { ok: true };
}

export function ensureAllowedOperation(pathValue: string, op: Parameters<typeof validateFilesystemPath>[1], ctx: PolicyContext): string {
  const result = validateFilesystemPath(pathValue, op, ctx);
  if (!result.ok || !result.resolvedPath) {
    throw new Error(result.reason ?? 'Filesystem operation denied');
  }
  return result.resolvedPath;
}
