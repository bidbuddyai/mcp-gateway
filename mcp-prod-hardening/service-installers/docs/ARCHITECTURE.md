# Architecture: Gateway and Machine Nodes

This project is designed as a reusable MCP system, not a one-box personal script.

## Runtime terms

- **Gateway**: the public MCP server/router that remote clients connect to at `/mcp`.
- **Machine Node**: a normal background service running on a Windows, macOS, or Linux machine. It owns that machine's filesystem and shell authority.
- **Node Connector**: the outbound connection from a Machine Node to a Gateway.
- **Machine Registry**: the Gateway's list of enrolled and connected machines.
- **Policy Engine**: local allowlist/denylist and shell command enforcement.

A Machine Node is not an autonomous reasoning worker. It is a local MCP-capable service that executes filesystem and shell operations on its own machine after the Policy Engine permits the action.

## Modes

### Local mode
A Machine Node and MCP endpoint run on the same machine. Local clients can connect to `http://127.0.0.1:37373/mcp`. Good for Claude Desktop, Cursor, Codex, and local testing.

### Direct remote mode
One Machine Node exposes its own `/mcp` endpoint through a reverse proxy. Requires TLS and authentication. Best for one machine.

### Gateway mode
One public Gateway exposes `/mcp`. Multiple Machine Nodes enroll with the Gateway. Tool calls require `machineId`; the Gateway authorizes and routes each call to the selected Machine Node. The Gateway does not directly bypass local filesystem policy.

### Hybrid mode
A Machine Node serves local clients and also enrolls with a Gateway.

## Gateway routing contract

Gateway mode tools include Machine Registry tools such as `machines__list`, `machines__get_status`, `machines__get_capabilities`, `machines__get_policy_summary`, and `machines__ping`.

Gateway-routed tools require a `machineId`, for example `filesystem__read_file(machineId, path)` and `shell__execute_command(machineId, command, workingDirectory, timeout)`.

This repository currently includes the config-first foundation, setup wizard, Machine Registry schema, routing validation scaffold, and generated service installers for Linux systemd, macOS launchd, and Windows Task Scheduler. WebSocket Node Connector transport is implemented for Machine Node enrollment plus routed filesystem read/write/update/list/create/delete/move/copy forwarding plus conservative shell platform-info/execute-command forwarding. Persistent registry, enrollment token validation, audit logs, broader shell approval workflows, and broader installer automation remain extension work.
