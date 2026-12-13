import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {packageEditionAt} from '../supplements/package-editions.js';
import {bad,baseAt,baseHistory,baseManifest,conflict,corrupt,id,nativeConversionContext,positive,recordBase,sha,wording,type V} from './amendment-base.js';
import {acceptedTerms,priceCandidates,priceInput,priced,type Allocation,type Reservation} from './amendment-pricing.js';
import {decisionAt} from './amendment-decisions.js';
import {instrumentState} from './amendment-instruments.js';
import {customerEditionAt} from './amendment-editions.js';
import {presentationAt} from './amendment-presentations.js';
import {reviewedAmendment,reviewInput} from './amendment-review.js';
import {claimId} from './carrier-estimate.js';
import {claimMember,claimRetained,scopedClaim} from './service.js';

export const amendmentTable='roof_ops.customer_amendment_event';
const notFound=():never=>{throw new ApiError('NOT_FOUND',404,'The selected customer amendment or source was not found.');};
const editionPin=(e:V)=>({id:e.id,revision:e.revision,sha256:e.sha256,sourceSha256:e.sourceSha256,supplementId:e.supplementId,
  title:e.report.supplement.title,requestedCents:e.report.supplement.requestedCents});
function draftInput(p:V){
  exact(p,['baseRevision','baseSha256','supplementId','editionRevision','editionSha256','title','description']);
  if(![p.baseRevision,p.editionRevision].every(positive)||!sha(p.baseSha256)||!sha(p.editionSha256))return bad('Choose the verified signed base and the saved supplement edition.');
  return {baseRevision:p.baseRevision,baseSha256:p.baseSha256,supplementId:id(p.supplementId),editionRevision:p.editionRevision,editionSha256:p.editionSha256,
    title:wording(p.title,200,'the amendment title'),description:wording(p.description,1000,'the amendment description')};
}
export async function checkedAmendment(c:PoolClient,row:V):Promise<V>{
  const e=row.event;
  if(!e||e.id!==row.id||e.amendmentId!==row.amendment_id||proposalHash(e)!==row.event_sha256||e.revision!==row.revision||
    e.previousSha256!==row.previous_sha256||e.actor!==row.actor||e.claimId!==row.claim_id||e.jobId!==row.job_id||
    e.branchId!==row.branch_id||e.financialEffect!=='none')return corrupt();
  const b=await baseAt(c,e.jobId,row.base_revision),edition=await packageEditionAt(c,row.supplement_id,row.edition_revision);
  if(!b||!edition||b.status!=='verified'||b.sha256!==row.base_sha256||b.branchId!==e.branchId||edition.sha256!==row.edition_sha256||
    edition.claimId!==e.claimId||edition.jobId!==e.jobId||edition.branchId!==e.branchId||
    proposalHash(e.base)!==proposalHash(b)||proposalHash(e.supplementEdition)!==proposalHash(editionPin(edition)))return corrupt();
  try{
    if(e.revision===1){
      const cmd=draftInput({baseRevision:b.revision,baseSha256:b.sha256,supplementId:edition.supplementId,editionRevision:edition.revision,
        editionSha256:edition.sha256,title:e.title,description:e.description});
      if(e.status!=='draft'||e.review!==undefined||e.pricing!==undefined||e.action!==undefined||cmd.title!==e.title||cmd.description!==e.description||
        proposalHash({claimId:e.claimId,...cmd})!==row.request_sha256)return corrupt();
    }else{
      const prev=(await c.query('SELECT event,event_sha256 FROM '+amendmentTable+' WHERE amendment_id=$1 AND revision=$2',[e.amendmentId,e.revision-1])).rows[0];
      if(!prev||prev.event_sha256!==e.previousSha256||proposalHash(prev.event)!==e.previousSha256||!['base','supplementEdition','title','description','claimId','jobId','branchId'].every(k=>proposalHash(prev.event[k])===proposalHash(e[k])))return corrupt();
      const pins={expectedRevision:e.revision-1,expectedSha256:e.previousSha256};
      if(e.action==='price'){
        const offer=e.acceptedCounter,cmd=priceInput({...pins,items:e.pricing.items,note:e.pricing.note,
          ...(offer?{acceptedCounter:{decisionRevision:offer.decisionRevision,decisionSha256:offer.decisionSha256}}:{})});
        if(offer){
          const decision=await decisionAt(c,e.claimId,e.amendmentId,offer.decisionRevision),actual=acceptedTerms(decision);
          if(!actual||proposalHash(actual)!==proposalHash(offer)||actual.proposedNetCents!==null&&e.pricing.totals.netChangeCents!==actual.proposedNetCents)return corrupt();
        }
        if(e.status!=='draft'||e.review!==undefined||e.preparedBy!==e.actor||proposalHash(priced(edition,cmd,[]))!==proposalHash(e.pricing)||
          proposalHash({claimId:e.claimId,amendmentId:e.amendmentId,action:'price',...cmd})!==row.request_sha256)return corrupt();
      }else if(e.action==='review'){
        const cmd=reviewInput({...pins,action:e.review.decision,note:e.review.note});
        const result=reviewedAmendment({...prev.event,sha256:prev.event_sha256},cmd,e.actor,e.createdAt);
        if(result.status!==e.status||e.preparedBy!==prev.event.preparedBy||proposalHash(e.pricing)!==proposalHash(prev.event.pricing)||
          proposalHash(e.acceptedCounter??null)!==proposalHash(prev.event.acceptedCounter??null)||
          proposalHash(e.review)!==proposalHash(result.review)||proposalHash({claimId:e.claimId,amendmentId:e.amendmentId,...cmd})!==row.request_sha256)return corrupt();
      }else return corrupt();
    }
  }catch{return corrupt();}
  return {...e,sha256:row.event_sha256};
}
export async function amendmentPreservation(c:PoolClient,claims:V[]){
  const bases=await baseManifest(c,[...new Set(claims.map(claim=>claim.jobId))]);
  const rows=(await c.query('SELECT * FROM '+amendmentTable+' WHERE claim_id=ANY($1::uuid[]) ORDER BY amendment_id,revision',[claims.map(claim=>claim.id)])).rows;
  const amendments=[];for(const row of rows)amendments.push({event:await checkedAmendment(c,row),requestKey:row.request_key,requestSha256:row.request_sha256});
  return {...(bases.length?{amendmentBases:bases}:{}),...(amendments.length?{customerAmendments:amendments}:{})};
}
export async function amendmentAccess(c:PoolClient,ctx:RequestContext,claim:string,write:boolean){
  const grant=write?'claims:write':'claims:read',now=await claimMember(c,ctx,grant,write);
  requireGrant(now,'contracts:read');requireGrant(now,'supplements:read');
  if(write)await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',now.tenantId,now.entityId])]);
  const {r,job}=await scopedClaim(c,now,claim,grant,write);await claimRetained(c,r);
  requireGrant(now,'contracts:read',job.branchId);requireGrant(now,'supplements:read',job.branchId);
  const customer=(await c.query('SELECT display_name FROM roof_ops.customer WHERE id=$1',[job.customerId])).rows[0];
  if(!customer)return corrupt();
  return {now,r,job,customerName:customer.display_name as string};
}
export const requestKey=(r:FastifyRequest)=>{const key=r.headers['idempotency-key'];if(typeof key!=='string'||!/^[\x21-\x7e]{1,180}$/.test(key))return bad('A valid Idempotency-Key is required.');return key;};
function cursor(q:V){
  exact(q,['beforeRevision'],[]);
  if(q.beforeRevision===undefined)return undefined;
  if(typeof q.beforeRevision!=='string'||!/^[1-9]\d{0,9}$/.test(q.beforeRevision)||!positive(Number(q.beforeRevision)))return bad('Use a valid revision cursor.');
  return Number(q.beforeRevision);
}
export async function amendmentAt(c:PoolClient,claim:string,amendmentId:string,revision?:number){
  const row=(await c.query('SELECT * FROM '+amendmentTable+' WHERE claim_id=$1 AND amendment_id=$2 AND ($3::int IS NULL OR revision=$3) ORDER BY revision DESC LIMIT 1',
    [claim,amendmentId,revision??null])).rows[0];
  return row?checkedAmendment(c,row):null;
}
export async function commitments(c:PoolClient,claim:string,otherThan:string){
  const heads=(await c.query('SELECT DISTINCT ON (amendment_id) * FROM '+amendmentTable+' WHERE claim_id=$1 AND amendment_id<>$2 ORDER BY amendment_id,revision DESC',[claim,otherThan])).rows;
  const others:Reservation[]=[],allocations=(e:V):Allocation[]=>(e.pricing?.items??[]).flatMap((item:V)=>item.sourceAllocation?[item.sourceAllocation]:[]);
  for(const row of heads){
    const e=await checkedAmendment(c,row),receipt=await presentationAt(c,claim,e.amendmentId);
    if(!receipt){others.push(...allocations(e));continue;}
    const decision=await decisionAt(c,claim,e.amendmentId),signed=decision?.decisionStatus==='signed';
    if(decision?.decisionStatus==='declined')continue;
    if(signed){const state=await instrumentState(c,e);others.push({scenarios:state.scenarios});continue;}
    const edition=await customerEditionAt(c,claim,e.amendmentId,receipt.editionRevision);
    if(!edition)return corrupt();
    const original=await amendmentAt(c,claim,e.amendmentId,edition.pricedRevision);
    if(!original||original.sha256!==edition.pricedSha256)return corrupt();
    others.push({scenarios:[allocations(original),allocations(e)]});
  }
  return others;
}
export async function appendAmendment(c:PoolClient,now:RequestContext,prior:V,details:V,digest:string,key:string,createdAt=new Date().toISOString()){
  const {sha256:previousSha256,...snapshot}=prior;
  if(details.action==='price'){delete snapshot.review;delete snapshot.acceptedCounter;}
  const e:V={...snapshot,...details,id:randomUUID(),revision:prior.revision+1,previousSha256,actor:now.subject,createdAt};
  const hash=proposalHash(e);
  await c.query(`INSERT INTO ${amendmentTable}(tenant_id,entity_id,job_id,branch_id,claim_id,amendment_id,id,revision,previous_revision,previous_sha256,actor,base_revision,base_sha256,
    supplement_id,edition_revision,edition_sha256,event,event_sha256,request_key,request_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,
    [now.tenantId,now.entityId,e.jobId,e.branchId,e.claimId,e.amendmentId,e.id,e.revision,prior.revision,previousSha256,now.subject,e.base.revision,e.base.sha256,
      e.supplementEdition.supplementId,e.supplementEdition.revision,e.supplementEdition.sha256,e,hash,key,digest]);
  return {event:{...e,sha256:hash},replayed:false};
}
export function registerCustomerAmendments(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const path='/v1/claims/:id/customer-amendments',opts={preHandler:guard};
  app.post(path+'/:amendmentId/review',opts,async(request,reply)=>{
    exact(request.query as V,[]);const claim=claimId(request),amendmentId=id((request.params as V).amendmentId),ctx=context(request);
    const key=requestKey(request),cmd=reviewInput(request.body as V),digest=proposalHash({claimId:claim,amendmentId,...cmd});
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await amendmentAccess(c,ctx,claim,true);requireGrant(now,'contracts:accept',job.branchId);
      const row=(await c.query('SELECT * FROM '+amendmentTable+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
      if(row){
        if(row.claim_id!==claim||row.amendment_id!==amendmentId||row.request_sha256!==digest)return conflict('This key belongs to another amendment action.');
        return {event:await checkedAmendment(c,row),replayed:true};
      }
      if(job.state==='archived')return conflict('Archived jobs cannot accept presentation review.');
      const latest=await amendmentAt(c,claim,amendmentId);if(!latest)return notFound();
      const createdAt=new Date().toISOString(),details=reviewedAmendment(latest,cmd,now.subject,createdAt);
      return appendAmendment(c,now,latest,details,digest,key,createdAt);
    });
    return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
  for(const write of [false,true])app.route({method:write?'POST':'GET',url:path+'/:amendmentId/pricing',...opts,handler:async(request,reply)=>{
    exact(request.query as V,[]);const claim=claimId(request),amendmentId=id((request.params as V).amendmentId),ctx=context(request);
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await amendmentAccess(c,ctx,claim,write);
      const latest=await amendmentAt(c,claim,amendmentId);if(!latest)return notFound();
      const edition=await packageEditionAt(c,latest.supplementEdition.supplementId,latest.supplementEdition.revision);if(!edition)return corrupt();
      const decision=await decisionAt(c,claim,amendmentId),decisionStatus=decision?.decisionStatus??'pending',editable=!['signed','awaiting_verification','declined'].includes(decisionStatus);
      if(!write)return {revision:latest.revision,sha256:latest.sha256,decisionStatus,editable,acceptedCounter:acceptedTerms(decision),candidates:priceCandidates(edition,await commitments(c,claim,amendmentId)),pricing:latest.pricing??null};
      requireGrant(now,'contracts:create',job.branchId);
      const key=requestKey(request),cmd=priceInput(request.body as V),digest=proposalHash({claimId:claim,amendmentId,action:'price',...cmd});
      const duplicate=(await c.query('SELECT * FROM '+amendmentTable+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
      if(duplicate){
        if(duplicate.claim_id!==claim||duplicate.amendment_id!==amendmentId||duplicate.request_sha256!==digest)return conflict('This key belongs to another amendment action.');
        return {event:await checkedAmendment(c,duplicate),replayed:true};
      }
      if(job.state==='archived')return conflict('Archived jobs cannot accept amendment pricing.');
      if(!editable)return conflict('The customer decision protects this price revision. Review the recorded decision.');
      if(latest.revision!==cmd.expectedRevision||latest.sha256!==cmd.expectedSha256)return conflict('The amendment changed. Review its current version.');
      const pricing=priced(edition,cmd,await commitments(c,claim,amendmentId));
      const accepted=cmd.acceptedCounter?acceptedTerms(decision):null;
      if(cmd.acceptedCounter&&(!accepted||accepted.decisionRevision!==cmd.acceptedCounter.decisionRevision||accepted.decisionSha256!==cmd.acceptedCounter.decisionSha256||
        accepted.proposedNetCents!==null&&accepted.proposedNetCents!==pricing.totals.netChangeCents))return conflict('The revised price must match the selected accepted counteroffer and its stated net amount.');
      return appendAmendment(c,now,latest,{action:'price',status:'draft',preparedBy:now.subject,pricing,...(accepted?{acceptedCounter:accepted}:{})},digest,key);
    },!write);
    return reply.code(!write||'replayed' in result&&result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  }});
  for(const mode of ['list','editions','baseHistory','get','history'] as const){
    const suffix={list:'',editions:'/editions',baseHistory:'/base/history',get:'/:amendmentId',history:'/:amendmentId/history'}[mode];
    app.get(path+suffix,opts,async(request,reply)=>{
      const claim=claimId(request),ctx=context(request),q=request.query as V;
      const result=await withScope(pool,ctx,async c=>{
        const {job,customerName}=await amendmentAccess(c,ctx,claim,false);
        if(mode==='baseHistory')return baseHistory(c,job.id,cursor(q));
        if(mode==='history'||mode==='get'){
          const amendmentId=id((request.params as V).amendmentId),latest=await amendmentAt(c,claim,amendmentId);if(!latest)return notFound();
          if(mode==='get'){exact(q,[]);return {latest};}
          const rows=(await c.query('SELECT * FROM '+amendmentTable+' WHERE claim_id=$1 AND amendment_id=$2 AND ($3::int IS NULL OR revision<$3) ORDER BY revision DESC LIMIT 26',
            [claim,amendmentId,cursor(q)??null])).rows;
          const items=[];for(const row of rows.slice(0,25))items.push(await checkedAmendment(c,row));
          return {items,nextBeforeRevision:rows.length>25?items.at(-1)!.revision:null};
        }
        exact(q,['afterId'],[]);const after=q.afterId===undefined?null:id(q.afterId);
        if(mode==='editions'){
          const rows=(await c.query('SELECT supplement_id,revision FROM roof_ops.supplement_package_edition WHERE claim_id=$1 AND job_id=$2 AND branch_id=$3 AND ($4::uuid IS NULL OR id>$4) ORDER BY id LIMIT 26',
            [claim,job.id,job.branchId,after])).rows;
          const items=[];for(const row of rows.slice(0,25)){const e=await packageEditionAt(c,row.supplement_id,row.revision);if(!e)return corrupt();items.push(editionPin(e));}
          return {items,nextAfterId:rows.length>25?items.at(-1)!.id:null};
        }
        const rows=(await c.query('SELECT DISTINCT ON (amendment_id) * FROM '+amendmentTable+' WHERE claim_id=$1 AND ($2::uuid IS NULL OR amendment_id>$2) ORDER BY amendment_id,revision DESC LIMIT 26',[claim,after])).rows;
        const items=[];for(const row of rows.slice(0,25))items.push(await checkedAmendment(c,row));
        return {job:{id:job.id,number:job.number,name:job.name,customerId:job.customerId,customerName},base:await baseAt(c,job.id),
          nativeConversion:await nativeConversionContext(c,job),
          items,nextAfterId:rows.length>25?items.at(-1)!.amendmentId:null};
      },true);
      return reply.header('Cache-Control','private, no-store').send(result);
    });
  }
  for(const base of [true,false])app.post(path+(base?'/base':''),opts,async(request,reply)=>{
    const claim=claimId(request),ctx=context(request),key=requestKey(request);exact(request.query as V,[]);
    const result=await withScope(pool,ctx,async c=>{
      const {now,job,customerName}=await amendmentAccess(c,ctx,claim,true);
      if(base)return recordBase(c,now,job,customerName,request.body as V,key);
      requireGrant(now,'contracts:create',job.branchId);
      const cmd=draftInput(request.body as V),digest=proposalHash({claimId:claim,...cmd});
      const duplicate=(await c.query('SELECT * FROM '+amendmentTable+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
      if(duplicate){
        if(duplicate.claim_id!==claim||duplicate.request_sha256!==digest)return conflict('This key belongs to another amendment request.');
        return {event:await checkedAmendment(c,duplicate),replayed:true};
      }
      if(job.state==='archived')return conflict('Archived jobs cannot accept amendments.');
      const b=await baseAt(c,job.id);if(!b||b.status!=='verified'||b.revision!==cmd.baseRevision||b.sha256!==cmd.baseSha256)return conflict('Select the current independently verified signed base.');
      const edition=await packageEditionAt(c,cmd.supplementId,cmd.editionRevision);
      if(!edition||edition.claimId!==claim||edition.jobId!==job.id||edition.branchId!==job.branchId)return notFound();
      if(edition.sha256!==cmd.editionSha256)return conflict('The selected package edition does not match its checksum.');
      const e={id:randomUUID(),amendmentId:randomUUID(),revision:1,previousSha256:null,status:'draft',claimId:claim,jobId:job.id,branchId:job.branchId,
        base:b,supplementEdition:editionPin(edition),title:cmd.title,description:cmd.description,actor:now.subject,createdAt:new Date().toISOString(),financialEffect:'none'};
      const hash=proposalHash(e);
      await c.query(`INSERT INTO ${amendmentTable}(tenant_id,entity_id,job_id,branch_id,claim_id,amendment_id,id,revision,actor,base_revision,base_sha256,
        supplement_id,edition_revision,edition_sha256,event,event_sha256,request_key,request_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,1,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
        [now.tenantId,now.entityId,job.id,job.branchId,claim,e.amendmentId,e.id,now.subject,b.revision,b.sha256,edition.supplementId,edition.revision,edition.sha256,e,hash,key,digest]);
      return {event:{...e,sha256:hash},replayed:false};
    });
    return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
