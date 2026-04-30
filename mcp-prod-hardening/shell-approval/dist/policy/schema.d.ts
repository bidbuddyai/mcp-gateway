import { z } from 'zod';
export declare const permissionSchema: z.ZodEnum<{
    read: "read";
    list: "list";
    write: "write";
    create: "create";
    update: "update";
    copy: "copy";
    move: "move";
    delete: "delete";
}>;
export declare const pathRuleSchema: z.ZodObject<{
    path: z.ZodString;
    recursive: z.ZodDefault<z.ZodBoolean>;
    permissions: z.ZodDefault<z.ZodArray<z.ZodEnum<{
        read: "read";
        list: "list";
        write: "write";
        create: "create";
        update: "update";
        copy: "copy";
        move: "move";
        delete: "delete";
    }>>>;
    note: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
export declare const accessPolicySchema: z.ZodObject<{
    version: z.ZodLiteral<1>;
    defaults: z.ZodObject<{
        denyByDefault: z.ZodBoolean;
        caseSensitive: z.ZodUnion<readonly [z.ZodLiteral<"auto">, z.ZodBoolean]>;
        followSymlinks: z.ZodBoolean;
        denyWins: z.ZodBoolean;
        maxReadBytes: z.ZodNumber;
        maxWriteBytes: z.ZodNumber;
        maxDirectoryEntries: z.ZodNumber;
        maxRecursiveDepth: z.ZodNumber;
        requireApprovalForDelete: z.ZodBoolean;
        requireApprovalForOverwrite: z.ZodBoolean;
    }, z.core.$strip>;
    filesystem: z.ZodObject<{
        allowedPaths: z.ZodArray<z.ZodObject<{
            path: z.ZodString;
            recursive: z.ZodDefault<z.ZodBoolean>;
            permissions: z.ZodDefault<z.ZodArray<z.ZodEnum<{
                read: "read";
                list: "list";
                write: "write";
                create: "create";
                update: "update";
                copy: "copy";
                move: "move";
                delete: "delete";
            }>>>;
            note: z.ZodOptional<z.ZodString>;
        }, z.core.$strip>>;
        deniedPaths: z.ZodArray<z.ZodString>;
        deniedGlobs: z.ZodArray<z.ZodString>;
        readOnlyGlobs: z.ZodArray<z.ZodString>;
        writeAllowedExtensions: z.ZodArray<z.ZodString>;
        blockedWriteExtensions: z.ZodArray<z.ZodString>;
    }, z.core.$strip>;
    shell: z.ZodObject<{
        defaultSecurityLevel: z.ZodString;
        safeCommands: z.ZodArray<z.ZodString>;
        requiresApprovalCommands: z.ZodArray<z.ZodString>;
        forbiddenCommands: z.ZodArray<z.ZodString>;
        allowedWorkingDirectories: z.ZodArray<z.ZodString>;
        deniedArgumentPatterns: z.ZodArray<z.ZodString>;
        networkCommandsRequireApproval: z.ZodBoolean;
        packageManagersRequireApproval: z.ZodBoolean;
        deleteCommandsRequireApproval: z.ZodBoolean;
    }, z.core.$strip>;
}, z.core.$strip>;
export type AccessPolicy = z.infer<typeof accessPolicySchema>;
export type PathRule = z.infer<typeof pathRuleSchema>;
