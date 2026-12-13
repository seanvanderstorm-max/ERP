import {history,table,type Env} from './journal.js';
export async function disposedOn(env:Env,equipmentId:string){
  const row=(await env.c.query('SELECT record_id FROM '+table+" WHERE branch_id=$1 AND operation='record_asset_disposal' AND event#>>'{result,equipmentId}'=$2 LIMIT 1",[env.branchId,equipmentId])).rows[0];
  if(!row)return null;
  return (await history(env.c,env.branchId,row.record_id)).at(-1)!.event.result.disposalDate as string;
}
