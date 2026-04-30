export interface MachineRecord {
    machineId: string;
    status: string;
    allowedUsers?: string[];
    capabilities?: string[];
    policyFile?: string;
    lastSeen?: string | null;
    displayName?: string;
    os?: string;
    hostname?: string;
    registeredAt?: string;
    updatedAt?: string;
    enrollmentTokenId?: string;
}
export interface UserRecord {
    userId: string;
    allowedMachineIds: string[];
    allowedToolFamilies?: string[];
    shellAllowed?: boolean;
    writeAllowed?: boolean;
    deleteAllowed?: boolean;
}
export interface RouteRequest {
    machineId?: string;
    toolName: string;
    arguments?: Record<string, unknown>;
    userId: string;
}
export declare function listMachines(machines: MachineRecord[]): MachineRecord[];
export declare function requireMachineId(mode: string, machineId?: string): string;
export declare function resolveMachine(mode: string, machines: MachineRecord[], machineId?: string): MachineRecord;
export declare function authorizeRoute(user: UserRecord, machine: MachineRecord, toolName: string): void;
export declare function routeRequest(mode: string, machines: MachineRecord[], users: UserRecord[], request: RouteRequest): {
    machine: MachineRecord;
    toolName: string;
    arguments: Record<string, unknown>;
    userId: string;
};
