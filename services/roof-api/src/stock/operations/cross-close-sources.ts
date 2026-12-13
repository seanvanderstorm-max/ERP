import {id,type V} from '../../claims/amendment-base.js';
import {financeMember} from '../../finance/service.js';
import {proposalHash} from '../../proposals/presentation.js';
import {getSection,sectionHistory} from '../../roof-sections/register.js';
import {commercialAccess,commercialContext} from '../../service-commercial/records.js';
import {jobFor} from '../../service-tickets/http.js';
import {conflict} from '../count-journal.js';
import {pinnedOperation,visible} from './common.js';
import {history,notFound,pin,table,type Env} from './journal.js';
import {handoff} from './p8ch.js';
import {rentalCharge,expenseCharge} from './p8cd.js';
import {internalCharge} from './p8cf.js';
import {recovery} from './p8cg.js';
import {profitability,ticketAttributions,ticketPositionAt,ticketRoofSourcesAt} from './p8cu.js';
import {ApiError} from '../../domain/errors.js';
export const costTypes=[rentalCharge,expenseCharge,internalCharge,recovery];
export const stockReconciliation='reconcile_stock_gl_control',prepaidReconciliation='reconcile_prepaid_control';
export const closeAccess=async(env:Env)=>{await financeMember(env.c,env.ctx,'finance:read',false);await commercialAccess(env.c,env.ctx);};
export async function edition(env:Env,p:V,action?:string){
  const e=(await history(env.c,env.branchId,id(p.recordId),p.revision)).at(-1)?.event;
  if(!e)return notFound();
  if(!visible(env.ctx,e.operation))throw new ApiError('FORBIDDEN',403,'The source record requires additional permissions.');
  if(e.revision!==p.revision||e.sha256!==p.sha256||action&&e.operation!==action)return conflict('The reconciliation source edition could not be verified.');
  return e;
}
export async function sourceList(env:Env,clause:string,args:unknown[]){
  const rows=(await env.c.query('SELECT record_id,revision FROM '+table+' WHERE branch_id=$1 AND '+clause+' ORDER BY record_id,revision',[env.branchId,...args])).rows;
  const out=[];
  for(const row of rows){const e=(await history(env.c,env.branchId,row.record_id,row.revision)).at(-1)!.event;
    if(!visible(env.ctx,e.operation))throw new ApiError('FORBIDDEN',403,'The source record requires additional permissions.');
    out.push(pin(e));}
  return out;
}
export async function assessedTicket(env:Env,t:V,cutoff:string){
  const native=await commercialContext(env.c,t.jobId,t.ticketId);
  const field=native.field.filter(e=>e.revision<=t.fieldRevision),events=native.events.filter(e=>e.revision<=t.commercialRevision);
  if(field.at(-1)?.sha256!==t.fieldSha256||(events.at(-1)?.sha256??null)!==t.commercialSha256)
    return conflict('The retained native ticket or commercial history no longer verifies.');
  return ticketPositionAt({...native,field,events},t.jobId,t.ticketId,cutoff).report.positionSha256;
}
export async function checkOriginalRoofs(env:Env,t:V,cutoff:string){
  const job=await jobFor(env.c,env.ctx,t.jobId,false);
  for(const row of t.roofSources){
    const section=await getSection(env.c,job,row.sectionId);
    const link=(await sectionHistory(env.c,row.sectionId)).find(e=>e.id===row.link.id);
    if(!link||link.sha256!==row.link.sha256||link.revision!==row.link.revision||link.kind!=='service_link'||link.values.ticket!==t.ticketId||
      link.createdAt.slice(0,10)>cutoff||section.originJobId!==row.originJobId) return conflict('The retained ticket-to-roof connection does not verify.');
    const saved=row.installationControl;if(!saved)continue;
    const v=(await env.c.query("SELECT snapshot,snapshot_sha256 FROM roof_ops.cost_version WHERE id=$1 AND record_id=$2 AND action='accept'",[saved.versionId,saved.id])).rows[0];
    if(!v||v.snapshot_sha256!==saved.sha256||proposalHash(v.snapshot)!==saved.sha256||v.snapshot.jobId!==row.originJobId||v.snapshot.revision!==saved.revision||
      v.snapshot.packet.calculation.reviewedCandidateCents!==saved.installationCostCents)return conflict('The original installation cost control does not verify.');
  }
}
export async function closeSources(env:Env,cutoff:string,stockPin:V,prepaidPin:V){
  const stock=await pinnedOperation(env,stockPin,stockReconciliation,'reconciled'),prepaid=await pinnedOperation(env,prepaidPin,prepaidReconciliation,'reconciled');
  for(const e of [stock,prepaid])if(e.result.scopeBranchId!==env.branchId||e.result.currency!=='USD'||e.result.cutoff!==cutoff)
    return conflict('Select USD reconciliations for the same branch and exact cutoff.');
  for(const e of [stock,prepaid]){
    const observation=await edition(env,e.data.control);
    const last=(await env.c.query('SELECT e.record_id FROM '+table+' e JOIN '+table+
      " o ON o.branch_id=e.branch_id AND o.record_id::text=e.event#>>'{data,control,recordId}' AND o.revision=1 WHERE e.branch_id=$1 AND e.operation=$2 AND e.revision=1 AND e.event#>>'{result,cutoff}'=$3 AND lower(o.event#>>'{result,account}')=lower($4) ORDER BY e.entry_sequence DESC LIMIT 1",
      [env.branchId,e.operation,cutoff,observation.result.account])).rows[0];
    if(last?.record_id!==e.recordId)return conflict('Select the latest reviewed control for that account and cutoff.');
  }
  const explanations=await sourceList(env,"operation='explain_stock_control_difference' AND revision=1 AND event#>>'{data,report,recordId}'=$2",[stock.recordId]);
  const equipment=await sourceList(env,"operation=ANY($2::text[]) AND revision=1 AND event#>>'{result,effectiveDate}'<=$3",[costTypes,cutoff]);
  const handoffs=await sourceList(env,"operation=$2 AND status='delivered' AND event#>>'{result,cutoff}'<=$3",[handoff,cutoff]);
  // Fix all native ticket heads in one statement before reading the corresponding immutable histories.
  const tickets=(await env.c.query("SELECT t.id,t.job_id,f.revision,f.sha256,c.revision AS commercial_revision,c.sha256 AS commercial_sha256 "+
    "FROM roof_ops.service_ticket t JOIN LATERAL (SELECT revision,sha256 FROM roof_ops.service_ticket_event WHERE ticket_id=t.id AND left(event->>'createdAt',10)<=$2 ORDER BY revision DESC LIMIT 1) f ON true "+
    "LEFT JOIN LATERAL (SELECT revision,sha256 FROM roof_ops.service_commercial_event WHERE ticket_id=t.id AND left(event->>'createdAt',10)<=$2 ORDER BY revision DESC LIMIT 1) c ON true "+
    "WHERE t.branch_id=$1 ORDER BY t.id",[env.branchId,cutoff])).rows;
  const reports=(await env.c.query('SELECT DISTINCT ON (event#>>\'{result,ticketId}\') record_id,revision,event AS report FROM '+table+
    " WHERE branch_id=$1 AND operation=$2 AND status='reviewed' AND event#>>'{result,cutoff}'=$3 ORDER BY event#>>'{result,ticketId}',entry_sequence DESC",[env.branchId,profitability,cutoff])).rows;
  const latest=new Map(reports.map(r=>[r.report.result.ticketId,r])),service:V[]=[];
  for(const row of tickets){
    const entry={jobId:row.job_id,ticketId:row.id,fieldRevision:row.revision,fieldSha256:row.sha256,commercialRevision:row.commercial_revision??0,commercialSha256:row.commercial_sha256??null};
    const report=latest.get(row.id);
    const reviewed=report?(await history(env.c,env.branchId,report.record_id,report.revision)).at(-1)!.event:null;
    service.push({...entry,positionSha256:await assessedTicket(env,entry,cutoff),report:reviewed?pin(reviewed):null,roofSources:await ticketRoofSourcesAt(env,row.job_id,row.id,cutoff),
      attributions:(await ticketAttributions(env,row.id,cutoff)).map(pin).sort((a,b)=>String(a.recordId).localeCompare(String(b.recordId)))});
  }
  return {version:1,scopeBranchId:env.branchId,cutoff,currency:'USD',stock:pin(stock),prepaid:pin(prepaid),explanations,equipment,handoffs,service};
}
export const samePins=(a:V[],b:V[])=>{
  const digest=(x:V[])=>proposalHash(x.map(p=>[p.recordId,p.revision,p.sha256]).sort((x,y)=>String(x[0]).localeCompare(String(y[0]))));
  return digest(a)===digest(b);
};
