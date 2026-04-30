#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"
PORT="${MCP_GATEWAY_PORT:-37474}"
GLOG="/tmp/mcp-gateway-connector-test.gateway.log"
NLOG="/tmp/mcp-gateway-connector-test.node.log"
set -a
# shellcheck disable=SC1091
source .env
set +a
TEST_DIR="$MCP_WORKSPACE/connector-test-$$"
OUTSIDE_DIR="$(mktemp -d)"
rm -rf "$TEST_DIR"
mkdir -p "$TEST_DIR/config"
ln -s "$OUTSIDE_DIR" "$TEST_DIR/escape-link"
echo 'connector-ok' > "$TEST_DIR/connector-read.txt"
POLICY_FILE="$TEST_DIR/access-policy.json"
BASE_POLICY_FILE="$ROOT_DIR/config/access-policy.json" DENIED_CONFIG_DIR="$TEST_DIR/config" POLICY_FILE="$POLICY_FILE" node --input-type=module <<'NODE'
import fs from 'node:fs';
const policy = JSON.parse(fs.readFileSync(process.env.BASE_POLICY_FILE, 'utf8'));
policy.defaults.maxWriteBytes = 32;
policy.filesystem.deniedPaths = [...policy.filesystem.deniedPaths, process.env.DENIED_CONFIG_DIR];
fs.writeFileSync(process.env.POLICY_FILE, JSON.stringify(policy, null, 2));
NODE
MCP_GATEWAY_PORT="$PORT" MCP_GATEWAY_HOST=127.0.0.1 ACCESS_POLICY_FILE="$POLICY_FILE" MCP_INSTALL_DIR="$ROOT_DIR" node dist/gateway-server.js >"$GLOG" 2>&1 &
GPID=$!
NPID=""
cleanup(){ if [ -n "${NPID:-}" ]; then kill "$NPID" 2>/dev/null || true; fi; kill "$GPID" 2>/dev/null || true; wait ${NPID:-} "$GPID" 2>/dev/null || true; rm -rf "$TEST_DIR" "$OUTSIDE_DIR" 2>/dev/null || true; }
trap cleanup EXIT
for _ in $(seq 1 80); do grep -q 'Node Connector' "$GLOG" && break; kill -0 "$GPID" 2>/dev/null || { cat "$GLOG"; exit 1; }; sleep 0.1; done
MCP_GATEWAY_URL="ws://127.0.0.1:$PORT/node-connector" ACCESS_POLICY_FILE="$POLICY_FILE" MCP_INSTALL_DIR="$ROOT_DIR" node dist/machine-node.js >"$NLOG" 2>&1 &
NPID=$!
for _ in $(seq 1 80); do grep -q 'enrolled' "$GLOG" && break; kill -0 "$NPID" 2>/dev/null || { cat "$NLOG"; exit 1; }; sleep 0.1; done
INIT_HEADERS="/tmp/mcp-connector-init.headers"
INIT_BODY="/tmp/mcp-connector-init.body"
curl -sS -D "$INIT_HEADERS" -o "$INIT_BODY" -X POST "http://127.0.0.1:$PORT/mcp" -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' --data '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"connector-test","version":"0.1.0"}}}'
SESSION_ID="$(tr -d '\r' < "$INIT_HEADERS" | awk 'BEGIN{IGNORECASE=1} /^mcp-session-id:/ {print $2}')"
[ -n "$SESSION_ID" ] || { cat "$INIT_HEADERS"; cat "$INIT_BODY"; cat "$GLOG"; exit 1; }
call_tool(){
  local name="$1"
  local args_json="$2"
  local expect="$3"
  node --input-type=module <<NODE >/tmp/mcp-connector-call.json
const body = { jsonrpc: '2.0', id: Math.floor(Math.random()*1000000), method: 'tools/call', params: { name: '$name', arguments: $args_json } };
process.stdout.write(JSON.stringify(body));
NODE
  curl -sS -D /tmp/mcp-connector-call.headers -o /tmp/mcp-connector-call.body -X POST "http://127.0.0.1:$PORT/mcp" -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' -H "mcp-session-id: $SESSION_ID" --data-binary @/tmp/mcp-connector-call.json
  grep -q "$expect" /tmp/mcp-connector-call.body || { echo "expected $expect from $name"; cat /tmp/mcp-connector-call.headers; cat /tmp/mcp-connector-call.body; cat "$GLOG"; cat "$NLOG"; exit 1; }
}
fail_tool(){
  local name="$1"
  local args_json="$2"
  local expect="$3"
  node --input-type=module <<NODE >/tmp/mcp-connector-call.json
const body = { jsonrpc: '2.0', id: Math.floor(Math.random()*1000000), method: 'tools/call', params: { name: '$name', arguments: $args_json } };
process.stdout.write(JSON.stringify(body));
NODE
  curl -sS -D /tmp/mcp-connector-call.headers -o /tmp/mcp-connector-call.body -X POST "http://127.0.0.1:$PORT/mcp" -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' -H "mcp-session-id: $SESSION_ID" --data-binary @/tmp/mcp-connector-call.json
  grep -q "$expect" /tmp/mcp-connector-call.body || { echo "expected failure $expect from $name"; cat /tmp/mcp-connector-call.headers; cat /tmp/mcp-connector-call.body; cat "$GLOG"; cat "$NLOG"; exit 1; }
}
MID_JSON="$(node -e 'process.stdout.write(JSON.stringify(process.env.MCP_MACHINE_ID))')"
WS_JSON="$(TEST_DIR="$TEST_DIR" node -e 'process.stdout.write(JSON.stringify(process.env.TEST_DIR))')"
call_tool filesystem__read_file "{\"machineId\":$MID_JSON,\"path\":$WS_JSON+\"/connector-read.txt\"}" connector-ok
call_tool filesystem__write_file "{\"machineId\":$MID_JSON,\"path\":$WS_JSON+\"/write.txt\",\"content\":\"write-ok\"}" write.txt
call_tool filesystem__read_file "{\"machineId\":$MID_JSON,\"path\":$WS_JSON+\"/write.txt\"}" write-ok
fail_tool filesystem__write_file "{\"machineId\":$MID_JSON,\"path\":$WS_JSON+\"/.env\",\"content\":\"nope\"}" denied
call_tool filesystem__update_file "{\"machineId\":$MID_JSON,\"path\":$WS_JSON+\"/write.txt\",\"search\":\"write\",\"replace\":\"update\",\"confirmOverwrite\":true}" write.txt
call_tool filesystem__read_file "{\"machineId\":$MID_JSON,\"path\":$WS_JSON+\"/write.txt\"}" update-ok
call_tool filesystem__copy_path "{\"machineId\":$MID_JSON,\"from\":$WS_JSON+\"/write.txt\",\"to\":$WS_JSON+\"/copy.txt\"}" copy.txt
call_tool filesystem__move_path "{\"machineId\":$MID_JSON,\"from\":$WS_JSON+\"/copy.txt\",\"to\":$WS_JSON+\"/moved.txt\"}" moved.txt
call_tool filesystem__create_directory "{\"machineId\":$MID_JSON,\"path\":$WS_JSON+\"/dir-test\"}" dir-test
fail_tool filesystem__delete_file "{\"machineId\":$MID_JSON,\"path\":$WS_JSON+\"/moved.txt\"}" confirmation
call_tool filesystem__delete_file "{\"machineId\":$MID_JSON,\"path\":$WS_JSON+\"/moved.txt\",\"confirmDelete\":true}" moved.txt
call_tool shell__get_platform_info "{\"machineId\":$MID_JSON}" platform
call_tool shell__execute_command "{\"machineId\":$MID_JSON,\"command\":\"pwd\",\"workingDirectory\":$WS_JSON}" stdout
fail_tool shell__execute_command "{\"machineId\":$MID_JSON,\"command\":\"curl http://example.com\",\"workingDirectory\":$WS_JSON}" denied

echo "Security tests: machineId variants"
# Missing machineId
fail_tool filesystem__read_file "{\"path\":$WS_JSON+\"/connector-read.txt\"}" "machineId"
# Unknown machineId
fail_tool filesystem__read_file "{\"machineId\":\"unknown-machine-123\",\"path\":$WS_JSON+\"/connector-read.txt\"}" "unknown machineId"
# Disconnected machineId (m2 in gateway-test.sh scenario, but here we can simulate by using a name that is configured but not connected)
# In this test environment, only our $MID_JSON is connected.
# Let's try to find another machine in machines.json if any.
fail_tool filesystem__read_file "{\"machineId\":\"configured-but-offline\",\"path\":$WS_JSON+\"/connector-read.txt\"}" "machineId is not connected"

echo OK
