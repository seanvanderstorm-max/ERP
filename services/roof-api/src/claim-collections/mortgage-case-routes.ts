import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,id,positive,verifyPrivateEvidence,type V} from '../claims/amendment-base.js';
import {requestKey} from '../claims/customer-amendments.js';
import {withScope} from '../db/scope.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {heldCheckAt,heldReleasePage} from './held-checks.js';
import {emptyEndorsements} from './mortgage-endorsements.js';
import {mortgageWorkflow} from './mortgage-actions.js';
import {verifyPacketSources} from './mortgage-packets.js';
import {protectedPackets} from './mortgage-document-issues.js';
import {emptyCustody} from './mortgage-custody.js';
import {emptyDraws} from './mortgage-draws.js';
import {emptyInspections} from './mortgage-inspections.js';
import {emptyDrawMatches,releaseBalance,releasePin} from './mortgage-draw-matches.js';
import {instrumentView} from './mortgage-instruments.js';
import {withBankReturn} from './mortgage-case.js';
import {heldReturnHistory} from './held-check-returns.js';
import {caseConflict,caseCorrupt} from './mortgage-errors.js';
import {assertReplacementLink,caseTable,heldCheckPin,mortgageHistory,mortgageInput,mortgageRecords,openFacts} from './mortgage-case.js';
import {collectionCaseAccess as access,collectionWrite as write} from './case-access.js';

