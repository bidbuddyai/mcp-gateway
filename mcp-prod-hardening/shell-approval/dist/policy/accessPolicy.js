import fs from 'node:fs';
import path from 'node:path';
import { accessPolicySchema } from './schema.js';
import { isCaseSensitiveForOs, normalizePathForOs, pathApiFor } from './platformPaths.js';
import { matchesGlob, normalizeGlobPath } from './globPolicy.js';
export function loadAccessPolicy(policyPath) {
    const raw = fs.readFileSync(policyPath, 'utf8');
    const parsed = JSON.parse(raw);
    return accessPolicySchema.parse(parsed);
}
export function resolveTemplateValue(value, ctx) {
    return value
        .replaceAll('${HOME}', ctx.userHome)
        .replaceAll('${USER_HOME}', ctx.userHome)
        .replaceAll('${MCP_WORKSPACE}', ctx.workspaceDir)
        .replaceAll('${MCP_INSTALL_DIR}', ctx.installDir)
        .replaceAll('${APPDATA}', ctx.appData ?? '')
        .replaceAll('${LOCALAPPDATA}', ctx.localAppData ?? '')
        .replaceAll('\\\\', '\\');
}
export function resolvePolicyPath(input, ctx) {
    const os = ctx.hostOs;
    const p = pathApiFor(os);
    const expanded = resolveTemplateValue(input, ctx);
    const base = ctx.currentDirectory ?? ctx.fsBaseDirectory;
    if (p.isAbsolute(expanded))
        return p.normalize(expanded);
    return p.normalize(p.resolve(base, expanded));
}
function rulePath(rule, ctx) {
    return resolvePolicyPath(rule.path, ctx);
}
function pathWithin(child, parent, caseSensitive) {
    const normalize = (v) => (caseSensitive ? v : v.toLowerCase());
    const c = normalize(child);
    const p = normalize(parent);
    return c === p || c.startsWith(p.endsWith(path.sep) ? p : `${p}${path.sep}`);
}
function nearestExistingParent(candidate) {
    let current = candidate;
    while (!fs.existsSync(current)) {
        const parent = path.dirname(current);
        if (parent === current)
            break;
        current = parent;
    }
    return current;
}
function fileModeAllows(rule, op) {
    return rule.permissions.includes(op);
}
export function validateFilesystemPath(inputPath, op, ctx) {
    const os = ctx.hostOs;
    const p = pathApiFor(os);
    const caseSensitive = isCaseSensitiveForOs(os, ctx.policy.defaults.caseSensitive);
    const normalizedInput = normalizePathForOs(os, resolvePolicyPath(inputPath, ctx));
    const parentForEscape = nearestExistingParent(normalizedInput);
    let resolvedPath = normalizedInput;
    try {
        resolvedPath = fs.realpathSync.native(parentForEscape === normalizedInput && fs.existsSync(normalizedInput) ? normalizedInput : parentForEscape);
    }
    catch {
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
export function validateRecursiveDepth(depth, ctx) {
    if (depth > ctx.policy.defaults.maxRecursiveDepth) {
        return { ok: false, reason: 'Recursive depth exceeds policy limit' };
    }
    return { ok: true };
}
export function validateDirectoryEntryCount(count, ctx) {
    if (count > ctx.policy.defaults.maxDirectoryEntries) {
        return { ok: false, reason: 'Directory entry count exceeds policy limit' };
    }
    return { ok: true };
}
export function validateReadSize(size, ctx) {
    if (size > ctx.policy.defaults.maxReadBytes) {
        return { ok: false, reason: 'Read size exceeds policy limit' };
    }
    return { ok: true };
}
export function validateWriteSize(size, ctx) {
    if (size > ctx.policy.defaults.maxWriteBytes) {
        return { ok: false, reason: 'Write size exceeds policy limit' };
    }
    return { ok: true };
}
export function ensureAllowedOperation(pathValue, op, ctx) {
    const result = validateFilesystemPath(pathValue, op, ctx);
    if (!result.ok || !result.resolvedPath) {
        throw new Error(result.reason ?? 'Filesystem operation denied');
    }
    return result.resolvedPath;
}
//# sourceMappingURL=accessPolicy.js.map