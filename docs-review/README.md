# MCP Shell Filesystem Hub

A reusable, cross-platform MCP system for shell and policy-gated filesystem access.

The design supports one-machine local use and a multi-machine Gateway architecture similar to Desktop Commander, but with explicit local policy enforcement and reusable setup.

## Components

- **Gateway**: public MCP endpoint and router for remote clients.
- **Machine Node**: background service on a Windows, macOS, or Linux machine that owns filesystem and shell access for that machine.
- **Node Connector**: outbound connection from a Machine Node to a Gateway.
- **Machine Registry**: configured/enrolled machines and authorization metadata.
- **Policy Engine**: local filesystem and shell policy enforcement.

## Modes

- `local`: Machine Node and client run on the same machine.
- `direct`: one Machine Node is exposed through a TLS/auth reverse proxy.
- `gateway`: a Gateway exposes one `/mcp` endpoint and routes by `machineId`.
- `hybrid`: local endpoint plus Gateway enrollment.

## Current implementation status

Implemented:

- TypeScript Policy Engine and policy-gated filesystem MCP server.
- `mcp-hub` + `super-shell-mcp` local aggregation.
- Config-first JSON layout and setup wizard scaffold.
- Linux local-mode build/check/policy/smoke gates.
- Gateway/Machine Node design docs and Machine Registry config.

Scaffolded/planned:

- WebSocket Node Connector transport for Machine Node enrollment and routed filesystem read/write/update/list/create/delete/move/copy forwarding plus conservative shell platform-info/execute-command forwarding.
- Gateway Streamable HTTP `/mcp` endpoint with Machine Registry tools and WebSocket Node Connector forwarding for filesystem read/list; production ChatGPT compatibility still requires public HTTPS deployment and OAuth-compatible auth.
- Full service installers for each OS beyond templates/wrappers.

## No runtime dynamic package bootstrapping

Production start uses local installed binaries and compiled output. Runtime paths must not use dynamic package execution.

## Setup

Interactive:

```bash
bash scripts/setup.sh
```

Non-interactive:

```bash
node scripts/setup-wizard.mjs --config examples/setup.answer.example.json --yes
```

Windows:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/setup.ps1
```

## Verification

```bash
npm install
npm run build
npm run check
npm run policy-check
npm run policy-test
npm run smoke-test
```

## ChatGPT compatibility

Development status: not currently verified as production-compatible with ChatGPT. ChatGPT requires a remote trusted-HTTPS `/mcp` endpoint, not localhost. This project has a local Streamable HTTP Gateway transport test, but production ChatGPT support still requires public deployment, trusted TLS, and OAuth-compatible auth validation.

See `docs/COMPATIBILITY.md`.
