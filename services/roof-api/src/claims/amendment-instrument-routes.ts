import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {bad,conflict,id,positive,verifyPrivateEvidence,type V} from './amendment-base.js';
import {instrumentInput,instrumentState,instrumentTable,recordedFacts,reviewedFacts,validateReservations} from './amendment-instruments.js';
import {priceCandidates} from './amendment-pricing.js';
import {claimId} from './carrier-estimate.js';
import {amendmentAccess,amendmentAt,commitments,requestKey} from './customer-amendments.js';

export function registerSignedInstruments(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const path='/v1/claims/:id/customer-amendments/:amendmentId/signed-instruments';
  for(const write of [false,true])app.route({method:write?'POST':'GET',url:path,preHandler:guard,handler:async(request,reply)=>{
    const claim=claimId(request),amendment=id((request.params as V).amendmentId),ctx=context(request),q=request.query as V;
    exact(q,write?[]:['beforeRevision'],[]);if(q.beforeRevision!==undefined&&(typeof q.beforeRevision!=='string'||!/^[1-9]\d{0,9}$/.test(q.beforeRevision)||!positive(Number(q.beforeRevision))))return bad('Use a valid instrument history cursor.');
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await amendmentAccess(c,ctx,claim,write),a=await amendmentAt(c,claim,amendment);
      if(!a)throw new ApiError('NOT_FOUND',404,'Customer amendment not found.');
      const state=await instrumentState(c,a),head=state.events.at(-1)??null;
      if(!write){
        const rows=state.events.filter(v=>q.beforeRevision===undefined||v.revision<Number(q.beforeRevision)).reverse(),items=rows.slice(0,25);
        return {revision:head?.revision??0,sha256:head?.sha256??null,originalAuthority:state.original,latestAuthority:state.latestAuthority,effectiveAuthority:state.effective,
          pending:state.pending,items,nextBeforeRevision:rows.length>25?items.at(-1)!.revision:null,
          candidates:state.original?priceCandidates(state.edition,await commitments(c,claim,amendment)):[]};
      }
      const cmd=instrumentInput(request.body as V),recording=cmd.action==='record';
      requireGrant(now,recording?'contracts:create':'contracts:accept',job.branchId);
      const key=requestKey(request),digest=proposalHash({claimId:claim,amendmentId:amendment,...cmd});
      const taken=(await c.query('SELECT amendment_id,id,request_sha256 FROM '+instrumentTable+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
      if(taken){
        const found=state.events.find(x=>x.id===taken.id);if(taken.amendment_id!==amendment||taken.request_sha256!==digest||!found)return conflict('This key belongs to another signed instrument action.');
        return {event:found,replayed:true};
      }
      if(job.state==='archived')return conflict('Archived jobs cannot accept later signed instruments.');
      if(!state.latestAuthority)return conflict('First independently verify the customer signature for this amendment.');
      if(cmd.expectedRevision!==(head?.revision??0)||cmd.expectedSha256!==(head?.sha256??null))return conflict('The signed instrument history changed. Refresh before saving.');
      const createdAt=new Date().toISOString();
      const facts=recording?recordedFacts(cmd,state.latestAuthority,state.pending,state.authorities,now.subject,createdAt):reviewedFacts(cmd,state.pending,now.subject);
      if(facts.evidence.kind==='job_document'){requireGrant(now,'documents:read',job.branchId);await verifyPrivateEvidence(c,job.id,facts.evidence,cmd.action!=='return');}
      if(cmd.action!=='return')validateReservations(state.edition,facts.sourceAllocations,await commitments(c,claim,amendment));
      const event={id:randomUUID(),claimId:claim,jobId:job.id,branchId:job.branchId,amendmentId:amendment,customerId:a.base.customerId,revision:cmd.expectedRevision+1,
        previousSha256:cmd.expectedSha256,actor:now.subject,createdAt,...facts,financialEffect:'none'},hash=proposalHash(event);
      await c.query(`INSERT INTO ${instrumentTable}(tenant_id,entity_id,claim_id,job_id,branch_id,amendment_id,id,revision,previous_revision,previous_sha256,actor,
        status,decision_revision,decision_sha256,document_version_id,event,event_sha256,request_key,request_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
        [now.tenantId,now.entityId,claim,job.id,job.branchId,amendment,event.id,event.revision,head?.revision??null,event.previousSha256,now.subject,
          event.status,event.originalDecision.revision,event.originalDecision.sha256,event.evidence.versionId??null,event,hash,key,digest]);
      return {event:{...event,sha256:hash},replayed:false};
    },!write);
    return reply.code(!write||'replayed' in result&&result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  }});
}
