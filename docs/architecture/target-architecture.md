# Target Architecture: Cross-Platform Remote MCP Gateway

This document outlines the intended design for the hardened MCP Gateway and Machine Node agent, prioritizing cross-platform parity and security.

## Core Design Principles

1.  **Platform Agnostic:** The core logic of both the Gateway and Node agent must remain identical across Linux (Ubuntu), Windows, macOS, and WSL.
2.  **Strict Isolation:** Platform-specific details (shell types, path separators, service managers) must be abstracted and isolated.
3.  **Security by Default:** Conservative defaults for filesystem access and shell execution.
4.  **Auditability:** Comprehensive logging on both the Gateway (routing/auth) and Machine Node (execution).
5.  **Multi-Modal Authentication:** Support for diverse client authentication requirements while maintaining strict isolation between clients and node enrollment.

## System Components

### 1. MCP Gateway (Brain)
- **Role:** Central router for remote MCP clients (ChatGPT, Claude, OpenClaw, etc.).
- **Connectivity:** Exposes HTTPS/SSE for clients; accepts outbound WebSocket connections from Machine Nodes.
- **Responsibility:** Authentication, routing by `machineId`, global audit logging, and policy distribution.

### 2. Machine Node Agent
- **Role:** Execution agent running on the target host (Windows, Linux, etc.).
- **Connectivity:** Connects outbound to the Gateway via WebSocket (bypassing host firewalls).
- **Responsibility:** Local policy enforcement, command execution, filesystem operations, and local audit logging.

## Authentication Model

The gateway supports multiple authentication modes to accommodate various MCP clients:

1.  **OAuth/OpenID Connect:** Preferred for production use with ChatGPT and custom enterprise clients. Supports robust identity management and scoped permissions.
2.  **Static Bearer Tokens:** Intended for local development and private testing environments.
3.  **API-Key-in-URL (Fallback):**
    *   **Use Case:** Clients or environments that cannot send custom HTTP headers.
    *   **Security:** Disabled by default (`ALLOW_URL_API_KEY=false`). Requires explicit opt-in.
    *   **Protection:** Query parameter `?api_key=...` is automatically redacted from all logs (audit, request, error, debug).
    *   **Scoping:** Keys can be restricted by machine ID and functional scope (e.g., `read-only`, `shell-start`).
4.  **Node Enrollment Auth:** Dedicated authentication flow for Machine Nodes. Node tokens are cryptographically distinct from client tokens and cannot be used to issue MCP requests.

## Platform Abstractions

### Filesystem
- Uses `node:path` for OS-aware normalization.
- Handles Windows drive letters and UNC paths specifically in the policy engine.
- Prevents escape via Symlinks (POSIX) and Junctions (Windows).

### Shell Execution
- **Standard Command Mode:** Preferred mode using `spawn` with `shell: false`, passing explicit binary and argument arrays.
- **PowerShell (Windows) / Bash (POSIX):** Fallback shells for raw command execution, separately gated.
- **Job Model:** Commands are treated as asynchronous jobs with support for incremental output, cancellation, and timeouts.
