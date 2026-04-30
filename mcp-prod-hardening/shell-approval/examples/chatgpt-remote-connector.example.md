# ChatGPT remote connector example

ChatGPT requires a remote HTTPS MCP endpoint. Replace placeholders after deployment.

- Connector URL: `https://YOUR_DOMAIN/mcp`
- Authentication: OAuth-compatible private server recommended. If bearer-token reverse proxy auth is used for other clients, verify ChatGPT accepts the configured auth flow before claiming support.
- Machine routing: Gateway mode tools require `machineId`, for example `MACHINE_ID`.
