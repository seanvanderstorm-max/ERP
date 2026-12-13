import {bad,id,type V} from '../../claims/amendment-base.js';
import {proposalHash} from '../../proposals/presentation.js';
import {conflict} from '../count-journal.js';
import {issueFields,issuePick} from './issuing.js';
import {field,history,table,type Definition,type Env} from './journal.js';
import {jobAccess} from './reservations.js';
const action='replay_field_scan';
function scanIdentity(d:V){return proposalHash([id(d.deviceId),id(d.scanId)]);}
export async function previousScan(env:Env,command:V){
  const scanKey=scanIdentity(command.data);
  const row=(await env.c.query('SELECT record_id,revision FROM '+table+" WHERE branch_id=$1 AND event->>'action'='replay_field_scan' AND event#>>'{result,scanKey}'=$2",[env.branchId,scanKey])).rows[0];
  if(!row)return null;
  const e=(await history(env.c,env.branchId,row.record_id,row.revision)).at(-1)!.event;
  if(e.actor!==env.ctx.subject||e.result.scanPayloadSha256!==proposalHash(command.data))return conflict('This saved field scan was already used with different data or by another person.');
  return e;
}
export const actions:Definition[]=[{
  phase:'P8AE',action,title:'Replay a saved field issue scan',access:jobAccess,fields:[...issueFields,field('deviceId','Field device ID','uuid'),field('scanId','Scan ID','uuid'),field('scannedAt','Original scan time','timestamp')],
  async execute(env,d){
    const key=scanIdentity(d),when=d.scannedAt;
    if(typeof when!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(when)||!Number.isFinite(Date.parse(when))||new Date(when).toISOString()!==when||Date.parse(when)>Date.now()+300000)return bad('Use the original UTC scan timestamp.');
    const e=await issuePick(env,d,action);
    return {...e,data:{...e.data,deviceId:d.deviceId,scanId:d.scanId,scannedAt:when},result:{...e.result,scanKey:key,scanPayloadSha256:proposalHash(d),
      summary:'Accepted saved field scan '+d.scanId+' and issued '+e.result.baseQuantity+' '+e.result.baseUnit+'.'}};
  }
}];
