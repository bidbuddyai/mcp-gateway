import fs from 'node:fs';
import path from 'node:path';
export function appendGatewayAuditEntry(auditLogPath, entry) {
    try {
        fs.mkdirSync(path.dirname(auditLogPath), { recursive: true });
        fs.appendFileSync(auditLogPath, `${JSON.stringify(entry)}\n`, 'utf8');
    }
    catch {
        // Audit logging must never block Gateway traffic.
    }
}
export function makeGatewayAuditEntry(partial) {
    return {
        timestamp: new Date().toISOString(),
        ...partial,
    };
}
//# sourceMappingURL=gatewayAudit.js.map