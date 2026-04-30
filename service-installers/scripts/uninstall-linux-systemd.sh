#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

usage() {
  cat <<'EOF'
Usage: scripts/uninstall-linux-systemd.sh [--dry-run]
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
SERVICE_NAME="$(node --input-type=module -e 'import fs from "node:fs"; const cfg=JSON.parse(fs.readFileSync("config/app.config.json","utf8")); process.stdout.write(cfg.serviceName || `mcp-shell-filesystem-hub-${cfg.machineId || "machine"}`);')"
INSTALL_PATH="${SYSTEMD_UNIT_DIR:-/etc/systemd/system}/${SERVICE_NAME}.service"

if $dry_run; then
  echo "dry-run: would disable and remove $INSTALL_PATH"
  exit 0
fi

if [[ $EUID -ne 0 ]]; then
  echo "uninstalling systemd units requires root; re-run with sudo" >&2
  exit 1
fi

systemctl disable "$SERVICE_NAME.service" >/dev/null 2>&1 || true
rm -f "$INSTALL_PATH"
systemctl daemon-reload
systemctl reset-failed "$SERVICE_NAME.service" >/dev/null 2>&1 || true
echo "removed $INSTALL_PATH"
