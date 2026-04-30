import fs from 'node:fs';
import path from 'node:path';
import type { MachineRecord } from './gatewayRouter.js';

export interface MachineRegistryFile {
  machines: MachineRecord[];
}

function readJson<T>(filePath: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

function ensureParentDir(filePath: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
}

function normalizeMachineRecord(machine: MachineRecord): MachineRecord {
  return {
    ...machine,
    machineId: machine.machineId.trim(),
    status: machine.status.trim() || 'disconnected',
    allowedUsers: machine.allowedUsers ? [...new Set(machine.allowedUsers.map((user) => user.trim()).filter(Boolean))] : machine.allowedUsers,
    capabilities: machine.capabilities ? [...new Set(machine.capabilities.map((capability) => capability.trim()).filter(Boolean))] : machine.capabilities,
  };
}

export function loadMachineRegistry(registryPath: string): MachineRecord[] {
  const file = readJson<MachineRegistryFile>(registryPath, { machines: [] });
  return Array.isArray(file.machines) ? file.machines.map(normalizeMachineRecord) : [];
}

export function saveMachineRegistry(registryPath: string, machines: MachineRecord[]): void {
  ensureParentDir(registryPath);
  const normalized = machines.map(normalizeMachineRecord);
  const payload = JSON.stringify({ machines: normalized }, null, 2) + '\n';
  const tempPath = `${registryPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tempPath, payload, 'utf8');
  fs.renameSync(tempPath, registryPath);
}

export function upsertMachineRecord(registryPath: string, machine: MachineRecord): MachineRecord {
  const registry = loadMachineRegistry(registryPath);
  const now = new Date().toISOString();
  const currentIndex = registry.findIndex((entry) => entry.machineId === machine.machineId);
  const current = currentIndex >= 0 ? registry[currentIndex] : undefined;
  const next: MachineRecord = normalizeMachineRecord({
    ...current,
    ...machine,
    machineId: machine.machineId.trim(),
    lastSeen: machine.lastSeen ?? current?.lastSeen ?? now,
    allowedUsers: machine.allowedUsers ?? current?.allowedUsers ?? [],
  });
  if (currentIndex >= 0) registry[currentIndex] = next; else registry.push(next);
  saveMachineRegistry(registryPath, registry);
  return next;
}

export function updateMachineRecord(
  registryPath: string,
  machineId: string,
  updater: (current?: MachineRecord) => MachineRecord | null,
): MachineRecord | null {
  const registry = loadMachineRegistry(registryPath);
  const index = registry.findIndex((entry) => entry.machineId === machineId);
  const current = index >= 0 ? registry[index] : undefined;
  const next = updater(current ?? undefined);
  if (!next) {
    if (index >= 0) {
      registry.splice(index, 1);
      saveMachineRegistry(registryPath, registry);
    }
    return null;
  }
  const normalized = normalizeMachineRecord(next);
  if (index >= 0) registry[index] = normalized; else registry.push(normalized);
  saveMachineRegistry(registryPath, registry);
  return normalized;
}

export function markMachineStatus(registryPath: string, machineId: string, status: string, patch: Partial<MachineRecord> = {}): MachineRecord {
  const now = new Date().toISOString();
  const updated = updateMachineRecord(registryPath, machineId, (current) => ({
    machineId,
    displayName: patch.displayName ?? current?.displayName ?? machineId,
    os: patch.os ?? current?.os,
    hostname: patch.hostname ?? current?.hostname,
    status,
    capabilities: patch.capabilities ?? current?.capabilities ?? [],
    policyFile: patch.policyFile ?? current?.policyFile ?? 'config/access-policy.json',
    lastSeen: now,
    allowedUsers: patch.allowedUsers ?? current?.allowedUsers ?? [],
    enrollmentTokenId: patch.enrollmentTokenId ?? current?.enrollmentTokenId,
    registeredAt: current?.registeredAt ?? patch.registeredAt ?? now,
    updatedAt: now,
  }));
  if (!updated) throw new Error(`unknown machineId: ${machineId}`);
  return updated;
}
