export interface MachineRecord { machineId: string; status: string; allowedUsers?: string[]; capabilities?: string[]; policyFile?: string; lastSeen?: string | null; displayName?: string; os?: string; hostname?: string; }
export interface UserRecord { userId: string; allowedMachineIds: string[]; allowedToolFamilies?: string[]; shellAllowed?: boolean; writeAllowed?: boolean; deleteAllowed?: boolean; }
export interface RouteRequest { machineId?: string; toolName: string; arguments?: Record<string, unknown>; userId: string; }
export function listMachines(machines: MachineRecord[]): MachineRecord[] { return machines; }
export function requireMachineId(mode: string, machineId?: string): string {
  if ((mode === 'gateway' || mode === 'hybrid') && (!machineId || !machineId.trim())) throw new Error('machineId is required in gateway mode');
  return machineId || 'local';
}
export function resolveMachine(mode: string, machines: MachineRecord[], machineId?: string): MachineRecord {
  const id = requireMachineId(mode, machineId);
  const machine = machines.find((m) => m.machineId === id);
  if (!machine) throw new Error(`unknown machineId: ${id}`);
  if (machine.status === 'disconnected') throw new Error(`machineId is disconnected: ${id}`);
  return machine;
}
export function authorizeRoute(user: UserRecord, machine: MachineRecord, toolName: string): void {
  if (!user.allowedMachineIds.includes(machine.machineId)) throw new Error('user is not authorized for machineId');
  const family = toolName.split('__')[0];
  if (user.allowedToolFamilies && !user.allowedToolFamilies.includes(family)) throw new Error('user is not authorized for tool family');
  if (family === 'shell' && !user.shellAllowed) throw new Error('shell tools are not allowed for user');
}
export function routeRequest(mode: string, machines: MachineRecord[], users: UserRecord[], request: RouteRequest): { machine: MachineRecord; toolName: string; arguments: Record<string, unknown> } {
  const machine = resolveMachine(mode, machines, request.machineId);
  const user = users.find((u) => u.userId === request.userId);
  if (!user) throw new Error('unknown userId');
  authorizeRoute(user, machine, request.toolName);
  return { machine, toolName: request.toolName, arguments: request.arguments || {} };
}
