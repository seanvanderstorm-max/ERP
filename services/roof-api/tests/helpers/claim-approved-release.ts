import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import type {FastifyInstance} from 'fastify';
import {calendarDay} from '../../src/supplements/package-submissions.js';
import {fileHead} from './depreciation-file.js';

/** Build a filed and independently reviewed request on the supplied existing claim. */
export async function createApprovedRelease(app:FastifyInstance,claimId:string,actor:string,reviewer:string){
  const base='/v1/claims/'+claimId,F=base+'/depreciation-file',day=calendarDay(new Date().toISOString(),'America/Chicago');
  const get=(path:string)=>app.inject({url:path,headers:{authorization:actor}});
  const post=(path:string,payload:object,who=actor)=>app.inject({method:'POST',url:path,payload,headers:{authorization:who,'idempotency-key':randomUUID()}});
  const save=async(path:string,cmd:object,who=actor)=>{const r=await post(path,cmd,who);assert.equal(r.statusCode,201,r.body);return r.json().event;};
  const evidence={kind:'external_reference',reference:'Controller retained source document',sha256:null};
  const statement=(await get(base+'/carrier-statement')).json();
  const s=await save(base+'/carrier-statement',{expectedRevision:0,expectedSha256:null,claimSha256:statement.claimSha256,statementDate:day,sourceReference:'Carrier statement',
    rcvCents:'100000',statedAcvCents:null,recoverableDepreciationCents:'10000',nonrecoverableDepreciationCents:null,deductibleCents:null,statedPriorPaymentsCents:null});
  const o=await save(F,{action:'open',expectedRevision:0,expectedSha256:null,statementRevision:1,statementSha256:s.sha256});
  const q=await save(F,{action:'require_evidence_item',...fileHead(o),itemName:'Paid invoice',requirementReference:'Carrier requirement',ownerName:null});
  const completion=await save(F,{action:'record_completion_evidence',...fileHead(q),itemId:q.id,requirementSha256:q.sha256,completedDate:null,note:null,evidence});
  const packet=await save(F,{action:'prepare_packet',...fileHead(completion),priorPacketSha256:null,title:'Depreciation request',reason:null,note:null,
    evidence:[{itemId:q.id,completionSha256:completion.sha256}],requests:[{code:'RF',description:'Completed roof work',amountCents:'10000',evidenceItemIds:[q.id]}]});
  const r=await save(F,{action:'review_packet',...fileHead(packet),packetVersion:1,packetSha256:packet.sha256,decision:'accept',reason:'Independently checked the source file'},reviewer);
  const filing=await save(F,{action:'record_filing',...fileHead(r),packetVersion:1,packetSha256:packet.sha256,reviewSha256:r.sha256,filedDate:day,carrierReference:'Carrier filing receipt',
    channel:'carrier_portal',recipientName:null,evidence});
  const decision=await save(F,{action:'record_carrier_decision',...fileHead(filing),filingId:filing.id,filingSha256:filing.sha256,decisionDate:day,
    carrierReference:'Carrier release approval',approvedCents:'10000',approvedReason:'Approved roof repairs',deniedCents:'0',deniedReason:null,evidence});
  return {F,day,decision,post,get};
}
