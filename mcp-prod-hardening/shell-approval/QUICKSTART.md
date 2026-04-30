# Quickstart

## Local mode

```bash
npm install
bash scripts/setup.sh
npm run build
npm run check
npm run policy-test
npm run smoke-test
bash scripts/start.sh
```

Local MCP URL:

```text
http://127.0.0.1:37373/mcp
```

## Gateway mode scaffold

Run the wizard and choose `gateway` or `hybrid`:

```bash
node scripts/setup-wizard.mjs --config examples/setup.answer.example.json --yes
```

Gateway mode requires `machineId` for routed tools. Node Connector transport is implemented for Machine Node enrollment plus routed filesystem read/write/update/list/create/delete/move/copy forwarding plus conservative shell platform-info/execute-command forwarding. Write/update/delete/copy/move and conservative shell forwarding are implemented and tested for local connector mode; production hardening still needs persistent registry, enrollment token validation, audit logs, and public auth.

## Re-run wizard

```bash
bash scripts/setup.sh
```

Existing config files are backed up before overwrite.
