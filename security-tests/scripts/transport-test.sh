#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"
PORT="${MCP_GATEWAY_PORT:-37473}"
LOG="/tmp/mcp-gateway-transport-test.log"
MCP_GATEWAY_PORT="$PORT" MCP_GATEWAY_HOST=127.0.0.1 MCP_INSTALL_DIR="$ROOT_DIR" node dist/gateway-server.js >"$LOG" 2>&1 &
PID=$!
cleanup(){ kill "$PID" 2>/dev/null || true; wait "$PID" 2>/dev/null || true; }
trap cleanup EXIT
for _ in $(seq 1 80); do
  if grep -q 'Gateway Streamable HTTP MCP listening' "$LOG"; then break; fi
  if ! kill -0 "$PID" 2>/dev/null; then cat "$LOG"; exit 1; fi
  sleep 0.1
done
INIT_HEADERS="/tmp/mcp-gateway-init.headers"
INIT_BODY="/tmp/mcp-gateway-init.body"
curl -sS -D "$INIT_HEADERS" -o "$INIT_BODY" -X POST "http://127.0.0.1:$PORT/mcp"   -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream'   --data '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"gateway-transport-test","version":"0.1.0"}}}'
grep -q 'HTTP/1.1 200' "$INIT_HEADERS" || { cat "$INIT_HEADERS"; cat "$INIT_BODY"; exit 1; }
SESSION_ID="$(awk 'BEGIN{IGNORECASE=1} /^mcp-session-id:/ {gsub(//,"",$2); print $2}' "$INIT_HEADERS")"
[ -n "$SESSION_ID" ] || { echo 'missing mcp-session-id'; cat "$INIT_HEADERS"; exit 1; }
curl -sS -D /tmp/mcp-gateway-tools.headers -o /tmp/mcp-gateway-tools.body -X POST "http://127.0.0.1:$PORT/mcp"   -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' -H "mcp-session-id: $SESSION_ID"   --data '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}'
grep -q 'machines__list' /tmp/mcp-gateway-tools.body || { cat /tmp/mcp-gateway-tools.headers; cat /tmp/mcp-gateway-tools.body; cat "$LOG"; exit 1; }
echo OK
