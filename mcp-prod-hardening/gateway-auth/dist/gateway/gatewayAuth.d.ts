import type { IncomingHttpHeaders } from 'node:http';
import type { AuthInfo } from '@modelcontextprotocol/sdk/server/auth/types.js';
export interface GatewayClientTokenRecord {
    tokenId: string;
    token: string;
    allowedUsers: string[];
    displayName?: string;
}
export interface GatewayEnrollmentTokenRecord {
    tokenId: string;
    token: string;
    allowedMachineIds: string[];
    allowedUsers?: string[];
}
export interface GatewayConfig {
    gatewayEnabled?: boolean;
    gatewayHost?: string;
    gatewayPort?: number;
    publicBaseUrl?: string;
    clientAuthRequired?: boolean;
    clientTokens?: GatewayClientTokenRecord[];
    enrollmentEnabled?: boolean;
    enrollmentTokens?: GatewayEnrollmentTokenRecord[];
    nodeConnectorTransport?: string;
    tokenStorage?: string;
    auditLogPath?: string;
    machineRegistryPath?: string;
    requireMachineId?: boolean;
    allowAnonymousMachines?: boolean;
    exposeAdminApi?: boolean;
}
export interface GatewayAuthContext {
    authInfo: AuthInfo;
    tokenId: string;
    token: string;
    userId?: string;
    allowedUsers?: string[];
    machineIds?: string[];
}
export interface GatewayClientPrincipal {
    authInfo: AuthInfo;
    tokenId: string;
    userId: string;
    allowedUsers: string[];
}
export interface GatewayEnrollmentPrincipal {
    authInfo: AuthInfo;
    tokenId: string;
    allowedMachineIds: string[];
    allowedUsers: string[];
}
export declare function readJsonFile<T>(filePath: string, fallback: T): T;
export declare function readGatewayConfig(rootDir: string): GatewayConfig;
export declare function resolveGatewayPath(rootDir: string, configuredPath: string | undefined, fallbackRelativePath: string): string;
export declare function parseBearerToken(headers: IncomingHttpHeaders): string;
export declare function requireBearerToken(headers: IncomingHttpHeaders, context: string): string;
export declare function findClientToken(config: GatewayConfig, token: string): GatewayClientTokenRecord;
export declare function findEnrollmentToken(config: GatewayConfig, token: string): GatewayEnrollmentTokenRecord;
export declare function authenticateClientRequest(headers: IncomingHttpHeaders, config: GatewayConfig): GatewayClientPrincipal;
export declare function authenticateEnrollmentRequest(headers: IncomingHttpHeaders, config: GatewayConfig): GatewayEnrollmentPrincipal;
export declare function createClientAuthInfo(principal: GatewayClientPrincipal): GatewayAuthContext;
export declare function createEnrollmentAuthInfo(principal: GatewayEnrollmentPrincipal): GatewayAuthContext;
export declare function assertEnrollmentMachineAllowed(principal: GatewayEnrollmentPrincipal, machineId: string): void;
export declare function requireClientUserId(authInfo: AuthInfo | undefined): string;
