import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {id,verifyPrivateEvidence,type V} from '../claims/amendment-base.js';
import {requestKey} from '../claims/customer-amendments.js';
import {withScope} from '../db/scope.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {factVisibility,workpaperConflict,workpaperCorrupt,workpaperMissing,workpaperRevision} from './contract-facts.js';
import {acceptanceContext,acceptanceDetails,acceptanceHistory,acceptanceInput,acceptancePin,acceptanceStates,datedAcceptanceRecords,acceptanceTable,acceptanceVisible,allocationPrice,obligationState,type AcceptanceReceipt} from './customer-acceptance-journal.js';
import {accountingCutoff} from './policy-assignments.js';
import {bridgePin,bridgeVisibility} from './price-bridge.js';
import {signedJobAccess} from './signed-job-base.js';

export async function acceptanceView(c:PoolClient,now:RequestContext,job:V,cutoff:string,history:AcceptanceReceipt[],selected?:number){
  const b=await acceptanceContext(c,job,cutoff),latest=b.assignments.at(-1),a=selected?b.assignments[selected-1]??workpaperMissing():latest;
  const status=!a?'missing_assignment':!factVisibility(now,a.source)?'restricted':a.event.policy.method!=='point_in_time_acceptance'?'not_applicable':'ready';
  const available=status==='ready',map=available?b.maps[a!.event.obligations.revision-1]!.event:null;
  const pr=available?b.prices.filter(p=>p.event.data.assignment.sha256===a!.event.sha256).at(-1):null,price=pr&&bridgeVisibility(now,pr).visible?allocationPrice(pr.event):null;
  const states=acceptanceStates(datedAcceptanceRecords(history,cutoff)),editable=available&&latest?.event.id===a!.event.id&&job.state!=='archived',rows:V[]=[];let allocated=0n,hidden=!!pr&&!price;
  for(const obligation of map?.data.obligations??[]){
    const st=obligationState(states,map!,obligation.code),within=st.active&&st.active.event.acceptedDate<=cutoff?st.active:null;
    const restricted=!!within&&!acceptanceVisible(now,within)||!!st.pending&&!acceptanceVisible(now,st.pending),active=within&&!restricted?within.event:null,pending=st.pending&&!restricted?st.pending.event:null;
    hidden||=restricted;const allocatedCents=active&&price&&active.price?.authoritySha256===price.authoritySha256?active.allocatedCents:null;
    if(allocatedCents!==null)allocated+=BigInt(allocatedCents);
    rows.push({obligation,status:restricted?'restricted':active?'accepted':'pending',active,pending,allocationStatus:restricted?'restricted':allocatedCents!==null?'verified':active?.allocatedCents!=null?'price_changed':'unallocated',
      allocatedCents,canRecord:editable&&!restricted&&!st.pending&&now.grants.includes('finance:write'),
      canReview:editable&&!restricted&&!!pending&&pending.actor!==now.subject&&now.grants.includes('finance:review')});
  }
  const head=history.at(-1)?.event,priced=!!price&&!hidden;
  return {jobId:job.id,cutoff,revision:head?.revision??0,sha256:head?.sha256??null,status,assignment:a&&status!=='restricted'?bridgePin(a.event):null,
    policy:a&&status!=='restricted'?a.event.policy:null,obligations:available?a!.event.obligations:null,price,items:rows,
    totals:{signedPriceCents:price?.closingCents??null,verifiedAllocatedCents:priced?String(allocated):null,unallocatedPriceCents:priced?String(BigInt(price.closingCents)-allocated):null},financialEffect:'none'};
}
function checkAllocation(history:AcceptanceReceipt[],now:RequestContext,map:V,code:string,price:V,amount:string){
  let total=BigInt(amount);for(const s of acceptanceStates(history).values()){
    const r=s.active;if(!r||r.event.obligations.sha256!==map.sha256||r.event.obligation.code===code||r.event.allocatedCents===null||r.event.price.authoritySha256!==price.authoritySha256)continue;
    if(!acceptanceVisible(now,r))return workpaperConflict('Access to the other allocations supported by this signed price is required.');total+=BigInt(r.event.allocatedCents);
  }
  if(total>BigInt(price.closingCents))return workpaperConflict('The verified allocations for these obligations would exceed the signed contract price.');
}
export function registerCustomerAcceptances(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const A='/v1/jobs/:jobId/wip-workpaper/acceptances/:cutoff',opts={preHandler:guard};
  for(const suffix of ['','/revisions/:revision'])app.get(A+suffix,opts,async(req,reply)=>{
    const p=req.params as V,q=req.query as V,ctx=context(req),jobId=id(p.jobId),cutoff=accountingCutoff(p.cutoff);exact(q,suffix?[]:['assignmentRevision'],[]);
    const rev=p.revision===undefined?undefined:workpaperRevision(p.revision),selected=q.assignmentRevision===undefined?undefined:workpaperRevision(q.assignmentRevision);
    const result=await withScope(pool,ctx,async c=>{const {now,job}=await signedJobAccess(c,ctx,jobId);requireGrant(now,'finance:read',job.branchId);
      const h=await acceptanceHistory(c,job,rev);if(rev!==undefined){const r=h.at(-1);if(r?.event.revision!==rev)return workpaperMissing();return acceptanceVisible(now,r)?{event:r.event}:{event:null,restricted:true};}
      return acceptanceView(c,now,job,cutoff,h,selected);
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.post(A,opts,async(req,reply)=>{
    const p=req.params as V,ctx=context(req),jobId=id(p.jobId),cutoff=accountingCutoff(p.cutoff),cmd=acceptanceInput(req.body as V),key=requestKey(req),hash=proposalHash({jobId,cutoff,...cmd});exact(req.query as V,[]);
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId,true);requireGrant(now,'finance:read',job.branchId);requireGrant(now,cmd.action==='record_acceptance'?'finance:write':'finance:review',job.branchId);
      const h=await acceptanceHistory(c,job),head=h.at(-1)?.event,used=(await c.query('SELECT id,request_sha256 FROM '+acceptanceTable+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
      if(used){if(used.request_sha256!==hash)return workpaperConflict('This key belongs to a different obligation record.');const r=h.find(r=>r.event.id===used.id)??workpaperCorrupt();
        return acceptanceVisible(now,r)?{event:r.event,replayed:true}:{event:null,restricted:true,replayed:true};}
      if(job.state==='archived'||cmd.expectedRevision!==(head?.revision??0)||cmd.expectedSha256!==(head?.sha256??null))return workpaperConflict('Refresh the job acceptance history before recording a change.');
      const b=await acceptanceContext(c,job,cutoff),a=b.assignments.at(-1),map=a&&b.maps[a.event.obligations.revision-1]?.event;
      if(!a||!map||a.event.policy.method!=='point_in_time_acceptance'||!factVisibility(now,a.source))return workpaperConflict('Select an available cutoff with an approved customer-acceptance policy.');
      const pr=b.prices.filter(p=>p.event.data.assignment.sha256===a.event.sha256).at(-1),price=pr&&bridgeVisibility(now,pr).visible?allocationPrice(pr.event):null,states=acceptanceStates(h);
      let fields:V;
      if(cmd.action==='record_acceptance'){
        const ob=map.data.obligations.find((v:V)=>v.code===cmd.obligationCode),st=obligationState(states,map,cmd.obligationCode);
        if(cmd.assignmentRevision!==a.event.revision||cmd.assignmentSha256!==a.event.sha256||!ob||st.pending||st.active&&!acceptanceVisible(now,st.active))return workpaperConflict('Refresh the mapped obligation and its pending evidence.');
        if(cmd.mode==='withdraw'&&!st.active||cmd.acceptedDate&&(cmd.acceptedDate<a.event.base.signedDate||cmd.acceptedDate>cutoff))return workpaperConflict('Select an existing acceptance for withdrawal or an actual signed acceptance date within this contract and cutoff.');
        if(cmd.allocatedCents!==null){
          if(!price||price.revision!==cmd.priceRevision||price.sha256!==cmd.priceSha256)return workpaperConflict('Choose the current signed price edition for this mapped obligation.');
          checkAllocation(h,now,map,ob.code,price,cmd.allocatedCents);
        }
        const allocation=cmd.allocatedCents===null?null:price;
        if(st.active&&proposalHash(acceptanceDetails(st.active.event))===proposalHash(acceptanceDetails(cmd))&&proposalHash(st.active.event.price)===proposalHash(allocation))return workpaperConflict('Change the acceptance evidence or its supported allocation before proposing an update.');
        fields={cutoff,assignment:bridgePin(a.event),policy:a.event.policy,obligations:a.event.obligations,obligation:ob,...acceptanceDetails(cmd),price:allocation,target:null,decision:null};
      }else{
        const r=h.find(v=>v.event.id===cmd.targetId),t=r?.event;
        if(!r||!t||!acceptanceVisible(now,r)||t.actor===now.subject||t.sha256!==cmd.targetSha256||t.obligations.sha256!==map.sha256||obligationState(states,map,t.obligation.code).pending?.event.id!==t.id)
          return workpaperConflict('An independent reviewer must select the original open observation for the mapped obligation.');
        if(cmd.decision==='verify'&&t.allocatedCents!==null){if(!price||price.authoritySha256!==t.price.authoritySha256)return workpaperConflict('Return this allocation for reassessment against the changed signed price.');checkAllocation(h,now,map,t.obligation.code,price,t.allocatedCents);}
        fields={cutoff:t.cutoff,assignment:t.assignment,policy:t.policy,obligations:t.obligations,obligation:t.obligation,...acceptanceDetails(t),price:t.price,target:acceptancePin(t),decision:cmd.decision};
      }
      if(fields.evidence.kind==='job_document')requireGrant(now,'documents:read',job.branchId);await verifyPrivateEvidence(c,jobId,fields.evidence,cmd.decision!=='return');
      const e:V={id:randomUUID(),jobId,branchId:job.branchId,customerId:job.customerId,entryCutoff:cutoff,revision:cmd.expectedRevision+1,previousSha256:cmd.expectedSha256,actor:now.subject,
        createdAt:new Date().toISOString(),action:cmd.action,...fields,reason:cmd.reason,financialEffect:'none'},sha256=proposalHash(e);
      await c.query('INSERT INTO '+acceptanceTable+'(tenant_id,entity_id,branch_id,job_id,customer_id,cutoff,id,revision,previous_revision,previous_sha256,actor,price_revision,price_sha256,assignment_revision,assignment_sha256,document_version_id,event,event_sha256,request_key,request_sha256) '+
        'VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)',[now.tenantId,now.entityId,job.branchId,jobId,job.customerId,e.cutoff,e.id,e.revision,head?.revision??null,e.previousSha256,now.subject,
          e.price?.revision??null,e.price?.sha256??null,e.assignment.revision,e.assignment.sha256,e.evidence.versionId??null,e,sha256,key,hash]);return {event:{...e,sha256},replayed:false};
    });return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
