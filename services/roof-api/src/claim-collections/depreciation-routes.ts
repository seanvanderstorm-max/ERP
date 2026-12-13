import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,id,positive,verifyPrivateEvidence,type V} from '../claims/amendment-base.js';
import {estimateSource,statementPage} from '../claims/carrier-estimate.js';
import {requestKey} from '../claims/customer-amendments.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {collectionCaseAccess,collectionWrite} from './case-access.js';
import {depreciationHistory,depreciationTable,fileConflict,fileCorrupt,fileFacts,fileInput,statementPin} from './depreciation-file.js';
import {emptyDeadline} from './depreciation-deadlines.js';
import {emptyEvidenceList} from './depreciation-evidence.js';
import {comparePackets,emptyRequestPackets,packetEntry,verifyPacketDocuments} from './depreciation-packets.js';
import {packetReviewView} from './depreciation-reviews.js';
import {emptyFilings,filingCandidates} from './depreciation-filings.js';
import {emptyDeficiencies,voidableFilings} from './depreciation-deficiencies.js';
import {replySummary} from './depreciation-replies.js';
import {carrierDecisionView} from './depreciation-decisions.js';
import {applicationCapacity,readCollectionApplication,writeReservation} from './collection-application-capacity.js';
import {isReceiptMatch,receiptMatchView,voidableDecisionIds} from './depreciation-receipt-matches.js';
import {requireAccountingSources} from './collection-application-routes.js';
import {canRecordRecoverability,recoverabilityReport} from './depreciation-recoverability.js';

