import type {RequestContext} from '../../auth/context.js';
import {bad,id,positive,sha,type V} from '../../claims/amendment-base.js';
import {ApiError} from '../../domain/errors.js';
import {exact} from '../../estimates/calculation.js';
import {conflict} from '../count-journal.js';
import {visible} from './read-scope.js';
import {history,notFound,table,type Env} from './journal.js';

export {visible,sameReadScope} from './read-scope.js';
export async function pinnedOperation(env:Env,value:V,operation:string,status:string){
  exact(value,['recordId','revision','sha256']);
  if(!positive(value.revision)||!sha(value.sha256))return bad('Choose an inventory record edition and checksum.');
  const selected=(await history(env.c,env.branchId,id(value.recordId))).at(-1)?.event;
  if(!selected)return notFound();
  if(!visible(env.ctx,selected.operation))throw new ApiError('FORBIDDEN',403,'Permission denied');
  if(selected.operation!==operation||selected.status!==status||selected.revision!==value.revision||selected.sha256!==value.sha256)
    return conflict('This inventory source is no longer eligible. Select its current edition.');
  return selected;
}
// The operation transaction serializes branch effects. A duplicate fact therefore fails before insertion.
export async function unused(env:Env,operation:string,identity:string){
  const seen=await env.c.query('SELECT 1 FROM '+table+" WHERE branch_id=$1 AND operation=$2 AND revision=1 AND event#>>'{result,identity}'=$3 LIMIT 1",
    [env.branchId,operation,identity]);
  if(seen.rowCount)return conflict('This inventory source already has a recorded '+operation.replaceAll('_',' ')+'.');
}
export function oneOf(value:unknown,choices:string[]){
  return typeof value==='string'&&choices.includes(value)?value:bad('Select one of the available choices.');
}
