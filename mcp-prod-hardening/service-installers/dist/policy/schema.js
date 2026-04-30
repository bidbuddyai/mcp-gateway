import { z } from 'zod';
export const permissionSchema = z.enum(['read', 'list', 'write', 'create', 'update', 'copy', 'move', 'delete']);
export const pathRuleSchema = z.object({
    path: z.string().min(1),
    recursive: z.boolean().default(false),
    permissions: z.array(permissionSchema).default([]),
    note: z.string().optional(),
});
export const accessPolicySchema = z.object({
    version: z.literal(1),
    defaults: z.object({
        denyByDefault: z.boolean(),
        caseSensitive: z.union([z.literal('auto'), z.boolean()]),
        followSymlinks: z.boolean(),
        denyWins: z.boolean(),
        maxReadBytes: z.number().int().positive(),
        maxWriteBytes: z.number().int().positive(),
        maxDirectoryEntries: z.number().int().positive(),
        maxRecursiveDepth: z.number().int().nonnegative(),
        requireApprovalForDelete: z.boolean(),
        requireApprovalForOverwrite: z.boolean(),
    }),
    filesystem: z.object({
        allowedPaths: z.array(pathRuleSchema),
        deniedPaths: z.array(z.string()),
        deniedGlobs: z.array(z.string()),
        readOnlyGlobs: z.array(z.string()),
        writeAllowedExtensions: z.array(z.string()),
        blockedWriteExtensions: z.array(z.string()),
    }),
    shell: z.object({
        defaultSecurityLevel: z.string(),
        safeCommands: z.array(z.string()),
        requiresApprovalCommands: z.array(z.string()),
        forbiddenCommands: z.array(z.string()),
        allowedWorkingDirectories: z.array(z.string()),
        deniedArgumentPatterns: z.array(z.string()),
        networkCommandsRequireApproval: z.boolean(),
        packageManagersRequireApproval: z.boolean(),
        deleteCommandsRequireApproval: z.boolean(),
    }),
});
//# sourceMappingURL=schema.js.map