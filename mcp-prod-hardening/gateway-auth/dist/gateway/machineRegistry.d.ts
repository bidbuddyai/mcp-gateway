import type { MachineRecord } from './gatewayRouter.js';
export interface MachineRegistryFile {
    machines: MachineRecord[];
}
export declare function loadMachineRegistry(registryPath: string): MachineRecord[];
export declare function saveMachineRegistry(registryPath: string, machines: MachineRecord[]): void;
export declare function upsertMachineRecord(registryPath: string, machine: MachineRecord): MachineRecord;
export declare function updateMachineRecord(registryPath: string, machineId: string, updater: (current?: MachineRecord) => MachineRecord | null): MachineRecord | null;
export declare function markMachineStatus(registryPath: string, machineId: string, status: string, patch?: Partial<MachineRecord>): MachineRecord;