export function registerDepreciationFile(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const F='/v1/claims/:id/depreciation-file',opts={preHandler:guard};
  app.get(F+'/recoverability',opts,async(request,reply)=>{
    const claim=id((request.params as V).id),q=request.query as V,ctx=context(request);exact(q,['statementRevision'],[]);
    if(q.statementRevision!==undefined&&(typeof q.statementRevision!=='string'||!/^\d{1,10}$/.test(q.statementRevision)||!positive(Number(q.statementRevision))))return bad('Select a valid statement edition.');
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await collectionCaseAccess(c,ctx,claim),{file}=await depreciationHistory(c,claim);
      if(!file)return {report:null,canReview:false};
      const revision=q.statementRevision===undefined?undefined:Number(q.statementRevision),s=await estimateSource(c,claim,'carrier_statement',revision);
      if(!s)throw new ApiError('NOT_FOUND',404,'This statement edition was not found on the claim.');
      if(s.jobId!==job.id||s.branchId!==job.branchId)return fileCorrupt();
      const report=recoverabilityReport(file,statementPin(s));return {report,canReview:job.state!=='archived'&&now.grants.includes(collectionWrite)&&canRecordRecoverability(file,report)};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
  for(const suffix of ['/packets','/packets/:version','/packets/compare'])app.get(F+suffix,opts,async(request,reply)=>{
    const claim=id((request.params as V).id),q=request.query as V,ctx=context(request),list=suffix==='/packets',compare=suffix.endsWith('/compare');
    exact(q,list?['beforeVersion','limit']:compare?['fromVersion','toVersion']:[],compare?['fromVersion','toVersion']:[]);
    const number=(v:unknown)=>typeof v==='string'&&/^[1-9]\d{0,9}$/.test(v)&&positive(Number(v))?Number(v):bad('Choose a valid positive packet edition or page size.');
    const limit=list&&q.limit!==undefined?number(q.limit):25,before=list&&q.beforeVersion!==undefined?number(q.beforeVersion):null;
    if(limit>100)return bad('Choose up to 100 packet editions per page.');
    const result=await withScope(pool,ctx,async c=>{
      await collectionCaseAccess(c,ctx,claim);const {events}=await depreciationHistory(c,claim);
      const packets=events.filter(e=>e.action==='prepare_packet').map(packetEntry);
      function byVersion(n:number){
        const packet=packets.find(p=>p.version===n);if(!packet)throw new ApiError('NOT_FOUND',404,'This packet edition was not found on this claim.');return packet;
      }
      if(compare){const a=number(q.fromVersion),b=number(q.toVersion);if(a>=b)return bad('Select an earlier and a later packet edition.');return comparePackets(byVersion(a),byVersion(b));}
      if(!list)return {packet:byVersion(number((request.params as V).version))};
      const rows=packets.filter(v=>before===null||v.version<before).reverse(),items=rows.slice(0,limit);return {items,nextBeforeVersion:rows.length>limit?items.at(-1)!.version:null};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
  for(const suffix of ['','/sources','/statement','/history'])app.get(F+suffix,opts,async(request,reply)=>{
    const claim=id((request.params as V).id),q=request.query as V,paged=suffix==='/sources'||suffix==='/history';exact(q,paged?['beforeRevision','limit']:[],[]);
    if(q.beforeRevision!==undefined&&(typeof q.beforeRevision!=='string'||!/^[1-9]\d{0,9}$/.test(q.beforeRevision)||!positive(Number(q.beforeRevision))))return bad('Use a valid edition cursor.');
    if(q.limit!==undefined&&(typeof q.limit!=='string'||!/^[1-9]\d{0,2}$/.test(q.limit)||Number(q.limit)>100))return bad('Choose a page size from 1 to 100.');
    const before=q.beforeRevision===undefined?null:Number(q.beforeRevision),limit=Number(q.limit??25),ctx=context(request);
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await collectionCaseAccess(c,ctx,claim);
      if(suffix==='/sources'){
        const source=await statementPage(c,claim,before,limit+1),items=source.slice(0,limit).map(statementPin);
        return {items,nextBeforeRevision:source.length>limit?items.at(-1)!.revision:null};
      }
      const {events,file,statement}=await depreciationHistory(c,claim),head=events.at(-1);
      if(suffix==='/history'){
        const page=events.filter(e=>before===null||e.revision<before).reverse(),items=page.slice(0,limit);
        return {items,nextBeforeRevision:page.length>limit?items.at(-1)!.revision:null};
      }
      const current=await estimateSource(c,claim,'carrier_statement');
      if(suffix==='/statement'){
        if(!file||!statement)throw new ApiError('NOT_FOUND',404,'Open the depreciation file to view its original statement.');
        return {fileId:file.fileId,statement,currentStatementRevision:current!.revision,financialEffect:'none'};
      }
      const writable=job.state!=='archived'&&now.grants.includes(collectionWrite);
      const filings=file?.filings??emptyFilings(),candidates=filingCandidates(file,events),voidableFilingIds=voidableFilings(file);
      const canOpen=!file&&writable&&!!(await c.query("SELECT 1 FROM roof_ops.claim_carrier_statement WHERE claim_id=$1 AND event->>'recoverableDepreciationCents' IS NOT NULL LIMIT 1",[claim])).rowCount;
      return {file,revision:head?.revision??0,sha256:head?.sha256??null,latestStatement:current?statementPin(current):null,canOpen,
        filingDeadline:file?.filingDeadline??emptyDeadline(),canManageDeadline:!!file&&writable,
        completionChecklist:file?.completionChecklist??emptyEvidenceList(),canManageEvidence:!!file&&writable,
        requestPackets:file?.requestPackets??emptyRequestPackets(),packetReview:packetReviewView(file,now.subject,writable,now.grants.includes('documents:read')),
        filings,filingCandidates:candidates,canRecordFiling:writable&&candidates.length>0,voidableFilingIds,canVoidFiling:writable&&voidableFilingIds.length>0,
        deficiencies:file?.deficiencies??emptyDeficiencies(),replySummary:replySummary(file),canManageDeficiencies:writable&&!!filings.current,
        carrierDecisions:carrierDecisionView(file),canManageDecisions:writable&&!!filings.current,
        receiptMatches:receiptMatchView(file),voidableDecisionIds:voidableDecisionIds(file),canManageReceiptMatches:!!file&&writable&&now.grants.includes('cash:read')&&now.grants.includes('billing:read'),
        canPreparePacket:!!file&&writable&&BigInt(file.recoverableMaximumCents)>0n&&
          !!file.completionChecklist?.items.some((i:V)=>i.status==='completed'&&(i.completion.evidence.kind!=='job_document'||now.grants.includes('documents:read'))),financialEffect:'none'};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.post(F,opts,async(request,reply)=>{
    exact(request.query as V,[]);const claim=id((request.params as V).id),ctx=context(request),key=requestKey(request);
    const cmd=fileInput(request.body as V),digest=proposalHash({claimId:claim,...cmd});
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await collectionCaseAccess(c,ctx,claim,true),state=await depreciationHistory(c,claim);
      if(isReceiptMatch(cmd.action))requireAccountingSources(now,job.branchId);
      const duplicate=(await c.query('SELECT id,claim_id,request_sha256 FROM '+depreciationTable+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
      if(duplicate){
        if(duplicate.claim_id!==claim||duplicate.request_sha256!==digest)return fileConflict('This key belongs to a different depreciation action.');
        const event=state.events.find(e=>e.id===duplicate.id);if(!event)return fileCorrupt();return {event,replayed:true};
      }
      if(job.state==='archived')return fileConflict('Archived jobs cannot accept depreciation activity.');
      const prior=state.events.at(-1);if(cmd.expectedRevision!==(prior?.revision??0)||cmd.expectedSha256!==(prior?.sha256??null))return fileConflict('The depreciation file changed. Refresh before saving.');
      const source=cmd.action==='open'?await estimateSource(c,claim,'carrier_statement',cmd.statementRevision):state.statement,createdAt=new Date().toISOString();
      const comparison=cmd.action==='review_recoverability'?await estimateSource(c,claim,'carrier_statement',cmd.statementRevision):null;
      if(comparison&&(comparison.jobId!==job.id||comparison.branchId!==job.branchId))return fileCorrupt();
      const related=cmd.action==='match_decision_receipt'?await readCollectionApplication(c,job,cmd.source,true):comparison?statementPin(comparison):undefined;
      const eventId=randomUUID(),data=fileFacts(cmd,state.file,source,eventId,createdAt,now.subject,state.events,related);
      if(cmd.action==='match_decision_receipt'&&related){
        const cap=await applicationCapacity(c,job,related,cmd.decisionId);
        if(cap.ambiguous||cap.sameTarget||BigInt(cmd.amountCents)>BigInt(cap.availableCents))return fileConflict('This receipt application is already matched to the decision, has a conflicting source identity or has insufficient unallocated cents.');
      }
      if(source!.jobId!==job.id||source!.branchId!==job.branchId)return fileCorrupt();
      if(data.evidence?.kind==='job_document'){requireGrant(now,'documents:read',job.branchId);await verifyPrivateEvidence(c,job.id,data.evidence,true);}
      if(cmd.action==='prepare_packet')await verifyPacketDocuments(c,now,job,data.evidence);
      if(cmd.action==='review_packet'&&state.file!.requestPackets.latest.evidence.some((a:V)=>a.evidence.kind==='job_document'))requireGrant(now,'documents:read',job.branchId);
      const e={id:eventId,fileId:state.file?.fileId??eventId,claimId:claim,jobId:job.id,branchId:job.branchId,revision:cmd.expectedRevision+1,previousSha256:cmd.expectedSha256,
        actor:now.subject,action:cmd.action,createdAt,data,financialEffect:'none'},hash=proposalHash(e);
      await c.query(`INSERT INTO ${depreciationTable}(tenant_id,entity_id,claim_id,job_id,branch_id,file_id,id,revision,actor,previous_revision,previous_sha256,
        statement_revision,statement_sha256,action,event,event_sha256,request_key,request_sha256,document_version_id,compared_statement_revision,compared_statement_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)`,
        [now.tenantId,now.entityId,claim,job.id,job.branchId,e.fileId,e.id,e.revision,now.subject,prior?.revision??null,e.previousSha256,source!.revision,source!.sha256,e.action,e,hash,key,digest,data.evidence?.versionId??null,comparison?.revision??null,comparison?.sha256??null]);
      if(isReceiptMatch(cmd.action))await writeReservation(c,now,job,e);
      return {event:{...e,sha256:hash},replayed:false};
    });return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
