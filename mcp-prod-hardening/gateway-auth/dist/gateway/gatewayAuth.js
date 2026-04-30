import fs from 'node:fs';
import path from 'node:path';
function text(value) {
    return typeof value === 'string' ? value.trim() : '';
}
function normalizeHeaderValue(headers, name) {
    const value = headers[name.toLowerCase()];
    if (Array.isArray(value))
        return value[0] ?? '';
    return typeof value === 'string' ? value : '';
}
export function readJsonFile(filePath, fallback) {
    try {
        return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    }
    catch {
        return fallback;
    }
}
export function readGatewayConfig(rootDir) {
    const filePath = path.join(rootDir, 'config/gateway.config.json');
    return readJsonFile(filePath, {
        clientAuthRequired: true,
        clientTokens: [],
        enrollmentEnabled: false,
        enrollmentTokens: [],
        nodeConnectorTransport: 'websocket',
        tokenStorage: 'config',
        auditLogPath: 'logs/gateway-audit.jsonl',
        machineRegistryPath: 'config/machines.json',
        requireMachineId: true,
        allowAnonymousMachines: false,
        exposeAdminApi: false,
    });
}
export function resolveGatewayPath(rootDir, configuredPath, fallbackRelativePath) {
    return path.resolve(rootDir, configuredPath && configuredPath.trim() ? configuredPath : fallbackRelativePath);
}
export function parseBearerToken(headers) {
    const authorization = normalizeHeaderValue(headers, 'authorization');
    const match = /^Bearer\s+(.+)$/i.exec(authorization);
    return match?.[1]?.trim() ?? '';
}
export function requireBearerToken(headers, context) {
    const token = parseBearerToken(headers);
    if (!token)
        throw new Error(`${context}: bearer token is required`);
    return token;
}
export function findClientToken(config, token) {
    const match = (config.clientTokens ?? []).find((candidate) => candidate.token === token);
    if (!match)
        throw new Error('client bearer token is not recognized');
    if (!match.allowedUsers?.length)
        throw new Error(`client token ${match.tokenId} has no allowed users`);
    return match;
}
export function findEnrollmentToken(config, token) {
    const match = (config.enrollmentTokens ?? []).find((candidate) => candidate.token === token);
    if (!match)
        throw new Error('enrollment token is not recognized');
    return match;
}
function buildAuthInfo(token, tokenId, extra) {
    return {
        token,
        clientId: tokenId,
        scopes: [],
        extra,
    };
}
export function authenticateClientRequest(headers, config) {
    if (config.clientAuthRequired === false && !(config.clientTokens ?? []).length) {
        throw new Error('client authentication is disabled by policy');
    }
    const token = requireBearerToken(headers, '/mcp request');
    const tokenRecord = findClientToken(config, token);
    const requestedUserId = text(normalizeHeaderValue(headers, 'x-mcp-user-id') || normalizeHeaderValue(headers, 'x-user-id'));
    const userId = requestedUserId || (tokenRecord.allowedUsers.length === 1 ? tokenRecord.allowedUsers[0] : '');
    if (!userId)
        throw new Error(`client token ${tokenRecord.tokenId} requires x-mcp-user-id`);
    if (!tokenRecord.allowedUsers.includes(userId))
        throw new Error(`client token ${tokenRecord.tokenId} is not authorized for userId ${userId}`);
    const authInfo = buildAuthInfo(token, tokenRecord.tokenId, {
        authType: 'client',
        tokenId: tokenRecord.tokenId,
        userId,
        allowedUsers: tokenRecord.allowedUsers,
    });
    return {
        authInfo,
        tokenId: tokenRecord.tokenId,
        userId,
        allowedUsers: tokenRecord.allowedUsers,
    };
}
export function authenticateEnrollmentRequest(headers, config) {
    if (config.enrollmentEnabled === false && !(config.enrollmentTokens ?? []).length) {
        throw new Error('machine enrollment is disabled by policy');
    }
    const token = requireBearerToken(headers, 'Node Connector enrollment');
    const tokenRecord = findEnrollmentToken(config, token);
    const allowedMachineIds = tokenRecord.allowedMachineIds ?? [];
    const allowedUsers = tokenRecord.allowedUsers ?? [];
    const authInfo = buildAuthInfo(token, tokenRecord.tokenId, {
        authType: 'enrollment',
        tokenId: tokenRecord.tokenId,
        allowedMachineIds,
        allowedUsers,
    });
    return {
        authInfo,
        tokenId: tokenRecord.tokenId,
        allowedMachineIds,
        allowedUsers,
    };
}
export function createClientAuthInfo(principal) {
    return {
        authInfo: principal.authInfo,
        tokenId: principal.tokenId,
        token: principal.authInfo.token,
        userId: principal.userId,
        allowedUsers: principal.allowedUsers,
    };
}
export function createEnrollmentAuthInfo(principal) {
    return {
        authInfo: principal.authInfo,
        tokenId: principal.tokenId,
        token: principal.authInfo.token,
        allowedUsers: principal.allowedUsers,
        machineIds: principal.allowedMachineIds,
    };
}
export function assertEnrollmentMachineAllowed(principal, machineId) {
    if (!machineId.trim())
        throw new Error('machineId is required for enrollment');
    if (principal.allowedMachineIds.length && !principal.allowedMachineIds.includes(machineId)) {
        throw new Error(`enrollment token ${principal.tokenId} is not authorized for machineId ${machineId}`);
    }
}
export function requireClientUserId(authInfo) {
    const extra = authInfo?.extra;
    const userId = typeof extra?.userId === 'string' ? extra.userId.trim() : '';
    if (!userId)
        throw new Error('client auth is missing a userId');
    return userId;
}
//# sourceMappingURL=gatewayAuth.js.map