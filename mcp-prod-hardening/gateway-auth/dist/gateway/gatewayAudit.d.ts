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
export declare function appendGatewayAuditEntry(auditLogPath: string, entry: GatewayAuditEntry): void;
export declare function makeGatewayAuditEntry(partial: Omit<GatewayAuditEntry, 'timestamp'>): GatewayAuditEntry;
