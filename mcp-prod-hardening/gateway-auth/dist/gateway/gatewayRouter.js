function normalizeId(value) {
    return value.trim();
}
function toolFamily(toolName) {
    return toolName.split('__', 1)[0] || toolName;
}
function isFileMutationTool(toolName) {
    return /__(write_file|update_file|create_directory|move_path|copy_path)$/u.test(toolName);
}
function isFileDeletionTool(toolName) {
    return /__(delete_file|delete_directory)$/u.test(toolName);
}
export function listMachines(machines) {
    return machines;
}
export function requireMachineId(mode, machineId) {
    if ((mode === 'gateway' || mode === 'hybrid') && (!machineId || !machineId.trim())) {
        throw new Error('machineId is required in gateway mode');
    }
    return machineId?.trim() || 'local';
}
export function resolveMachine(mode, machines, machineId) {
    const id = requireMachineId(mode, machineId);
    const machine = machines.find((record) => record.machineId === id);
    if (!machine)
        throw new Error(`unknown machineId: ${id}`);
    if (machine.status === 'disconnected')
        throw new Error(`machineId is disconnected: ${id}`);
    return machine;
}
export function authorizeRoute(user, machine, toolName) {
    const machineId = normalizeId(machine.machineId);
    const userId = normalizeId(user.userId);
    if (!user.allowedMachineIds.includes(machineId))
        throw new Error('user is not authorized for machineId');
    if (machine.allowedUsers?.length && !machine.allowedUsers.includes(userId)) {
        throw new Error('machine is not authorized for userId');
    }
    const family = toolFamily(toolName);
    if (user.allowedToolFamilies && !user.allowedToolFamilies.includes(family)) {
        throw new Error('user is not authorized for tool family');
    }
    if (family === 'shell' && !user.shellAllowed)
        throw new Error('shell tools are not allowed for user');
    if (family === 'filesystem') {
        if (isFileMutationTool(toolName) && !user.writeAllowed)
            throw new Error('filesystem write tools are not allowed for user');
        if (isFileDeletionTool(toolName) && !user.deleteAllowed)
            throw new Error('filesystem delete tools are not allowed for user');
    }
}
export function routeRequest(mode, machines, users, request) {
    const userId = normalizeId(request.userId);
    if (!userId)
        throw new Error('userId is required');
    const machine = resolveMachine(mode, machines, request.machineId);
    const user = users.find((record) => record.userId === userId);
    if (!user)
        throw new Error('unknown userId');
    authorizeRoute(user, machine, request.toolName);
    return { machine, toolName: request.toolName, arguments: request.arguments || {}, userId };
}
//# sourceMappingURL=gatewayRouter.js.map