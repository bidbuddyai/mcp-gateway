import { type AccessPolicy, type PathRule } from './schema.js';
import { type HostOs } from './platformPaths.js';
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
export declare function loadAccessPolicy(policyPath: string): AccessPolicy;
export declare function resolveTemplateValue(value: string, ctx: PolicyContext): string;
export declare function resolvePolicyPath(input: string, ctx: PolicyContext): string;
export declare function validateFilesystemPath(inputPath: string, op: 'read' | 'list' | 'write' | 'create' | 'update' | 'copy' | 'move' | 'delete', ctx: PolicyContext): ValidationResult;
export declare function validateRecursiveDepth(depth: number, ctx: PolicyContext): ValidationResult;
export declare function validateDirectoryEntryCount(count: number, ctx: PolicyContext): ValidationResult;
export declare function validateReadSize(size: number, ctx: PolicyContext): ValidationResult;
export declare function validateWriteSize(size: number, ctx: PolicyContext): ValidationResult;
export declare function ensureAllowedOperation(pathValue: string, op: Parameters<typeof validateFilesystemPath>[1], ctx: PolicyContext): string;
