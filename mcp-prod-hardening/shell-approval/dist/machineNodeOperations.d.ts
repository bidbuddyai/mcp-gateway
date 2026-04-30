export declare function readFileOperation(args: {
    path: string;
    encoding?: string;
}): {
    content: string;
    path: string;
};
export declare function writeFileOperation(args: {
    path: string;
    content: string;
    overwrite?: boolean;
    confirmOverwrite?: boolean;
}): {
    ok: true;
    path: string;
};
export declare function updateFileOperation(args: {
    path: string;
    content?: string;
    search?: string;
    replace?: string;
    confirmOverwrite?: boolean;
}): {
    ok: true;
    path: string;
};
export declare function listFilesOperation(args: {
    path: string;
    recursive?: boolean;
    depth?: number;
}): {
    items: string[];
    path: string;
};
export declare function createDirectoryOperation(args: {
    path: string;
    recursive?: boolean;
}): {
    ok: true;
    path: string;
};
export declare function deleteFileOperation(args: {
    path: string;
    confirmDelete?: boolean;
}): {
    ok: true;
    path: string;
};
export declare function deleteDirectoryOperation(args: {
    path: string;
    confirmDelete?: boolean;
}): {
    ok: true;
    path: string;
};
export declare function movePathOperation(args: {
    from?: string;
    to?: string;
    source?: string;
    destination?: string;
    overwrite?: boolean;
    confirmOverwrite?: boolean;
}): {
    ok: true;
    from: string;
    to: string;
};
export declare function copyPathOperation(args: {
    from?: string;
    to?: string;
    source?: string;
    destination?: string;
    overwrite?: boolean;
    confirmOverwrite?: boolean;
}): {
    ok: true;
    from: string;
    to: string;
};
export declare function executeMachineNodeTool(toolName: string, args: Record<string, unknown>): Promise<unknown>;
