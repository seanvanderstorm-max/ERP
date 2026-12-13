import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient,QueryResult} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,id,type V} from '../claims/amendment-base.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {collectionCaseAccess} from './case-access.js';
import {collectionBranchAccess,journalPin,pageLimit} from './collection-job-journal.js';
import {collectionCursor,encodeCollectionCursor} from './collection-queue-cursor.js';
import {depreciationHistory,depreciationTable,fileCorrupt} from './depreciation-file.js';
import {receiptMatchView} from './depreciation-receipt-matches.js';
import {heldCheckAt} from './held-checks.js';
import {heldReturnHistory,heldReturnTable} from './held-check-returns.js';
import {caseTable,mortgageHistory} from './mortgage-case.js';
import {releaseBalance,releasePin} from './mortgage-draw-matches.js';
import {instrumentView} from './mortgage-instruments.js';

const kinds=['stopped_check','returned_check','unmatched_draw_release','unmatched_carrier_approval'];
const candidates:Record<string,string[]>={
  stopped_check:[caseTable,'case_id',"event#>>'{data,stopDate}'","action='record_check_stop'"],
  returned_check:[heldReturnTable,'check_id',"event#>>'{data,returnDate}'","event#>>'{data,returnDate}' IS NOT NULL"],
  unmatched_draw_release:['roof_ops.claim_held_check_event','check_id',"event#>>'{release,releaseDate}'",'revision>1'],
  unmatched_carrier_approval:[depreciationTable,'file_id',"event#>>'{data,decisionDate}'","action='record_carrier_decision'"]
};
const tuple=(r:V):string[]=>[r.sourceDate,r.kind,r.jobId,r.recordId,r.actionId];

async function* sourceRows(c:PoolClient,branchId:string,selected:string[],after:string[]|null){
  const sources=selected.map(kind=>{
    const [table,record,day,where]=candidates[kind]!;
    return "SELECT '"+kind+"'::text AS kind, job_id,claim_id,"+record+' AS record_id,id AS action_id,revision,event_sha256,'+day+' AS source_date FROM '+table+
      ' WHERE branch_id=$1 AND '+where;
  });
  // Stale or fully matched candidates are skipped after replay. A page can cross any number of such rows.
  const sql='SELECT * FROM ('+sources.join(' UNION ALL ')+') r WHERE $2::text IS NULL OR source_date<$2 OR (source_date=$2 AND '+
    '(kind COLLATE "C",job_id,record_id,action_id)>($3::text COLLATE "C",$4::uuid,$5::uuid,$6::uuid)) '+
    'ORDER BY source_date DESC,kind COLLATE "C",job_id,record_id,action_id LIMIT 64';
  let position=after;
  for(;;){
    const page:QueryResult=await c.query(sql,[branchId,...(position??[null,null,null,null,null])]);
    for(const row of page.rows)yield row;
    if(page.rows.length<64)return;
    const last=page.rows.at(-1)!;position=[last.source_date,last.kind,last.job_id,last.record_id,last.action_id];
  }
}
function sourceEntry(r:V,job:V,pin:V,day:string,title:string,reference:string,amount:string,apiPath:string):V{
  if(r.job_id!==job.id||pin.id!==r.action_id||pin.sha256!==r.event_sha256||pin.revision!==r.revision||r.source_date!==day||BigInt(amount)<=0n)return fileCorrupt();
  return {kind:r.kind,jobId:job.id,jobName:job.name,jobNumber:job.number,claimId:r.claim_id,recordId:r.record_id,actionId:pin.id,source:journalPin(pin),
    sourceDate:day,title,sourceReference:reference,amountCents:amount,apiPath};
}
export function registerControllerExceptions(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/collections/controller-exceptions',{preHandler:guard},async(request,reply)=>{
    const q=request.query as V;exact(q,['branchId','kind','limit','after'],['branchId']);
    const branchId=id(q.branchId),kind=q.kind??'all',limit=pageLimit(q.limit),ctx=context(request);
    if(kind!=='all'&&!kinds.includes(kind))return bad('Choose a supported controller exception.');
    const result=await withScope(pool,ctx,async c=>{
      const now=await collectionBranchAccess(c,ctx,branchId);requireGrant(now,'claims:read',branchId);
      const availableKinds=kinds.filter(k=>k!=='unmatched_carrier_approval'||now.grants.includes('cash:read')&&now.grants.includes('billing:read'));
      const selected=kind==='all'?availableKinds:availableKinds.filter(k=>k===kind);
      if(!selected.length)throw new ApiError('FORBIDDEN',403,'Permission to read the underlying accounting source is required.');
      const filters={branchId,kind,availableKinds},scope=proposalHash(filters),after=collectionCursor(q.after,scope,availableKinds);
      const jobs=new Map<string,V>(),mortgages=new Map<string,V|null>(),files=new Map<string,V>(),items:V[]=[];
      for await(const r of sourceRows(c,branchId,selected,after)){
        let job=jobs.get(r.claim_id);if(!job){job=(await collectionCaseAccess(c,now,r.claim_id)).job;jobs.set(r.claim_id,job);}
        if(job.id!==r.job_id||job.branchId!==branchId)return fileCorrupt();
        const base='/v1/claims/'+r.claim_id,checkPath=base+'/held-checks/'+r.record_id,casePath=checkPath+'/mortgage-case';
        if(r.kind==='returned_check'){
          const {active}=await heldReturnHistory(c,r.claim_id,r.record_id);
          if(active&&active.event.id===r.action_id)items.push(sourceEntry(r,job,active.event,active.returnDate,active.check.checkReference,active.sourceReference,active.check.faceCents,checkPath));
        }else if(r.kind==='unmatched_carrier_approval'){
          let file=files.get(r.record_id);if(!file){file=(await depreciationHistory(c,r.claim_id)).file??fileCorrupt();files.set(r.record_id,file);}
          const decision=(file.carrierDecisions?.items as V[]|undefined)?.find(d=>d.decisionId===r.action_id&&d.status==='recorded');
          const balance=receiptMatchView(file).byDecision.find(d=>d.decisionId===r.action_id);
          if(decision&&balance&&balance.remainingCents!=='0')items.push(sourceEntry(r,job,decision.event,decision.decisionDate,decision.carrierReference,decision.carrierReference,balance.remainingCents,base+'/depreciation-file'));
        }else{
          if(!mortgages.has(r.record_id))mortgages.set(r.record_id,(await mortgageHistory(c,r.claim_id,r.record_id)).record);
          const record=mortgages.get(r.record_id)??null;
          if(r.kind==='stopped_check'){
            const check=await heldCheckAt(c,r.claim_id,r.record_id),s=instrumentView(record,check);
            if(s.stop&&s.stop.event.id===r.action_id&&s.disputedCents!=='0')items.push(sourceEntry(r,job,s.stop.event,s.stop.stopDate,check.checkReference,s.stop.evidence.reference??s.stop.instrument.sourceReference,s.disputedCents,casePath));
          }else{
            const release=releasePin(await heldCheckAt(c,r.claim_id,r.record_id,r.revision)),balance=releaseBalance(record?.drawMatches?.items??[],release);
            if(balance.remainingCents!=='0')items.push(sourceEntry(r,job,release,release.releaseDate,release.releaseReference,release.sourceReference,balance.remainingCents,casePath));
          }
        }
        if(items.length>limit)break;
      }
      const page=items.slice(0,limit);return {...filters,items:page,nextCursor:items.length>limit?encodeCollectionCursor(scope,tuple(page.at(-1)!)):null,financialEffect:'none'};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
}
