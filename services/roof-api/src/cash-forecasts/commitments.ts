import {proposalHash} from '../proposals/presentation.js';
import {mapRow} from '../records/repository.js';
import {payableRetained} from '../payables/packet.js';
import {billGrants,linkedCommitment} from './bills.js';
import {replaceLine} from './lines.js';
import {option,type Sources} from './sources.js';
import {corrupt,type Env,type V} from './model.js';
export const purchaseGrants=[...billGrants,'purchasing:read','estimates:read','inspections:read','properties:read','customers:read'];
export async function purchasePosition(env:Env,jobId:string,id:string){
  const raw=(await env.c.query("SELECT * FROM roof_ops.purchase_issue WHERE id=$1 AND purchase_snapshot->>'jobId'=$2",[id,jobId])).rows[0];if(!raw)return null;
  const issue=mapRow(raw) as V,ev=(await env.c.query('SELECT * FROM roof_ops.purchase_issue_event WHERE issue_id=$1 AND number=$2',[id,issue.revision])).rows[0];
  if(!ev||proposalHash(issue)!==ev.snapshot_sha256||proposalHash(ev.snapshot)!==ev.snapshot_sha256||proposalHash(issue.payload)!==issue.payloadSha256||issue.payload.document.currency!=='USD')return corrupt();
  const rows=(await env.c.query(`SELECT r.* FROM roof_ops.payable_record r JOIN roof_ops.payable_version v ON (v.tenant_id,v.entity_id,v.record_id,v.number)=(r.tenant_id,r.entity_id,r.id,r.effective_revision)
    WHERE r.kind='bill' AND r.state<>'voided' AND v.snapshot#>>'{packet,source,effective,snapshot,data,issueId}'=$1 ORDER BY r.id`,[id])).rows;
  let used=0n;const claims:V[]=[];for(const raw of rows){const v=(await payableRetained(env.c,mapRow(raw))).effective!,matched=linkedCommitment(v.snapshot);
    used+=BigInt(matched.matchedCents);claims.push({id:v.id,versionId:v.versionId,sha256:v.sha256,amountCents:matched.matchedCents});}
  const gross=BigInt(issue.payload.document.totalCents),remaining=gross>used?gross-used:0n;
  return {id,versionId:ev.id,sha256:ev.snapshot_sha256,jobId,label:issue.payload.document.title,grossCents:String(gross),matchedBillCents:String(used),amountCents:String(remaining),state:issue.state,claims};
}
export const purchases:Sources={kind:'purchase',grants:purchaseGrants,
 async ids(env,job,after,limit){return (await env.c.query("SELECT id FROM roof_ops.purchase_issue WHERE purchase_snapshot->>'jobId'=$1 AND state IN ('authorized','queued','processing','sent','acknowledged') AND ($2::uuid IS NULL OR id>$2) ORDER BY id LIMIT $3",[job,after,limit])).rows.map(r=>r.id);},
 async get(env,job,id){const p=await purchasePosition(env,job,id);return p&&['authorized','queued','processing','sent','acknowledged'].includes(p.state)&&p.amountCents!=='0'?option('purchase',p):null;}};
export async function relievePurchase(env:Env,bill:V){
 const line=env.plan!.lines.find((l:V)=>l.sourceKind==='purchase'&&l.source.id===bill.issueId);if(!line)return {changes:[],removeIds:[]};
 const po=await purchasePosition(env,bill.jobId,bill.issueId);if(!po)return corrupt();
 const supported=['cancelled','blocked','uncertain'].includes(po.state)?0n:BigInt(po.amountCents),old=BigInt(line.amountCents);
 if(supported>=old)return {changes:[],removeIds:[]};
 return {changes:supported?[replaceLine(line,{amountCents:String(supported)})]:[],removeIds:supported?[]:[line.id],purchaseReliefCents:String(old-supported)};
}
