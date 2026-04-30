#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"
fail() { echo "FAIL: $*" >&2; exit 1; }
command -v node >/dev/null || fail "node missing"
command -v npm >/dev/null || fail "npm missing"
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
(( NODE_MAJOR >= 22 )) || fail "node >= 22 required"
[[ -f package-lock.json ]] || fail "package-lock missing"
[[ -d node_modules ]] || fail "node_modules missing"
[[ -x node_modules/.bin/mcp-hub ]] || fail "mcp-hub executable missing"
[[ -x node_modules/.bin/super-shell-mcp ]] || fail "super-shell-mcp executable missing"
[[ -f dist/policy-filesystem-server.js ]] || fail "dist/policy-filesystem-server.js missing"
for f in .env config/access-policy.json config/mcp-servers.json config/app.config.json config/gateway.config.json config/machines.json config/users.json; do [[ -f "$f" ]] || fail "$f missing"; done
for f in config/app.config.example.json config/gateway.config.example.json config/machines.example.json config/users.example.json scripts/setup-wizard.mjs scripts/setup.sh scripts/setup.ps1 scripts/install-linux-systemd.sh scripts/uninstall-linux-systemd.sh scripts/install-macos-launchd.sh scripts/uninstall-macos-launchd.sh scripts/install-windows-task.ps1 scripts/uninstall-windows-task.ps1 scripts/start-windows.ps1 scripts/stop-windows.ps1 scripts/render-service-files.mjs examples/setup.answer.example.json; do [[ -f "$f" ]] || fail "$f missing"; done
grep -q '^ACCESS_POLICY_FILE=' .env || fail "ACCESS_POLICY_FILE missing"
grep -q '^FS_BASE_DIRECTORY=' .env || fail "FS_BASE_DIRECTORY missing"
grep -q '^CUSTOM_SHELL=' .env || fail "CUSTOM_SHELL missing"
[[ -x "$(grep '^CUSTOM_SHELL=' .env | cut -d= -f2-)" || "$(grep '^HOST_OS=' .env | cut -d= -f2-)" == "windows" ]] || fail "CUSTOM_SHELL not executable"
node -e 'for (const f of ["config/access-policy.json","config/mcp-servers.json","config/app.config.json","config/gateway.config.json","config/machines.json","config/users.json"]) JSON.parse(require("fs").readFileSync(f,"utf8"));'
if grep -RIn --exclude='*.bak' --exclude='*.bak.*' --exclude='check.sh' -E '(^|[^A-Za-z0-9_-])(npx|npm exec)([^A-Za-z0-9_-]|$)' package.json config src scripts >/tmp/mcp-hub-runtime-command-check.txt; then
  cat /tmp/mcp-hub-runtime-command-check.txt >&2
  fail "forbidden dynamic package execution reference found"
fi
rm -f /tmp/mcp-hub-runtime-command-check.txt
node --input-type=module <<'NODE'
import fs from 'node:fs';
const app=JSON.parse(fs.readFileSync('config/app.config.json','utf8'));
if (!['local','direct','gateway','hybrid'].includes(app.mode)) throw new Error('invalid app mode');
const gateway=JSON.parse(fs.readFileSync('config/gateway.config.json','utf8'));
if (gateway.allowAnonymousMachines !== false) throw new Error('gateway must not allow anonymous machines');
if (gateway.exposeAdminApi !== false) throw new Error('admin API must be disabled by default');
NODE
echo OK
