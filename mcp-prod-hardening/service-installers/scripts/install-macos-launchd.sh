#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

usage() {
  cat <<'EOF'
Usage: scripts/install-macos-launchd.sh [--dry-run] [--validate]
EOF
}

dry_run=false
validate=false
for arg in "$@"; do
  case "$arg" in
    --dry-run) dry_run=true ;;
    --validate) validate=true ;;
    -h|--help) usage; exit 0 ;;
    *) echo "unknown arg: $arg" >&2; exit 1 ;;
  esac
done

if [[ ! -f .env ]]; then echo "missing .env: $ROOT_DIR/.env" >&2; exit 1; fi
node scripts/render-service-files.mjs >/tmp/mcp-service-install-macos.json
SERVICE_LABEL="$(node --input-type=module -e 'import fs from "node:fs"; const cfg=JSON.parse(fs.readFileSync("config/app.config.json","utf8")); process.stdout.write(cfg.serviceLabel || `com.local.${cfg.serviceName || `mcp-shell-filesystem-hub-${cfg.machineId || "machine"}`}`);')"
PLIST_PATH="service/launchd/${SERVICE_LABEL}.plist"
INSTALL_PATH="$HOME/Library/LaunchAgents/${SERVICE_LABEL}.plist"

if $validate; then
  plutil -lint "$PLIST_PATH"
fi

if $dry_run; then
  cat "$PLIST_PATH"
  echo "dry-run: would install to $INSTALL_PATH"
  exit 0
fi

mkdir -p "$HOME/Library/LaunchAgents"
cp "$PLIST_PATH" "$INSTALL_PATH"
launchctl bootout "gui/$(id -u)" "$INSTALL_PATH" >/dev/null 2>&1 || true
launchctl bootstrap "gui/$(id -u)" "$INSTALL_PATH"
launchctl enable "gui/$(id -u)/${SERVICE_LABEL}"
echo "installed $INSTALL_PATH"
