#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"
source .env
exec ./node_modules/.bin/mcp-hub --port "$MCP_HUB_PORT" --config "$ROOT_DIR/config/mcp-servers.json"
