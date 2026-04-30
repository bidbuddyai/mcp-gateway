# Known Security Risks

This document summarizes the current security posture and identified risks in the `mcp-prod-hardening` codebase. These risks are the primary drivers for the hardening stages.

## 1. Shell & Command Execution

### Raw Shell Execution (High)
The current `executeShellOperation` uses `spawn` with shell parsing enabled (`-lc`). This allows for trivial command injection using shell metacharacters (`;`, `&&`, `|`, etc.).
- **Status:** Unhardened.
- **Mitigation:** Move to `shell: false` and explicit argument arrays.

### Weak Command Allowlist (Medium)
The `shellAllowed` logic currently checks only the first token of a command string against a `safeCommands` list. This is easily bypassed (e.g., `ls; rm -rf /`).
- **Status:** Vulnerable to bypass.
- **Mitigation:** Implement strict argument parsing and binary-only execution.

### Lack of Job/Session Model (Medium)
All shell commands are executed as short-lived request/response cycles.
- **Impact:** Long-running jobs may time out the gateway or be orphaned on the node. No mechanism for cancellation or incremental output reading.
- **Mitigation:** Implement a persistent Job/Session model on the Node.

## 2. Filesystem Operations

### Path Traversal & Escape (High)
While a "nearest existing parent" realpath check exists, it has not been rigorously tested against complex scenarios.
- **Risks:** POSIX Symlink escape and Windows Junction/Hardlink escape. UNC path (`\\server\share`) handling is currently undefined.
- **Mitigation:** Add comprehensive cross-platform traversal test suite.

### Buffered Output (Medium)
Large file reads and shell outputs are currently buffered entirely in memory before being sent to the gateway.
- **Impact:** Memory exhaustion (OOM) on the Node for large files/outputs. Potential for Gateway timeouts.
- **Mitigation:** Implement streaming and line-buffered reading.

## 3. Authentication & Authorization

### Basic Bearer Auth (Medium)
Currently relies on simple shared tokens for both clients and node enrollment.
- **Risks:** Lack of credential rotation, no multi-client support, and potential for token reuse across roles.
- **Mitigation:** Implement the multi-modal auth architecture (OAuth, Scoped API Keys).

### API-Key-in-URL Exposure (Low/Medium)
Enabling the URL-based API key fallback introduces risk of credential leakage.
- **Risks:** Exposure in browser history, reverse proxy logs (if not configured correctly), referrers, and screenshots.
- **Mitigation:** Hardcoded redaction in all application logs; explicit documentation warnings.

## 4. Auditing & Visibility

### Lack of Node-Side Auditing (Medium)
The gateway logs requests, but if a node is compromised or misbehaves, there is no local, tamper-evident record of the exact commands executed on the host.
- **Impact:** Difficult forensic analysis of security incidents.
- **Mitigation:** Implement local JSONL audit logging on the Machine Node.
