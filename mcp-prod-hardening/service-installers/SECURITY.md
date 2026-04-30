# Security

## Policy Engine authority

The Machine Node owns local shell/filesystem authority. The Policy Engine is authoritative for local allowlist/denylist and shell policy. Gateway authorization is additional and must not weaken local policy.

## Gateway rules

- Authenticate MCP clients.
- Require `machineId` in Gateway mode.
- Enforce user-to-machine authorization.
- Audit log calls by `machineId`.
- Do not expose admin APIs by default.
- Do not directly bypass a Machine Node's local Policy Engine.

## Machine Node rules

- Enforce allowed paths, denied paths, denied globs, read-only globs, and extension blocks.
- Block symlink/junction/path escapes.
- Require confirmation for delete and overwrite.
- Keep shell execution conservative.

## ChatGPT exposure

Do not expose a local Machine Node to the public internet without TLS and auth. For ChatGPT, use a remote HTTPS `/mcp` endpoint and OAuth-compatible authentication where required by official OpenAI docs.
