#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"
node --input-type=module <<'NODE'
import { routeRequest } from './dist/gateway/gatewayRouter.js';
const machines=[{machineId:'m1',status:'connected',capabilities:['filesystem','shell']},{machineId:'m2',status:'disconnected'}];
const users=[{userId:'u1',allowedMachineIds:['m1'],allowedToolFamilies:['machines','filesystem'],shellAllowed:false}];
const ok=routeRequest('gateway',machines,users,{userId:'u1',machineId:'m1',toolName:'filesystem__read_file',arguments:{path:'x'}});
if (ok.machine.machineId !== 'm1') throw new Error('route failed');
for (const bad of [
  {userId:'u1',toolName:'filesystem__read_file'},
  {userId:'u1',machineId:'missing',toolName:'filesystem__read_file'},
  {userId:'u1',machineId:'m2',toolName:'filesystem__read_file'},
  {userId:'u1',machineId:'m1',toolName:'shell__execute_command'}
]) {
  let failed=false;
  try { routeRequest('gateway',machines,users,bad); } catch { failed=true; }
  if (!failed) throw new Error(`expected route rejection for ${JSON.stringify(bad)}`);
}
console.log('OK');
NODE
