import path from 'node:path';
export function detectHostOs(raw) {
    const value = (raw ?? '').toLowerCase();
    if (value === 'windows')
        return 'windows';
    if (value === 'macos' || value === 'darwin' || value === 'osx')
        return 'macos';
    return 'linux';
}
export function pathApiFor(os) {
    return os === 'windows' ? path.win32 : path.posix;
}
export function normalizePathForOs(os, input) {
    const p = pathApiFor(os);
    return p.normalize(input);
}
export function isCaseSensitiveForOs(os, caseSensitive) {
    if (caseSensitive === 'auto')
        return os !== 'windows' && os !== 'macos';
    return caseSensitive;
}
export function defaultShellForOs(os) {
    if (os === 'windows')
        return 'powershell.exe';
    return '/bin/zsh';
}
//# sourceMappingURL=platformPaths.js.map