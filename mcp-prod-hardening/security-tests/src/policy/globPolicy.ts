import { minimatch } from 'minimatch';

export function matchesGlob(pathValue: string, patterns: string[], caseSensitive = true): boolean {
  return patterns.some((pattern) => minimatch(pathValue, pattern, { dot: true, nocase: !caseSensitive }));
}

export function normalizeGlobPath(pathValue: string): string {
  return pathValue.replace(/\\/g, '/');
}