export function registerMortgageCases(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const opts={preHandler:guard},C='/v1/claims/:id/held-checks/:checkId/mortgage-case';
  app.get(C+'/release-candidates',opts,async(request,reply)=>{
    const claim=id((request.params as V).id),caseId=id((request.params as V).checkId),ctx=context(request),q=request.query as V;
    exact(q,['limit','beforeRevision'],[]);
    if(q.limit!==undefined&&(typeof q.limit!=='string'||!/^[1-9]\d{0,2}$/.test(q.limit)||Number(q.limit)>100))return bad('Choose a page size from 1 to 100.');
    if(q.beforeRevision!==undefined&&(typeof q.beforeRevision!=='string'||!/^[1-9]\d{0,9}$/.test(q.beforeRevision)||!positive(Number(q.beforeRevision))))return bad('Use a valid release cursor.');
    const limit=Number(q.limit??25),result=await withScope(pool,ctx,async c=>{
      const {job}=await access(c,ctx,claim),check=await heldCheckAt(c,claim,caseId);if(check.jobId!==job.id||check.branchId!==job.branchId)return caseCorrupt();
      const {record}=await mortgageHistory(c,claim,caseId);if(!record)return caseConflict('Open the mortgage collection case to view its release matches.');
      const events=await heldReleasePage(c,claim,caseId,q.beforeRevision===undefined?null:Number(q.beforeRevision),limit+1);
      const items=events.slice(0,limit).map(e=>{const release=releasePin(e);return {release,...releaseBalance(record.drawMatches?.items??[],release)};});
      return {items,nextBeforeRevision:events.length>limit?items.at(-1)!.release.revision:null};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.get('/v1/claims/:id/mortgage-cases',opts,async(request,reply)=>{
    const claim=id((request.params as V).id),ctx=context(request),q=request.query as V;exact(q,['limit','afterId'],[]);
    if(q.limit!==undefined&&(typeof q.limit!=='string'||!/^[1-9]\d{0,2}$/.test(q.limit)||Number(q.limit)>100))return bad('Choose a page size from 1 to 100.');
    const after=q.afterId===undefined?null:id(q.afterId),limit=Number(q.limit??25);
    const result=await withScope(pool,ctx,async c=>{
      await access(c,ctx,claim);const rows=await mortgageRecords(c,claim,after,limit+1),items=rows.slice(0,limit);
      return {items,nextAfterId:rows.length>limit?items.at(-1)!.caseId:null};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
  for(const history of [false,true])app.get(C+(history?'/history':''),opts,async(request,reply)=>{
    const claim=id((request.params as V).id),caseId=id((request.params as V).checkId),ctx=context(request),q=request.query as V;exact(q,history?['beforeRevision']:[],[]);
    if(q.beforeRevision!==undefined&&(typeof q.beforeRevision!=='string'||!/^[1-9]\d{0,9}$/.test(q.beforeRevision)||!positive(Number(q.beforeRevision))))return bad('Use a valid case history cursor.');
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await access(c,ctx,claim),current=await heldCheckAt(c,claim,caseId);if(current.jobId!==job.id||current.branchId!==job.branchId)return caseCorrupt();
      const state=await mortgageHistory(c,claim,caseId);
      if(history){
        const rows=state.events.filter(e=>q.beforeRevision===undefined||e.revision<Number(q.beforeRevision)).reverse(),items=rows.slice(0,25);
        return {items,nextBeforeRevision:rows.length>25?items.at(-1)!.revision:null};
      }
      const latest=state.events.at(-1),writable=!!state.record&&job.state!=='archived'&&now.grants.includes(write);
      const packets=state.record?.packets??{items:[],count:0},packetsWithDocumentIssues=protectedPackets(state.record);
      return {caseId:state.record?.caseId??null,revision:latest?.revision??0,sha256:latest?.sha256??null,case:state.record,currentCheck:heldCheckPin(current),
        endorsements:state.record?.endorsements??emptyEndorsements(),canManageEndorsements:writable,
        documentChecklist:state.documentChecklist,canManageChecklist:writable,packets,packetsWithDocumentIssues,
        custody:state.record?.custody??emptyCustody(),canManageCustody:writable,
        draws:state.record?.draws??emptyDraws(),canManageDraws:writable,
        inspections:state.record?.inspections??emptyInspections(),canManageInspections:writable,
        drawMatches:state.record?.drawMatches??emptyDrawMatches(),canManageDrawMatches:writable,
        instrumentStatus:withBankReturn(instrumentView(state.record,current),(await heldReturnHistory(c,claim,caseId)).active),canManageInstrument:writable,
        canVoidPacketObservation:writable&&packets.items.some((p:V)=>p.status==='recorded'&&!packetsWithDocumentIssues.includes(p.packetId)),
        canDeliverPacket:writable&&state.documentChecklist.items.some(v=>v.status==='completed'&&(v.completion.evidence.kind!=='job_document'||now.grants.includes('documents:read'))),
        canOpen:!state.record&&job.state!=='archived'&&now.grants.includes(write)&&BigInt(current.remainingCents)>0n,
        canOpenForReconciliation:!state.record&&job.state!=='archived'&&now.grants.includes(write)&&current.remainingCents==='0'&&BigInt(current.releasedCents)>0n,financialEffect:'none'};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.post(C,opts,async(request,reply)=>{
    exact(request.query as V,[]);const claim=id((request.params as V).id),caseId=id((request.params as V).checkId),ctx=context(request),key=requestKey(request);
    const cmd=mortgageInput(request.body as V),digest=proposalHash({claimId:claim,caseId,...cmd});
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await access(c,ctx,claim,true);
      const current=await heldCheckAt(c,claim,caseId);if(current.jobId!==job.id||current.branchId!==job.branchId)return caseCorrupt();
      const state=await mortgageHistory(c,claim,caseId),duplicate=(await c.query('SELECT id,case_id,claim_id,request_sha256 FROM '+caseTable+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
      if(duplicate){
        if(duplicate.case_id!==caseId||duplicate.claim_id!==claim||duplicate.request_sha256!==digest)return caseConflict('This key belongs to another collection case action.');
        const event=state.events.find(v=>v.id===duplicate.id);if(!event)return caseCorrupt();return {event,replayed:true};
      }
      if(job.state==='archived')return caseConflict('Archived jobs cannot accept collection case activity.');
      const prior=state.events.at(-1);
      if(cmd.expectedRevision!==(prior?.revision??0)||cmd.expectedSha256!==(prior?.sha256??null))return caseConflict('The mortgage case changed. Refresh before saving.');
      const eventId=randomUUID(),createdAt=new Date().toISOString(),workflow=mortgageWorkflow(cmd.action);
      let related:V|undefined;
      if(cmd.action==='match_draw_release')related=await heldCheckAt(c,claim,caseId,cmd.releaseRevision);
      if(cmd.action==='record_check_stop')related=current;
      if(cmd.action==='link_replacement_check')related=await heldCheckAt(c,claim,cmd.replacementCheckId);
      const data:V=workflow?workflow.facts(cmd,state.record,eventId,createdAt,related):openFacts(cmd,current,state.record);
      if(cmd.action==='link_replacement_check')await assertReplacementLink(c,claim,caseId,cmd.replacementCheckId);
      const source=workflow?state.record!.heldCheck:current;
      if(data.evidence?.kind==='job_document'){requireGrant(now,'documents:read',job.branchId);await verifyPrivateEvidence(c,job.id,data.evidence,true);}
      if(cmd.action==='deliver_packet')await verifyPacketSources(c,now,job,data.documents);
      const event={id:eventId,caseId,claimId:claim,jobId:job.id,branchId:job.branchId,revision:cmd.expectedRevision+1,previousSha256:cmd.expectedSha256,
        actor:now.subject,action:cmd.action,createdAt,data,financialEffect:'none'},hash=proposalHash(event);
      await c.query(`INSERT INTO ${caseTable}(tenant_id,entity_id,claim_id,job_id,branch_id,case_id,id,revision,actor,previous_revision,previous_sha256,
        check_revision,check_sha256,action,event,event_sha256,request_key,request_sha256,document_version_id,matched_release_revision,matched_release_sha256,
        stop_check_revision,stop_check_sha256,replacement_check_id,replacement_revision,replacement_sha256)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26)`,
        [now.tenantId,now.entityId,claim,job.id,job.branchId,caseId,event.id,event.revision,now.subject,prior?.revision??null,event.previousSha256,
          source.revision,source.sha256,event.action,event,hash,key,digest,data.evidence?.versionId??null,data.release?.revision??null,data.release?.sha256??null,
          cmd.action==='record_check_stop'?data.instrument.revision:null,cmd.action==='record_check_stop'?data.instrument.sha256:null,
          cmd.action==='link_replacement_check'?data.instrument.checkId:null,cmd.action==='link_replacement_check'?data.instrument.revision:null,
          cmd.action==='link_replacement_check'?data.instrument.sha256:null]);
      return {event:{...event,sha256:hash},replayed:false};
    });return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
