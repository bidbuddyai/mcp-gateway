import path from 'node:path';
export type HostOs = 'linux' | 'macos' | 'windows';
export declare function detectHostOs(raw: string | undefined): HostOs;
export declare function pathApiFor(os: HostOs): path.PlatformPath;
export declare function normalizePathForOs(os: HostOs, input: string): string;
export declare function isCaseSensitiveForOs(os: HostOs, caseSensitive: boolean | 'auto'): boolean;
export declare function defaultShellForOs(os: HostOs): string;
