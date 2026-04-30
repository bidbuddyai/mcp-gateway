import fs from 'node:fs';
import path from 'node:path';

export interface GatewayAuditEntry {
  timestamp: string;
  event: string;
  outcome: 'ok' | 'denied' | 'error';
  userId?: string;
  machineId?: string;
  tokenId?: string;
  toolName?: string;
  requestId?: string;
  details?: Record<string, unknown>;
}

export function appendGatewayAuditEntry(auditLogPath: string, entry: GatewayAuditEntry): void {
  try {
    fs.mkdirSync(path.dirname(auditLogPath), { recursive: true });
    fs.appendFileSync(auditLogPath, `${JSON.stringify(entry)}\n`, 'utf8');
  } catch {
    // Audit logging must never block Gateway traffic.
  }
}

export function makeGatewayAuditEntry(partial: Omit<GatewayAuditEntry, 'timestamp'>): GatewayAuditEntry {
  return {
    timestamp: new Date().toISOString(),
    ...partial,
  };
}
