import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,headPin,id,positive,sha,wording,type V} from '../claims/amendment-base.js';
import {requestKey} from '../claims/customer-amendments.js';
import {withScope} from '../db/scope.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {claimPriceAuthorities,historicalClaimPriceProof} from './claim-price-authorities.js';
import {factVisibility,workpaperConflict,workpaperCorrupt,workpaperMissing,workpaperRevision} from './contract-facts.js';
import {accountingCutoff,assignmentHistory,jobWorkpaperMaps} from './policy-assignments.js';
import {changeHistory,directPriceAuthority,jobChangeHistories} from './signed-changes.js';
import {signedJobAccess} from './signed-job-base.js';

export const priceBridgeTable='roof_ops.wip_price_bridge_event';
type Assignments=Awaited<ReturnType<typeof assignmentHistory>>;
export const bridgePin=(a:V)=>({id:a.id,revision:a.revision,sha256:a.sha256,apiPath:'/v1/jobs/'+a.jobId+'/wip-workpaper/assignments/'+a.cutoff+'/revisions/'+a.revision});
const token=(s:V)=>s.sourceKind+'/'+s.changeId+'/'+s.sha256;
function stable(rows:V[]){return [...rows].sort((a,b)=>token(a)<token(b)?-1:token(a)>token(b)?1:0);}
const signatures=(r:V):string[]=>[r.instrumentSha256,r.originalInstrumentSha256,...r.priorInstrumentSha256s];
/** Two routes can represent a single instrument, a known successor, or genuinely conflicting signed evidence. */
export function reconciledPrice(assignment:V,sources:V[],claimScope:string,jobScope:string){
  const changes:V[]=[],conflicts:V[]=[],excludedDuplicates:V[]=[],otherBaseSources:V[]=[];
  const groups:{rows:V[];signatures:Set<string>}[]=[];
  for(const row of stable(sources)){
    if(row.baseSha256!==assignment.base.sha256){otherBaseSources.push(row);continue;}
    const keys=signatures(row),related=groups.filter(g=>keys.some(s=>g.signatures.has(s)));
    const group={rows:[row],signatures:new Set(keys)};
    for(const g of related){group.rows.push(...g.rows);for(const s of g.signatures)group.signatures.add(s);groups.splice(groups.indexOf(g),1);}
    groups.push(group);
  }
  for(const group of groups){
    const rows=stable(group.rows);
    if(rows.length===1){changes.push(rows[0]!);continue;}
    const instruments=new Map<string,Set<string>>(),ids=new Set<string>();
    for(const row of rows){const terms=instruments.get(row.instrumentSha256)??new Set();terms.add(JSON.stringify([row.amountCents,row.effectiveDate,row.signedDate]));
      instruments.set(row.instrumentSha256,terms);ids.add(row.sourceKind);}
    const successors=rows.filter(r=>rows.every(p=>p.instrumentSha256===r.instrumentSha256||r.priorInstrumentSha256s.includes(p.instrumentSha256)));
    if(ids.size<rows.length||!successors.length||[...instruments.values()].some(v=>v.size>1)){
      conflicts.push({instrumentSha256:rows[0]!.originalInstrumentSha256,sourceIds:rows.map(r=>r.changeId),sources:rows,reason:'The signed sources disagree or have competing identities. Review the original instruments before saving.'});continue;
    }
    const winner=successors[0]!;changes.push(winner);
    for(const duplicate of rows)if(duplicate!==winner)excludedDuplicates.push({instrumentSha256:duplicate.instrumentSha256,counted:winner,duplicate});
  }
  const ordered=stable(changes),openingCents=assignment.base.originalAmountCents,changeTotalCents=String(ordered.reduce((total,r)=>total+BigInt(r.amountCents),0n));
  const data={base:assignment.base,assignment:bridgePin(assignment),openingCents,changes:ordered,changeTotalCents,closingCents:String(BigInt(openingCents)+BigInt(changeTotalCents)),
    claimScope,jobScope,conflicts,excludedDuplicates,otherBaseSources};
  return {...data,sha256:proposalHash(data)};
}
function parse(p:V):V{
  exact(p,['action','expectedRevision','expectedSha256','assignmentRevision','assignmentSha256','previewSha256','reason']);const head=headPin(p);
  if(p.action!=='save_price_bridge'||!positive(p.assignmentRevision)||!sha(p.assignmentSha256)||!sha(p.previewSha256)||!head.expectedRevision&&p.reason!==null)return bad('Choose the exact assignment and reconciled price preview.');
  return {action:p.action,...head,assignmentRevision:p.assignmentRevision,assignmentSha256:p.assignmentSha256,previewSha256:p.previewSha256,
    reason:head.expectedRevision?wording(p.reason,500,'the reason for this price revision'):null};
}
export const includedBridgeSources=(data:V):V[]=>[...data.changes,...data.excludedDuplicates.map((d:V)=>d.duplicate),...data.otherBaseSources];
export async function currentPricePreview(c:PoolClient,now:RequestContext,job:V,cutoff:string,assignment:V){
  const claim=await claimPriceAuthorities(c,now,job,cutoff),rows=[...claim.items],docs=now.grants.includes('documents:read');
  for(const h of (await jobChangeHistories(c,job)).values()){const selected=directPriceAuthority(h,cutoff);if(selected&&(docs||!selected.privateProof))rows.push(selected.row);}
  return reconciledPrice(assignment,rows,claim.scope,docs?'available':'restricted');
}
export type PriceReceipt={event:V;base:V;hasClaim:boolean;privateChange:boolean;requestKey:string;requestSha256:string};
export async function priceHistory(c:PoolClient,job:V,cutoff:string,assignments:Assignments,through?:number){
  const {rows}=await c.query('SELECT *,cutoff::text AS day FROM '+priceBridgeTable+' WHERE job_id=$1 AND cutoff=$2 AND ($3::int IS NULL OR revision<=$3) ORDER BY revision',[job.id,cutoff,through??null]);
  const records:PriceReceipt[]=[],direct=new Map<string,Awaited<ReturnType<typeof changeHistory>>>(),native=new Map<string,Awaited<ReturnType<typeof historicalClaimPriceProof>>>();
  for(const r of rows){
    const e=r.event,a=assignments[r.assignment_revision-1],prev=records.at(-1)?.event;
    if(!e||!a||a.event.sha256!==r.assignment_sha256||e.id!==r.id||e.jobId!==job.id||r.job_id!==job.id||e.branchId!==job.branchId||r.branch_id!==job.branchId||
      e.customerId!==job.customerId||r.customer_id!==job.customerId||e.cutoff!==cutoff||r.day!==cutoff||r.actor!==e.actor||e.revision!==r.revision||e.revision!==(prev?.revision??0)+1||
      e.previousSha256!==r.previous_sha256||e.previousSha256!==(prev?.sha256??null)||e.financialEffect!=='none'||proposalHash(e)!==r.event_sha256||
      !['available','restricted'].includes(e.data.claimScope)||!['available','restricted'].includes(e.data.jobScope)||e.data.conflicts.length)return workpaperCorrupt();
    let hasClaim=false,privateChange=false;
    const sources=includedBridgeSources(e.data),checked:V[]=[];
    for(const source of sources){
      if(source.sourceKind==='claim_amendment'){
        hasClaim=true;let proof=native.get(token(source));if(!proof){proof=await historicalClaimPriceProof(c,job,source);native.set(token(source),proof);}
        if(proposalHash(proof.source)!==proposalHash(source)||source.effectiveDate>cutoff)return workpaperCorrupt();privateChange||=proof.privateProof;checked.push(proof.source);
      }else{
        if(source.sourceKind!=='job_signed_change')return workpaperCorrupt();let h=direct.get(source.changeId);
        if(!h){h=await changeHistory(c,job,source.changeId);direct.set(source.changeId,h);}
        const actual=directPriceAuthority(h,cutoff,source.sha256);
        if(!actual||proposalHash(actual.row)!==proposalHash(source))return workpaperCorrupt();
        privateChange||=actual.privateProof;checked.push(actual.row);
      }
    }
    const preview=reconciledPrice(a.event,checked,e.data.claimScope,e.data.jobScope);
    if(proposalHash(e.data)!==proposalHash(preview))return workpaperCorrupt();
    const cmd=parse({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,assignmentRevision:a.event.revision,assignmentSha256:a.event.sha256,previewSha256:preview.sha256,reason:e.reason});
    if(proposalHash({jobId:job.id,cutoff,...cmd})!==r.request_sha256)return workpaperCorrupt();
    records.push({event:{...e,sha256:r.event_sha256},base:a.source,hasClaim,privateChange,requestKey:r.request_key,requestSha256:r.request_sha256});
  }
  return records;
}
export function bridgeVisibility(now:RequestContext,r:PriceReceipt){
  const baseVisible=factVisibility(now,r.base),docs=now.grants.includes('documents:read');
  const visible=baseVisible&&(!r.hasClaim||['claims:read','supplements:read'].every(g=>now.grants.includes(g)))&&(!r.privateChange||docs);
  const e=r.event,summary=baseVisible?{id:e.id,revision:e.revision,sha256:e.sha256,openingCents:e.data.openingCents,changeTotalCents:e.data.changeTotalCents,closingCents:e.data.closingCents}:null;
  return {visible,summary};
}
export function registerPriceBridges(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const B='/v1/jobs/:jobId/wip-workpaper/price-bridges/:cutoff',opts={preHandler:guard};
  for(const suffix of ['','/revisions/:revision'])app.get(B+suffix,opts,async(req,reply)=>{
    const ctx=context(req),p=req.params as V,jobId=id(p.jobId),cutoff=accountingCutoff(p.cutoff);exact(req.query as V,[]);
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId);requireGrant(now,'finance:read',job.branchId);
      const {maps}=await jobWorkpaperMaps(c,jobId),assignments=await assignmentHistory(c,job,cutoff,maps),rev=p.revision===undefined?undefined:workpaperRevision(p.revision);
      const rows=await priceHistory(c,job,cutoff,assignments,rev),last=rows.at(-1),access=last?bridgeVisibility(now,last):null;
      if(rev!==undefined){if(last?.event.revision!==rev)return workpaperMissing();return access!.visible?{event:last.event}:{event:null,restricted:true,summary:access!.summary};}
      const a=assignments.at(-1),allowed=a&&factVisibility(now,a.source),preview=allowed?await currentPricePreview(c,now,job,cutoff,a.event):null;
      const permitted=!!preview&&!preview.conflicts.length&&(!last||access?.visible&&!(last.event.data.claimScope==='available'&&preview.claimScope==='restricted'||last.event.data.jobScope==='available'&&preview.jobScope==='restricted'));
      return {jobId,cutoff,revision:last?.event.revision??0,sha256:last?.event.sha256??null,latest:access?.visible?last!.event:null,latestRestricted:!!last&&!access?.visible,
        latestSummary:access?.summary??null,assignment:allowed?bridgePin(a.event):null,preview,canSave:permitted&&job.state!=='archived'&&now.grants.includes('finance:write')&&last?.event.data.sha256!==preview?.sha256,financialEffect:'none'};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.post(B,opts,async(req,reply)=>{
    const ctx=context(req),p=req.params as V,jobId=id(p.jobId),cutoff=accountingCutoff(p.cutoff),key=requestKey(req),cmd=parse(req.body as V),hash=proposalHash({jobId,cutoff,...cmd});exact(req.query as V,[]);
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId,true);requireGrant(now,'finance:read',job.branchId);requireGrant(now,'finance:write',job.branchId);
      const {maps}=await jobWorkpaperMaps(c,jobId),assignments=await assignmentHistory(c,job,cutoff,maps),a=assignments.at(-1),rows=await priceHistory(c,job,cutoff,assignments),prior=rows.at(-1);
      const used=(await c.query('SELECT id,request_sha256 FROM '+priceBridgeTable+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
      if(used){
        if(used.request_sha256!==hash)return workpaperConflict('This key belongs to another price bridge.');
        const r=rows.find(i=>i.event.id===used.id)??workpaperCorrupt(),v=bridgeVisibility(now,r);return v.visible?{event:r.event,replayed:true}:{event:null,restricted:true,summary:v.summary,replayed:true};
      }
      if(job.state==='archived'||cmd.expectedRevision!==(prior?.event.revision??0)||cmd.expectedSha256!==(prior?.event.sha256??null)||!a||a.event.revision!==cmd.assignmentRevision||a.event.sha256!==cmd.assignmentSha256)
        return workpaperConflict('Refresh the job, cutoff and assigned policy before saving its price bridge.');
      if(!factVisibility(now,a.source))requireGrant(now,'documents:read',job.branchId);
      const preview=await currentPricePreview(c,now,job,cutoff,a.event);
      if(prior&&(!bridgeVisibility(now,prior).visible||prior.event.data.claimScope==='available'&&preview.claimScope==='restricted'||prior.event.data.jobScope==='available'&&preview.jobScope==='restricted'))
        return workpaperConflict('This edition includes a wider source review. Use an account with access to the retained evidence.');
      if(preview.sha256!==cmd.previewSha256||preview.conflicts.length||prior?.event.data.sha256===preview.sha256)return workpaperConflict('Refresh the reconciled price evidence and resolve conflicting signed sources before saving a changed edition.');
      const e={id:randomUUID(),jobId,branchId:job.branchId,customerId:job.customerId,cutoff,revision:cmd.expectedRevision+1,previousSha256:cmd.expectedSha256,actor:now.subject,
        action:cmd.action,createdAt:new Date().toISOString(),data:preview,reason:cmd.reason,financialEffect:'none'},sha256=proposalHash(e);
      await c.query('INSERT INTO '+priceBridgeTable+'(tenant_id,entity_id,branch_id,job_id,customer_id,cutoff,id,revision,previous_revision,previous_sha256,actor,assignment_revision,assignment_sha256,event,event_sha256,request_key,request_sha256) '+
        'VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)',[now.tenantId,now.entityId,job.branchId,jobId,job.customerId,cutoff,e.id,e.revision,prior?.event.revision??null,e.previousSha256,
          now.subject,a.event.revision,a.event.sha256,e,sha256,key,hash]);return {event:{...e,sha256},replayed:false};
    });return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
