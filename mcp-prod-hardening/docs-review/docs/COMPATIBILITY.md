# ChatGPT, Claude, Cursor, Codex, and generic MCP compatibility

## ChatGPT current requirements, checked April 2026

Based on official OpenAI documentation checked during implementation:

- ChatGPT custom MCP connectors require a remote server; local-only MCP servers are not currently supported.
- ChatGPT connector setup expects a public, trusted-CA-signed HTTPS `/mcp` endpoint. Do not assume self-signed certificates will work with production ChatGPT clients.
- Apps SDK supports both Server-Sent Events and Streamable HTTP transports, and recommends Streamable HTTP.
- For authenticated private servers, ChatGPT expects OAuth-style protected resource metadata, OAuth/OIDC discovery, dynamic client registration, PKCE `S256`, and bearer token verification.
- `search` and `fetch` are no longer required for connected servers generally, but company knowledge and deep research use read/fetch style capabilities.
- Write/modify actions are plan and workspace dependent and require confirmation in ChatGPT.

## Current transport status

`mcp-hub` 4.2.1 exposes an MCP endpoint at `/mcp`. Local probing showed SSE-style behavior. If POST `/mcp` returns `404`, this is not a verified Streamable HTTP implementation and must not be represented as fully ChatGPT-native.

For ChatGPT production compatibility, use one of these paths and test against ChatGPT before claiming support:

1. Use the included Gateway Streamable HTTP endpoint or another verified Streamable HTTP Gateway at `/mcp`, exposed through public trusted HTTPS.
2. Verify that the deployed `mcp-hub` version supports ChatGPT's current accepted transport.
3. Use an HTTPS reverse proxy only after transport and auth pass smoke tests.

## Client profile examples

Generated examples use placeholders only. Replace `YOUR_DOMAIN`, `YOUR_BEARER_TOKEN`, and `MACHINE_ID` after running the setup wizard.
