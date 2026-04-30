import path from 'node:path';

export type HostOs = 'linux' | 'macos' | 'windows';

export function detectHostOs(raw: string | undefined): HostOs {
  const value = (raw ?? '').toLowerCase();
  if (value === 'windows') return 'windows';
  if (value === 'macos' || value === 'darwin' || value === 'osx') return 'macos';
  return 'linux';
}

export function pathApiFor(os: HostOs) {
  return os === 'windows' ? path.win32 : path.posix;
}

export function normalizePathForOs(os: HostOs, input: string): string {
  const p = pathApiFor(os);
  return p.normalize(input);
}

export function isCaseSensitiveForOs(os: HostOs, caseSensitive: boolean | 'auto'): boolean {
  if (caseSensitive === 'auto') return os !== 'windows' && os !== 'macos';
  return caseSensitive;
}

export function defaultShellForOs(os: HostOs): string {
  if (os === 'windows') return 'powershell.exe';
  return '/bin/zsh';
}
