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
rm -rf "$TEST_DIR"
mkdir -p "$TEST_DIR"
json_quote(){ node --input-type=module -e "process.stdout.write(JSON.stringify(process.argv[1]))" "$1"; }
CONNECTOR_READ_JSON="$(json_quote "$TEST_DIR/connector-read.txt")"
WRITE_JSON="$(json_quote "$TEST_DIR/write.txt")"
COPY_JSON="$(json_quote "$TEST_DIR/copy.txt")"
MOVED_JSON="$(json_quote "$TEST_DIR/moved.txt")"
DIR_JSON="$(json_quote "$TEST_DIR/dir-test")"
LARGE_OUTPUT_JSON="$(json_quote "$TEST_DIR/large-output.txt")"
node --input-type=module -e "import fs from 'node:fs'; fs.writeFileSync(process.argv[1], 'x'.repeat(50000), 'utf8');" "$TEST_DIR/large-output.txt"
echo 'connector-ok' > "$TEST_DIR/connector-read.txt"
MCP_GATEWAY_PORT="$PORT" MCP_GATEWAY_HOST=127.0.0.1 MCP_INSTALL_DIR="$ROOT_DIR" node dist/gateway-server.js >"$GLOG" 2>&1 &
GPID=$!
NPID=""
cleanup(){ if [ -n "${NPID:-}" ]; then kill "$NPID" 2>/dev/null || true; fi; kill "$GPID" 2>/dev/null || true; wait ${NPID:-} "$GPID" 2>/dev/null || true; }
trap cleanup EXIT
for _ in $(seq 1 80); do grep -q 'Node Connector' "$GLOG" && break; kill -0 "$GPID" 2>/dev/null || { cat "$GLOG"; exit 1; }; sleep 0.1; done
MCP_GATEWAY_URL="ws://127.0.0.1:$PORT/node-connector" MCP_INSTALL_DIR="$ROOT_DIR" node dist/machine-node.js >"$NLOG" 2>&1 &
NPID=$!
sleep 1
INIT_HEADERS="/tmp/mcp-connector-init.headers"
INIT_BODY="/tmp/mcp-connector-init.body"
curl -sS -D "$INIT_HEADERS" -o "$INIT_BODY" -X POST "http://127.0.0.1:$PORT/mcp" -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' --data '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"connector-test","version":"0.1.0"}}}'
SESSION_ID="$(tr -d '\r' < "$INIT_HEADERS" | awk 'BEGIN{IGNORECASE=1} /^mcp-session-id:/ {print $2}')"
[ -n "$SESSION_ID" ] || { cat "$INIT_HEADERS"; cat "$INIT_BODY"; cat "$GLOG"; exit 1; }
call_tool(){
  local name="$1"
  local args_json="$2"
  local out_file="$3"
  TOOL_NAME="$name" ARGS_JSON="$args_json" node --input-type=module <<'NODE' >"$out_file.request"
const body = {
  jsonrpc: '2.0',
  id: Math.floor(Math.random() * 1000000),
  method: 'tools/call',
  params: { name: process.env.TOOL_NAME, arguments: JSON.parse(process.env.ARGS_JSON || '{}') },
};
process.stdout.write(JSON.stringify(body));
NODE
  curl -sS -D "$out_file.headers" -o "$out_file" -X POST "http://127.0.0.1:$PORT/mcp" -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' -H "mcp-session-id: $SESSION_ID" --data-binary @"$out_file.request"
}
response_text(){
  node --input-type=module - "$1" <<'NODE'
import fs from 'node:fs';
const raw = fs.readFileSync(process.argv[2], 'utf8');
const dataLine = raw.split(/\r?\n/).find((line) => line.startsWith('data: '));
if (!dataLine) {
  process.stdout.write(`ERROR:no data line: ${raw.slice(0, 200)}`);
  process.exit(0);
}
const body = JSON.parse(dataLine.slice(6));
if (body.error) {
  process.stdout.write(`ERROR:${body.error.message || body.error.code || 'unknown'}`);
  process.exit(0);
}
const text = body.result?.content?.find((item) => item.type === 'text')?.text ?? '';
process.stdout.write(text);
NODE
}
assert_contains(){
  local haystack="$1"
  local needle="$2"
  local label="$3"
  if [[ "$haystack" != *"$needle"* ]]; then
    echo "expected $label to contain: $needle"
    exit 1
  fi
}
MID_JSON="$(node -e 'process.stdout.write(JSON.stringify(process.env.MCP_MACHINE_ID))')"
WS_JSON="$(TEST_DIR="$TEST_DIR" node -e 'process.stdout.write(JSON.stringify(process.env.TEST_DIR))')"
call_tool filesystem__read_file "{\"machineId\":$MID_JSON,\"path\":$CONNECTOR_READ_JSON}" /tmp/mcp-connector-read.json
READ_TEXT="$(response_text /tmp/mcp-connector-read.json)"
assert_contains "$READ_TEXT" 'connector-ok' 'connector read'
call_tool filesystem__write_file "{\"machineId\":$MID_JSON,\"path\":$WRITE_JSON,\"content\":\"write-ok\"}" /tmp/mcp-connector-write.json
WRITE_TEXT="$(response_text /tmp/mcp-connector-write.json)"
assert_contains "$WRITE_TEXT" 'write.txt' 'connector write'
call_tool filesystem__read_file "{\"machineId\":$MID_JSON,\"path\":$WRITE_JSON}" /tmp/mcp-connector-write-read.json
WRITE_READ_TEXT="$(response_text /tmp/mcp-connector-write-read.json)"
assert_contains "$WRITE_READ_TEXT" 'write-ok' 'connector read back'
call_tool filesystem__update_file "{\"machineId\":$MID_JSON,\"path\":$WRITE_JSON,\"search\":\"write\",\"replace\":\"update\",\"confirmOverwrite\":true}" /tmp/mcp-connector-update.json
UPDATE_TEXT="$(response_text /tmp/mcp-connector-update.json)"
assert_contains "$UPDATE_TEXT" 'write.txt' 'connector update'
call_tool filesystem__read_file "{\"machineId\":$MID_JSON,\"path\":$WRITE_JSON}" /tmp/mcp-connector-updated-read.json
UPDATED_READ_TEXT="$(response_text /tmp/mcp-connector-updated-read.json)"
assert_contains "$UPDATED_READ_TEXT" 'update-ok' 'connector updated read'
call_tool filesystem__copy_path "{\"machineId\":$MID_JSON,\"from\":$WRITE_JSON,\"to\":$COPY_JSON}" /tmp/mcp-connector-copy.json
COPY_TEXT="$(response_text /tmp/mcp-connector-copy.json)"
assert_contains "$COPY_TEXT" 'copy.txt' 'connector copy'
call_tool filesystem__move_path "{\"machineId\":$MID_JSON,\"from\":$COPY_JSON,\"to\":$MOVED_JSON}" /tmp/mcp-connector-move.json
MOVE_TEXT="$(response_text /tmp/mcp-connector-move.json)"
assert_contains "$MOVE_TEXT" 'moved.txt' 'connector move'
call_tool filesystem__create_directory "{\"machineId\":$MID_JSON,\"path\":$DIR_JSON}" /tmp/mcp-connector-mkdir.json
MKDIR_TEXT="$(response_text /tmp/mcp-connector-mkdir.json)"
assert_contains "$MKDIR_TEXT" 'dir-test' 'connector mkdir'
call_tool filesystem__delete_file "{\"machineId\":$MID_JSON,\"path\":$MOVED_JSON}" /tmp/mcp-connector-delete-denied.json
DELETE_DENIED_TEXT="$(response_text /tmp/mcp-connector-delete-denied.json)"
assert_contains "$DELETE_DENIED_TEXT" 'confirmation required' 'connector delete denial'
call_tool filesystem__delete_file "{\"machineId\":$MID_JSON,\"path\":$MOVED_JSON,\"confirmDelete\":true}" /tmp/mcp-connector-delete.json
DELETE_TEXT="$(response_text /tmp/mcp-connector-delete.json)"
assert_contains "$DELETE_TEXT" 'moved.txt' 'connector delete'
call_tool shell__get_platform_info "{\"machineId\":$MID_JSON}" /tmp/mcp-connector-platform.json
PLATFORM_TEXT="$(response_text /tmp/mcp-connector-platform.json)"
assert_contains "$PLATFORM_TEXT" 'platform' 'platform info'
call_tool shell__execute_command "{\"machineId\":$MID_JSON,\"command\":\"pwd\",\"workingDirectory\":$WS_JSON}" /tmp/mcp-connector-shell-safe.json
SAFE_TEXT="$(response_text /tmp/mcp-connector-shell-safe.json)"
assert_contains "$SAFE_TEXT" 'stdout' 'safe shell output'
assert_contains "$SAFE_TEXT" "$TEST_DIR" 'safe shell cwd'
call_tool shell__execute_command "{\"machineId\":$MID_JSON,\"command\":\"pwd && ls\",\"workingDirectory\":$WS_JSON}" /tmp/mcp-connector-shell-queued.json
QUEUED_TEXT="$(response_text /tmp/mcp-connector-shell-queued.json)"
assert_contains "$QUEUED_TEXT" '"queued":true' 'queued shell output'
QUEUED_COMMAND_ID="$(node --input-type=module - /tmp/mcp-connector-shell-queued.json <<'NODE'
import fs from 'node:fs';
const raw = fs.readFileSync(process.argv[2], 'utf8');
const dataLine = raw.split(/\r?\n/).find((line) => line.startsWith('data: '));
const body = JSON.parse(dataLine.slice(6));
const parsed = JSON.parse(body.result.content[0].text);
process.stdout.write(parsed.commandId);
NODE
)"
call_tool shell__get_pending_commands "{\"machineId\":$MID_JSON}" /tmp/mcp-connector-shell-pending.json
PENDING_TEXT="$(response_text /tmp/mcp-connector-shell-pending.json)"
assert_contains "$PENDING_TEXT" "$QUEUED_COMMAND_ID" 'pending command listing'
call_tool shell__approve_command "{\"machineId\":$MID_JSON,\"commandId\":\"$QUEUED_COMMAND_ID\"}" /tmp/mcp-connector-shell-approved.json
APPROVED_TEXT="$(response_text /tmp/mcp-connector-shell-approved.json)"
assert_contains "$APPROVED_TEXT" '"approved":true' 'approved shell output'
assert_contains "$APPROVED_TEXT" "$TEST_DIR" 'approved shell output'
call_tool shell__execute_command "{\"machineId\":$MID_JSON,\"command\":\"pwd || whoami\",\"workingDirectory\":$WS_JSON}" /tmp/mcp-connector-shell-deny-queued.json
DENY_QUEUE_TEXT="$(response_text /tmp/mcp-connector-shell-deny-queued.json)"
assert_contains "$DENY_QUEUE_TEXT" '"queued":true' 'deny queued shell output'
DENY_COMMAND_ID="$(node --input-type=module - /tmp/mcp-connector-shell-deny-queued.json <<'NODE'
import fs from 'node:fs';
const raw = fs.readFileSync(process.argv[2], 'utf8');
const dataLine = raw.split(/\r?\n/).find((line) => line.startsWith('data: '));
const body = JSON.parse(dataLine.slice(6));
const parsed = JSON.parse(body.result.content[0].text);
process.stdout.write(parsed.commandId);
NODE
)"
call_tool shell__deny_command "{\"machineId\":$MID_JSON,\"commandId\":\"$DENY_COMMAND_ID\",\"reason\":\"test deny\"}" /tmp/mcp-connector-shell-denied.json
DENIED_TEXT="$(response_text /tmp/mcp-connector-shell-denied.json)"
assert_contains "$DENIED_TEXT" '"denied":true' 'denied shell output'
call_tool shell__execute_command "{\"machineId\":$MID_JSON,\"command\":\"sudo echo nope\",\"workingDirectory\":$WS_JSON}" /tmp/mcp-connector-shell-forbidden.json
FORBIDDEN_TEXT="$(response_text /tmp/mcp-connector-shell-forbidden.json)"
assert_contains "$FORBIDDEN_TEXT" 'forbidden command' 'forbidden shell'
call_tool shell__execute_command "{\"machineId\":$MID_JSON,\"command\":\"cat\",\"workingDirectory\":$WS_JSON}" /tmp/mcp-connector-shell-truncate.json
TRUNCATE_TEXT="$(response_text /tmp/mcp-connector-shell-truncate.json)"
assert_contains "$TRUNCATE_TEXT" '"stdoutTruncated":true' 'truncated shell output'
echo OK
