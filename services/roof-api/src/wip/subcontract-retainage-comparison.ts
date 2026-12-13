import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,evidence,headPin,id,positive,sha,wording,type V} from '../claims/amendment-base.js';
import {pageLimit} from '../claim-collections/collection-job-journal.js';
import {sourceParagraph} from '../claim-collections/mortgage-draws.js';
import {payeeKey,sourceDay} from '../claim-collections/mortgage-endorsements.js';
import {withScope} from '../db/scope.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {workpaperConflict,workpaperCorrupt} from './contract-facts.js';
import {nativeWipSubcontractRetainage} from './native-subcontract-retainage.js';
import {accountingCutoff} from './policy-assignments.js';
import {workpaperToday} from './policy-reviews.js';
import {reviewedJobSources} from './reviewed-job-sources.js';
import {signedJobAccess} from './signed-job-base.js';

export const subcontractTable='roof_ops.wip_subcontract_retainage_source_event';
const fields=['sourceSystem','accountReference','vendor','agreementReference','documentKey','reference','lineReference','kind','sourceDate','description','grossPayableCents','amountCents','original','evidence','reason'];
const economic=(v:V)=>proposalHash([payeeKey(v.vendor),payeeKey(v.documentKey),payeeKey(v.lineReference),v.kind]);
const identity=(v:V)=>proposalHash([payeeKey(v.sourceSystem),payeeKey(v.accountReference),economic(v)]);
const cents=(v:unknown)=>typeof v==='string'&&/^[1-9]\d{0,14}$/.test(v);
function input(p:V):V{
  const head=headPin(p),shared=['action','expectedRevision','expectedSha256'];
  if(p.action==='review_subcontract_retainage'){
    exact(p,[...shared,'decision','reason']);if(!['verify','return'].includes(p.decision))return bad('Select a decision on this subcontract source.');
    return {action:p.action,...head,decision:p.decision,reason:sourceParagraph(p.reason,1000,'the independent review basis')};
  }
  exact(p,[...shared,...fields]);if(p.action!=='record_subcontract_retainage'||!['hold','release'].includes(p.kind)||!cents(p.amountCents)||!head.expectedRevision&&p.reason!==null)
    return bad('Identify the actual subcontract payable line or release and its positive amount in whole cents.');
  let original=null;
  if(p.kind==='hold'){
    if(!cents(p.grossPayableCents)||BigInt(p.amountCents)>BigInt(p.grossPayableCents)||p.original!==null)return bad('Enter the gross payable for this source line including its held amount.');
  }else{
    if(p.grossPayableCents!==null)return bad('The existing payable supplies the gross cost for a release.');
    exact(p.original,['sourceId','revision','sha256']);if(!positive(p.original.revision)||!sha(p.original.sha256))return bad('Select the actual verified subcontract hold.');
    original={sourceId:id(p.original.sourceId),revision:p.original.revision,sha256:p.original.sha256};
  }
  return {action:p.action,...head,kind:p.kind,sourceSystem:wording(p.sourceSystem,100,'the posting system'),accountReference:wording(p.accountReference,160,'the accounting company'),
    vendor:wording(p.vendor,160,'the subcontractor'),agreementReference:wording(p.agreementReference,160,'the subcontract agreement'),documentKey:wording(p.documentKey,160,'the original document identity'),
    reference:wording(p.reference,160,'the posted payable or release reference'),lineReference:wording(p.lineReference,100,'the source line'),sourceDate:sourceDay(p.sourceDate),
    description:sourceParagraph(p.description,1000,'the payable or release basis'),grossPayableCents:p.grossPayableCents,amountCents:p.amountCents,original,evidence:evidence(p.evidence),
    reason:head.expectedRevision?wording(p.reason,500,'the source correction basis'):null};
}
function source(e:V):V{
  const d=e.data;return {sourceKind:'external_subcontract_retainage',bookStatus:'externally_recorded',id:e.id,sourceId:e.sourceId,revision:e.revision,sha256:e.sha256,jobId:e.jobId,
    branchId:e.branchId,customerId:e.customerId,...Object.fromEntries(fields.filter(k=>!['reason','evidence'].includes(k)).map(k=>[k,d[k]])),
    economicKey:economic(d),verifiedAt:e.createdAt,apiPath:'/v1/jobs/'+e.jobId+'/wip-workpaper/subcontract-retainage-sources/'+e.sourceId+'/revisions/'+e.revision};
}
async function originalHold(c:PoolClient,job:V,d:V,current=false):Promise<V|null>{
  if(d.kind==='hold')return null;const p=d.original,history=await subcontractHistory(c,job,p.sourceId,current?undefined:p.revision);
  const e=(current?history.filter(r=>r.event.status==='verified').at(-1):history.at(-1))?.event;
  if(!e||e.status!=='verified'||e.data.kind!=='hold'||e.revision!==p.revision||e.sha256!==p.sha256||e.data.sourceDate>d.sourceDate||
    payeeKey(e.data.vendor)!==payeeKey(d.vendor)||payeeKey(e.data.agreementReference)!==payeeKey(d.agreementReference)){
    if(current)return workpaperConflict('Choose the verified same-job hold for this vendor and agreement, dated through the release.');
    return workpaperCorrupt();
  }return e;
}
type Checked={source:V;originalKey:string|null;privateProof:boolean};
async function proof(c:PoolClient,job:V,e:V):Promise<Checked>{
  const o=await originalHold(c,job,e.data);return {source:source(e),originalKey:o?economic(o.data):null,privateProof:e.data.evidence.kind==='job_document'||o?.data.evidence.kind==='job_document'};
}
async function dated(c:PoolClient,job:V,cutoff?:string,skipId?:string|null){
  const {rows}=await c.query('SELECT * FROM (SELECT DISTINCT ON(source_id) source_id,revision,event FROM '+subcontractTable+
    " WHERE job_id=$1 AND event->>'status'='verified' AND ($3::uuid IS NULL OR source_id<>$3) ORDER BY source_id,revision DESC) s WHERE ($2::text IS NULL OR event#>>'{data,sourceDate}'<=$2) ORDER BY source_id",
    [job.id,cutoff??null,skipId??null]);const out:Checked[]=[];
  for(const row of rows){const e=(await subcontractHistory(c,job,row.source_id,row.revision)).at(-1)?.event;if(!e||e.status!=='verified')return workpaperCorrupt();out.push(await proof(c,job,e));}return out;
}
function groupSources(lines:Checked[]){
  const byKey=new Map<string,Checked[]>(),exceeded=new Set<string>();
  for(const r of lines){const rows=byKey.get(r.source.economicKey)??[];rows.push(r);byKey.set(r.source.economicKey,rows);}
  const groups:V[]=[...byKey].sort(([a],[b])=>a.localeCompare(b)).map(([key,rows])=>{
    rows.sort((a,b)=>a.source.sourceId.localeCompare(b.source.sourceId));
    const terms=new Set(rows.map(({source:s,originalKey})=>JSON.stringify([payeeKey(s.agreementReference),s.kind,s.sourceDate,s.grossPayableCents,s.amountCents,originalKey])));
    const valid=terms.size===1;return {key,status:valid?'available':'conflict',source:valid?rows[0]!.source:null,reports:rows.map(r=>r.source),originalKey:valid?rows[0]!.originalKey:null,
      reason:valid?null:'Subcontract source reports disagree about the original line, agreement, amount or date.',balance:null};});
  const holds=new Map(groups.filter(g=>g.source?.kind==='hold').map(g=>[g.key,g])),releases=new Map<string,V[]>();
  for(const g of groups)if(g.originalKey){const rows=releases.get(g.originalKey)??[];rows.push(g);releases.set(g.originalKey,rows);}
  for(const [key,rows] of releases){
    const h=holds.get(key),released=rows.reduce((n,g)=>n+BigInt(g.source.amountCents),0n);
    if(!h||released>BigInt(h.source.amountCents)||rows.some(g=>g.source.sourceDate<h.source.sourceDate||payeeKey(g.source.agreementReference)!==payeeKey(h.source.agreementReference))){
      for(const g of [...(h?[h]:[]),...rows]){g.status='conflict';g.source=null;g.reason='The releases exceed or conflict with their original subcontract hold.';exceeded.add(g.key);}
    }
  }
  let gross=0n,held=0n,released=0n;
  for(const group of holds.values())if(group.source){
    const amount=BigInt(group.source.amountCents),paid=(releases.get(group.key)??[]).reduce((n,x)=>n+BigInt(x.source.amountCents),0n);
    group.balance={heldCents:String(amount),releasedCents:String(paid),remainingHeldCents:String(amount-paid),incrementalCostCents:'0'};
    gross+=BigInt(group.source.grossPayableCents);held+=amount;released+=paid;
  }
  return {groups,exceeded,totals:{grossPayableCents:String(gross),heldCents:String(held),releasedCents:String(released),remainingHeldCents:String(held-released),incrementalCostCents:'0'}};
}
const journal=reviewedJobSources({table:subcontractTable,path:'subcontract-retainage-sources',recordAction:'record_subcontract_retainage',input,
  pick:cmd=>Object.fromEntries(fields.map(k=>[k,cmd[k]])),sourceKey:identity,project:source,
  validateObservation(cmd,active){
    if(cmd.sourceDate>workpaperToday())return bad('Choose the actual posting date through today.');
    if(active&&identity(active.data)!==identity(cmd))return workpaperConflict('Keep this original vendor document line and transaction kind when correcting its terms.');
  },
  async relatedVisible(c,job,e){return (await originalHold(c,job,e.data))?.data.evidence.kind!=='job_document';},
  async validateSource(c,now,job,sourceId,data){
    const o=await originalHold(c,job,data,true);if(o?.data.evidence.kind==='job_document')requireGrant(now,'documents:read',job.branchId);
    const current=await dated(c,job,undefined,sourceId),i=sourceId??randomUUID(),s=source({id:i,sourceId:i,sha256:proposalHash(data),revision:0,jobId:job.id,branchId:job.branchId,customerId:job.customerId,createdAt:'',data});
    current.push({source:s,originalKey:o?economic(o.data):null,privateProof:false});
    if(groupSources(current).exceeded.has(s.economicKey))return workpaperConflict('The release exceeds the remaining verified hold or its original terms have changed.');
  }});
