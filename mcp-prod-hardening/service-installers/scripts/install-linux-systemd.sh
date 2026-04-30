#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

usage() {
  cat <<'EOF'
Usage: scripts/install-linux-systemd.sh [--dry-run] [--validate]

Generates the systemd unit from the generated config and installs it.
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
if [[ ! -f config/app.config.json ]]; then echo "missing config/app.config.json" >&2; exit 1; fi
node scripts/render-service-files.mjs >/tmp/mcp-service-install-linux.json
SERVICE_NAME="$(node --input-type=module -e 'import fs from "node:fs"; const cfg=JSON.parse(fs.readFileSync("config/app.config.json","utf8")); process.stdout.write(cfg.serviceName || `mcp-shell-filesystem-hub-${cfg.machineId || "machine"}`);')"
UNIT_PATH="service/systemd/${SERVICE_NAME}.service"
INSTALL_PATH="${SYSTEMD_UNIT_DIR:-/etc/systemd/system}/${SERVICE_NAME}.service"

if $validate; then
  systemd-analyze verify "$UNIT_PATH"
fi

if $dry_run; then
  cat "$UNIT_PATH"
  echo "dry-run: would install to $INSTALL_PATH"
  exit 0
fi

if [[ $EUID -ne 0 ]]; then
  echo "installing systemd units requires root; re-run with sudo" >&2
  exit 1
fi

install -D -m 0644 "$UNIT_PATH" "$INSTALL_PATH"
systemctl daemon-reload
systemctl enable "$SERVICE_NAME.service"
echo "installed $INSTALL_PATH"
