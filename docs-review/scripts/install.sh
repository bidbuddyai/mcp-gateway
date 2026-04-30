#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if ! command -v node >/dev/null 2>&1; then echo "node missing" >&2; exit 1; fi
if ! command -v npm >/dev/null 2>&1; then echo "npm missing" >&2; exit 1; fi
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if (( NODE_MAJOR < 22 )); then echo "node >= 22 required" >&2; exit 1; fi

if [[ ! -f .env ]]; then cp .env.example .env; fi

HOST_OS="linux"
USER_HOME="${HOME}"
INSTALL_DIR="/opt/mcp-shell-filesystem-hub"
WORKSPACE="/tmp/mcp-workspace"
DEFAULT_SHELL="/bin/bash"
CUSTOM_SHELL="${SHELL:-/bin/bash}"
if [[ -x /bin/zsh ]]; then DEFAULT_SHELL="/bin/zsh"; fi

sed -i \
  -e "s|^MCP_INSTALL_DIR=.*|MCP_INSTALL_DIR=${INSTALL_DIR}|" \
  -e "s|^MCP_RUNTIME_USER=.*|MCP_RUNTIME_USER=$(id -un)|" \
  -e "s|^USER_HOME=.*|USER_HOME=${USER_HOME}|" \
  -e "s|^FS_BASE_DIRECTORY=.*|FS_BASE_DIRECTORY=${WORKSPACE}|" \
  -e "s|^ACCESS_POLICY_FILE=.*|ACCESS_POLICY_FILE=${INSTALL_DIR}/config/access-policy.json|" \
  -e "s|^MCP_WORKSPACE=.*|MCP_WORKSPACE=${WORKSPACE}|" \
  -e "s|^CUSTOM_SHELL=.*|CUSTOM_SHELL=${CUSTOM_SHELL}|" \
  -e "s|^HOST_OS=.*|HOST_OS=${HOST_OS}|" \
  .env

mkdir -p "$WORKSPACE" "$HOME/projects"
npm install
npm run build
bash "$ROOT_DIR/scripts/render-config.sh"
echo "install complete; start with bash scripts/start.sh"
