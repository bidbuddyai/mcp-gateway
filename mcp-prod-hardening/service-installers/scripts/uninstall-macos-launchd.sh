#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

usage() {
  cat <<'EOF'
Usage: scripts/uninstall-macos-launchd.sh [--dry-run]
EOF
}

dry_run=false
for arg in "$@"; do
  case "$arg" in
    --dry-run) dry_run=true ;;
    -h|--help) usage; exit 0 ;;
    *) echo "unknown arg: $arg" >&2; exit 1 ;;
  esac
done

if [[ ! -f config/app.config.json ]]; then echo "missing config/app.config.json" >&2; exit 1; fi
SERVICE_LABEL="$(node --input-type=module -e 'import fs from "node:fs"; const cfg=JSON.parse(fs.readFileSync("config/app.config.json","utf8")); process.stdout.write(cfg.serviceLabel || `com.local.${cfg.serviceName || `mcp-shell-filesystem-hub-${cfg.machineId || "machine"}`}`);')"
INSTALL_PATH="$HOME/Library/LaunchAgents/${SERVICE_LABEL}.plist"

if $dry_run; then
  echo "dry-run: would unload and remove $INSTALL_PATH"
  exit 0
fi

launchctl bootout "gui/$(id -u)" "$INSTALL_PATH" >/dev/null 2>&1 || true
rm -f "$INSTALL_PATH"
launchctl disable "gui/$(id -u)/${SERVICE_LABEL}" >/dev/null 2>&1 || true
echo "removed $INSTALL_PATH"
