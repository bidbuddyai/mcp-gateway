#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="$ROOT_DIR/.env"
POLICY_EXAMPLE="$ROOT_DIR/config/access-policy.example.json"
POLICY_JSON="$ROOT_DIR/config/access-policy.json"
SERVERS_TEMPLATE="$ROOT_DIR/config/mcp-servers.template.json"
SERVERS_JSON="$ROOT_DIR/config/mcp-servers.json"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "missing .env: $ENV_FILE" >&2
  exit 1
fi

set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a

INSTALL_BIN="${MCP_INSTALL_DIR}/node_modules/.bin"
export MCP_INSTALL_BIN="$INSTALL_BIN"

render_file() {
  local src="$1" dst="$2"
  local tmp
  tmp="$(mktemp)"
  cp "$src" "$tmp"
  python3 - "$tmp" "$dst" <<'PY'
import os, sys, pathlib
src, dst = sys.argv[1:3]
text = pathlib.Path(src).read_text()
for k, v in os.environ.items():
    text = text.replace('${' + k + '}', v)
pathlib.Path(dst).write_text(text)
PY
  if grep -q '\${[A-Za-z0-9_:-]\+}' "$dst"; then
    echo "unresolved placeholders remain in $dst" >&2
    exit 1
  fi
}

backup_if_exists() {
  local file="$1"
  if [[ -f "$file" ]]; then
    cp "$file" "$file.bak.$(date +%s)"
  fi
}

backup_if_exists "$POLICY_JSON"
backup_if_exists "$SERVERS_JSON"

render_file "$POLICY_EXAMPLE" "$POLICY_JSON"
render_file "$SERVERS_TEMPLATE" "$SERVERS_JSON"

echo "rendered configs"
