#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"
echo "OS: $(uname -a 2>/dev/null || echo unknown)"
echo "User: $(id -un 2>/dev/null || whoami)"
echo "Node: $(node -v 2>/dev/null || echo missing)"
echo "npm: $(npm -v 2>/dev/null || echo missing)"
echo "Project: $ROOT_DIR"
echo "Config files:"
ls config/*.json 2>/dev/null || true
echo "MCP binaries:"
ls -l node_modules/.bin/mcp-hub node_modules/.bin/super-shell-mcp 2>/dev/null || true
echo "Port 37373 listeners:"
ss -ltnp 2>/dev/null | grep ':37373' || true
