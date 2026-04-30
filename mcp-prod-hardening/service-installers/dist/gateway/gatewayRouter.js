export function listMachines(machines) { return machines; }
export function requireMachineId(mode, machineId) {
    if ((mode === 'gateway' || mode === 'hybrid') && (!machineId || !machineId.trim()))
        throw new Error('machineId is required in gateway mode');
    return machineId || 'local';
}
export function resolveMachine(mode, machines, machineId) {
    const id = requireMachineId(mode, machineId);
    const machine = machines.find((m) => m.machineId === id);
    if (!machine)
        throw new Error(`unknown machineId: ${id}`);
    if (machine.status === 'disconnected')
        throw new Error(`machineId is disconnected: ${id}`);
    return machine;
}
export function authorizeRoute(user, machine, toolName) {
    if (!user.allowedMachineIds.includes(machine.machineId))
        throw new Error('user is not authorized for machineId');
    const family = toolName.split('__')[0];
    if (user.allowedToolFamilies && !user.allowedToolFamilies.includes(family))
        throw new Error('user is not authorized for tool family');
    if (family === 'shell' && !user.shellAllowed)
        throw new Error('shell tools are not allowed for user');
}
export function routeRequest(mode, machines, users, request) {
    const machine = resolveMachine(mode, machines, request.machineId);
    const user = users.find((u) => u.userId === request.userId);
    if (!user)
        throw new Error('unknown userId');
    authorizeRoute(user, machine, request.toolName);
    return { machine, toolName: request.toolName, arguments: request.arguments || {} };
}
//# sourceMappingURL=gatewayRouter.js.map