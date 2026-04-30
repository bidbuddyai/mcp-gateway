import { minimatch } from 'minimatch';
export function matchesGlob(pathValue, patterns, caseSensitive = true) {
    return patterns.some((pattern) => minimatch(pathValue, pattern, { dot: true, nocase: !caseSensitive }));
}
export function normalizeGlobPath(pathValue) {
    return pathValue.replace(/\\/g, '/');
}
//# sourceMappingURL=globPolicy.js.map