export const subcontractHistory=journal.history,subcontractPreservation=journal.preservation;
export function registerSubcontractComparison(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  journal.register(app,pool,guard,context);
  const A='/v1/jobs/:jobId/wip-workpaper/subcontract-retainage/:cutoff',opts={preHandler:guard};
  for(const suffix of ['','/sources','/native-context'])app.get(A+suffix,opts,async(req,reply)=>{
    const p=req.params as V,q=req.query as V,jobId=id(p.jobId),cutoff=accountingCutoff(p.cutoff),ctx=context(req);exact(q,suffix==='/sources'?['afterKey','limit']:[],[]);
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId);requireGrant(now,'finance:read',job.branchId);
      if(suffix==='/native-context')return nativeWipSubcontractRetainage(c,now,job,cutoff);
      const all=await dated(c,job,cutoff),docs=now.grants.includes('documents:read'),visible=all.filter(r=>!r.privateProof||docs),scope={external:docs?'available':'restricted'},v=groupSources(visible);
      const complete=visible.length===all.length&&v.groups.every(g=>g.status==='available');
      if(suffix==='/sources'){
        if(q.afterKey!==undefined&&!sha(q.afterKey))return bad('Use the next subcontract source cursor.');
        const limit=pageLimit(q.limit),rows=v.groups.filter(g=>q.afterKey===undefined||g.key>q.afterKey),items=rows.slice(0,limit);
        return {items:complete?items:items.map(g=>({...g,balance:null})),nextAfterKey:rows.length>limit?items.at(-1)!.key:null,scope,financialEffect:'none'};
      }
      return {jobId,cutoff,scope,complete,totals:complete?v.totals:null,financialEffect:'none'};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
}
