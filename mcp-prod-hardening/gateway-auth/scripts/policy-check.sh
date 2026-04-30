#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"
node --input-type=module <<'NODE'
import fs from 'node:fs';
const p = JSON.parse(fs.readFileSync('config/access-policy.json', 'utf8'));
if (!p || p.version !== 1) throw new Error('bad policy');
for (const k of ['allowedPaths','deniedPaths','deniedGlobs','readOnlyGlobs','writeAllowedExtensions','blockedWriteExtensions']) {
  if (!Array.isArray(p.filesystem[k])) throw new Error(`missing ${k}`);
}
if (!p.defaults.denyWins) throw new Error('denyWins must be true');
console.log('OK');
NODE
