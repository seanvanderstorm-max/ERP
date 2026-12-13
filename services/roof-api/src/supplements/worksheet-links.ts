import {randomUUID} from 'node:crypto';
import {validWorksheetKey} from '../claims/scope-location.js';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {uuidPattern,type RequestContext} from '../auth/context.js';
import {worksheetEvent,worksheetSuperseded} from '../claims/variance-worksheet.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {supplementMember,supplementRow,supplementRetained,supplementVersion} from './service.js';

type V=Record<string,any>;
const table='roof_ops.supplement_worksheet_link',allocations='roof_ops.supplement_worksheet_line',reversals='roof_ops.supplement_worksheet_reversal';
const invalid=(message:string):never=>{throw new ApiError('INVALID_REQUEST',400,message);};
const conflict=(message:string):never=>{throw new ApiError('REVISION_CONFLICT',409,message);};
const corrupt=():never=>{throw new ApiError('WORKSHEET_LINK_INTEGRITY',503,'The worksheet link evidence could not be verified.');};
const same=(a:unknown,b:unknown)=>proposalHash(a)===proposalHash(b);
const sha=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const total=(lines:V[])=>String(lines.reduce((a,line)=>a+BigInt(line.differenceCents),0n));
const positiveLines=(sheet:V):V[]=>sheet.lines.filter((line:V)=>line.disposition==='pursue_supplement'&&BigInt(line.differenceCents)>0n);
function supplementRef(version:V){
  const s=version.snapshot;
  return {id:version.record_id,versionId:version.id,revision:version.number,sha256:version.snapshot_sha256,title:s.data.title,status:s.data.status,requestedCents:s.data.requestedCents};
}
function worksheetRef(sheet:V){return {id:sheet.id,revision:sheet.revision,sha256:sheet.sha256};}
function parse(p:V){
  exact(p,['expectedRevision','supplementRevision','supplementSha256','worksheetRevision','worksheetSha256','codes']);
  if(![p.expectedRevision,p.supplementRevision,p.worksheetRevision].every(n=>Number.isSafeInteger(n)&&n>=0&&n<2147483647)||
    !p.supplementRevision||!p.worksheetRevision||!sha(p.supplementSha256)||!sha(p.worksheetSha256)||
    !Array.isArray(p.codes)||!p.codes.length||p.codes.length>400||
    p.codes.some((s:unknown)=>!validWorksheetKey(s))||new Set(p.codes).size!==p.codes.length)
    return invalid('Select distinct line codes and the current supplement and worksheet revisions.');
  return {expectedRevision:p.expectedRevision,supplementRevision:p.supplementRevision,supplementSha256:p.supplementSha256,
    worksheetRevision:p.worksheetRevision,worksheetSha256:p.worksheetSha256,codes:[...p.codes].sort() as string[]};
}
async function totals(c:PoolClient,id:string,before:number|null=null){
  const {rows}=await c.query(`SELECT coalesce(max(l.revision),0) AS revision,count(l.id)::int AS count,
    coalesce(sum((l.event->>'coveredCents')::numeric),0)::text AS cents FROM ${table} l
    WHERE l.supplement_id=$1 AND ($2::int IS NULL OR l.revision<$2)`,[id,before]);
  const r=rows[0];if(r.count!==r.revision)return corrupt();
  const reversed=(await c.query(`SELECT coalesce(max(correction_revision),0) AS revision,count(*)::int AS count,
    coalesce(sum((event->>'coveredCents')::numeric),0)::text AS cents FROM ${reversals}
    WHERE supplement_id=$1 AND ($2::int IS NULL OR after_link_revision<$2)`,[id,before])).rows[0];
  if(reversed.count!==reversed.revision||BigInt(reversed.cents)>BigInt(r.cents))return corrupt();
  return {revision:Number(r.revision),correctionRevision:Number(reversed.revision),cents:String(BigInt(r.cents)-BigInt(reversed.cents))};
}
async function verified(c:PoolClient,row:V,supplement:V,priorCents?:string){
  const e=row.event;
  if(proposalHash(e)!==row.event_sha256||e.id!==row.id||e.claimId!==row.claim_id||e.jobId!==row.job_id||e.branchId!==row.branch_id||
    e.actor!==row.actor||e.revision!==row.revision||supplement.id!==row.supplement_id||supplement.jobId!==e.jobId||
    supplement.branchId!==e.branchId||supplement.claimId!==e.claimId)return corrupt();
  const version=(await c.query('SELECT * FROM roof_ops.insurance_supplement_version WHERE id=$1 AND record_id=$2',[row.supplement_version_id,supplement.id])).rows[0];
  if(!version)return corrupt();
  await supplementVersion(c,supplement,version);
  if(version.snapshot.data.status!=='draft'||!same(supplementRef(version),e.supplement))return corrupt();
  const sheet=await worksheetEvent(c,e.claimId,row.worksheet_revision);
  if(!sheet||sheet.sha256!==row.worksheet_sha256||sheet.status!=='approved'||sheet.branchId!==e.branchId||sheet.jobId!==e.jobId||
    !same(worksheetRef(sheet),e.worksheet))return corrupt();
  const entries=(await c.query(`SELECT code,amount_cents::text AS amount,previous_link_id,previous_reversal_id FROM ${allocations} WHERE link_id=$1 ORDER BY code COLLATE "C"`,[e.id])).rows;
  const predecessors=entries.filter(x=>x.previous_link_id!==null).map(x=>({code:x.code,linkId:x.previous_link_id,reversalId:x.previous_reversal_id}));
  if(!same(predecessors,e.allocationPredecessors??[]))return corrupt();
  const codes=entries.map(x=>x.code),byCode=new Map(positiveLines(sheet).map(l=>[l.code,l]));
  const lines=entries.map(x=>{const line=byCode.get(x.code);if(!line||line.differenceCents!==x.amount)return corrupt();return line;});
  if(!lines.length||!same(lines,e.lines)||total(lines)!==e.coveredCents||
    (priorCents??(await totals(c,supplement.id,e.revision)).cents)!==e.previouslyLinkedCents||
    BigInt(e.previouslyLinkedCents)+BigInt(e.coveredCents)>BigInt(e.supplement.requestedCents))return corrupt();
  const command={expectedRevision:e.revision-1,supplementRevision:e.supplement.revision,supplementSha256:e.supplement.sha256,
    worksheetRevision:e.worksheet.revision,worksheetSha256:e.worksheet.sha256,codes};
  if(proposalHash({supplementId:supplement.id,...command})!==row.request_sha256)return corrupt();
  return {...e,sha256:row.event_sha256} as V;
}
function reversalCommand(p:V){
  exact(p,['expectedRevision','expectedCorrectionRevision','supplementRevision','supplementSha256','linkId','linkSha256','reason']);
  if(![p.expectedRevision,p.expectedCorrectionRevision,p.supplementRevision].every(n=>Number.isSafeInteger(n)&&n>=0&&n<2147483647)||
    !p.supplementRevision||!sha(p.supplementSha256)||!sha(p.linkSha256)||typeof p.linkId!=='string'||!uuidPattern.test(p.linkId)||
    typeof p.reason!=='string'||!p.reason.trim()||p.reason.length>500||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(p.reason))
    return invalid('Provide the exact link, current draft revision and a reason of up to 500 characters.');
  return {expectedRevision:p.expectedRevision,expectedCorrectionRevision:p.expectedCorrectionRevision,supplementRevision:p.supplementRevision,
    supplementSha256:p.supplementSha256,linkId:p.linkId.toLowerCase(),linkSha256:p.linkSha256,reason:p.reason.trim()};
}
async function verifiedReversal(c:PoolClient,row:V,s:V,original?:V){
  const e=row.event;
  if(proposalHash(e)!==row.event_sha256||e.id!==row.id||e.actor!==row.actor||e.claimId!==row.claim_id||e.branchId!==row.branch_id||
    e.linkId!==row.link_id||e.afterLinkRevision!==row.after_link_revision||e.correctionRevision!==row.correction_revision||
    row.supplement_id!==s.id||e.claimId!==s.claimId||e.branchId!==s.branchId||e.jobId!==s.jobId)return corrupt();
  if(!original){
    const link=(await c.query(`SELECT * FROM ${table} WHERE id=$1 AND supplement_id=$2`,[row.link_id,s.id])).rows[0];
    if(!link)return corrupt();original=await verified(c,link,s);
  }
  if(original.id!==e.linkId||original.supplement.id!==s.id||original.sha256!==e.linkSha256||original.revision!==e.linkRevision||
    e.afterLinkRevision<e.linkRevision||!same(original.lines,e.lines)||original.coveredCents!==e.coveredCents)return corrupt();
  const v=(await c.query('SELECT * FROM roof_ops.insurance_supplement_version WHERE id=$1 AND record_id=$2',[row.supplement_version_id,s.id])).rows[0];
  if(!v)return corrupt();await supplementVersion(c,s,v);
  if(v.snapshot.data.status!=='draft'||!same(supplementRef(v),e.supplement))return corrupt();
  try{
    const cmd=reversalCommand({expectedRevision:e.afterLinkRevision,expectedCorrectionRevision:e.correctionRevision-1,
      supplementRevision:e.supplement.revision,supplementSha256:e.supplement.sha256,linkId:e.linkId,linkSha256:e.linkSha256,reason:e.reason});
    if(cmd.reason!==e.reason||proposalHash({supplementId:s.id,...cmd})!==row.request_sha256)return corrupt();
  }catch{return corrupt();}
  return {...e,sha256:row.event_sha256} as V;
}
export async function worksheetLinksManifest(c:PoolClient,branches:readonly string[],supplements:Map<string,V>,claimId?:string,supplementId?:string){
  const args:unknown[]=[branches];
  let scope=' WHERE branch_id=ANY($1::uuid[])';
  if(claimId)scope+=' AND claim_id=$'+args.push(claimId);
  if(supplementId)scope+=' AND supplement_id=$'+args.push(supplementId);
  const {rows}=await c.query(`SELECT * FROM ${table}`+scope+' ORDER BY supplement_id,revision',args);
  const corrections=(await c.query(`SELECT * FROM ${reversals}`+scope+' ORDER BY supplement_id,correction_revision',args)).rows;
  const correctionsAfter=new Map<string,V[]>(),worksheetLinks=[],worksheetReversals=[];
  const lastCorrection=new Map<string,V>();
  for(const correction of corrections){
    const prev=lastCorrection.get(correction.supplement_id);
    if(correction.correction_revision!==(prev?.correction_revision??0)+1||correction.after_link_revision<(prev?.after_link_revision??0))return corrupt();
    lastCorrection.set(correction.supplement_id,correction);
    const marker=correction.supplement_id+'/'+correction.after_link_revision;
    const group=correctionsAfter.get(marker)??[];group.push(correction);correctionsAfter.set(marker,group);
  }
  const totalsById=new Map<string,{revision:number;cents:bigint}>(),evidence=new Map<string,V>();
  for(const r of rows){
    const s=supplements.get(r.supplement_id),prior=totalsById.get(r.supplement_id)??{revision:0,cents:0n};
    if(!s||r.revision!==prior.revision+1)return corrupt();
    const event=await verified(c,r,s,String(prior.cents));
    evidence.set(event.id,event);
    worksheetLinks.push({event,requestKey:r.request_key,requestSha256:r.request_sha256});
    let cents=prior.cents+BigInt(event.coveredCents);
    for(const correction of correctionsAfter.get(s.id+'/'+r.revision)??[]){
      const original=evidence.get(correction.link_id);
      if(!original||original.supplement.id!==s.id)return corrupt();
      const reversal=await verifiedReversal(c,correction,s,original);
      cents-=BigInt(reversal.coveredCents);
      worksheetReversals.push({event:reversal,requestKey:correction.request_key,requestSha256:correction.request_sha256});
    }
    if(cents<0n)return corrupt();
    totalsById.set(s.id,{revision:event.revision,cents});
  }
  if(worksheetReversals.length!==corrections.length)return corrupt();
  return {worksheetLinks,worksheetReversals};
}
async function basis(c:PoolClient,s:V){
  const v=(await c.query('SELECT * FROM roof_ops.insurance_supplement_version WHERE record_id=$1 AND number=$2',[s.id,s.revision])).rows[0];
  if(!v)return corrupt();
  const sheet=await worksheetEvent(c,s.claimId);
  const superseded=await worksheetSuperseded(c,sheet),sum=await totals(c,s.id);
  let eligibleLines:V[]=[];
  if(s.data.status==='draft'&&sheet?.status==='approved'&&!superseded){
    const candidates=positiveLines(sheet);
    const baseCodes=[...new Set(candidates.map(line=>line.sourceCode??line.code))];
    const used=await c.query(`SELECT a.code, split_part(a.code,'@',1) AS source_code FROM ${allocations} a
      WHERE a.claim_id=$1 AND split_part(a.code,'@',1)=ANY($2::text[]) AND NOT EXISTS (SELECT 1 FROM ${reversals} r WHERE r.link_id=a.link_id)`,
      [s.claimId,baseCodes]);
    const usedKeys=new Set(used.rows.map(r=>r.code)),usedCodes=new Set(used.rows.map(r=>r.source_code));
    // An allocation without a named roof section reserves the entire code.
    eligibleLines=candidates.filter(line=>line.sourceCode?!usedKeys.has(line.code)&&!usedKeys.has(line.sourceCode):!usedCodes.has(line.code));
  }
  return {claimId:s.claimId,supplement:supplementRef(v),worksheet:sheet?{...worksheetRef(sheet),status:sheet.status,superseded}:null,
    eligibleLines,linkedCents:sum.cents,remainingCents:String(BigInt(v.snapshot.data.requestedCents)-BigInt(sum.cents)),revision:sum.revision,correctionRevision:sum.correctionRevision};
}
export function registerWorksheetLinks(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext) {
  const path='/v1/supplements/:id/worksheet-links',options={preHandler:guard};
  function selected(request:FastifyRequest){const id=(request.params as {id:string}).id;if(!uuidPattern.test(id))return invalid('Select a valid supplement.');return id.toLowerCase();}
  for(const suffix of ['','/history','/reversals/history'])app.get(path+suffix,options,async(request,reply)=>{
    const id=selected(request),ctx=context(request),q=request.query as V;
    if(Object.keys(q).some(k=>!suffix||k!=='beforeRevision')||q.beforeRevision!==undefined&&
      (typeof q.beforeRevision!=='string'||!/^[1-9]\d{0,9}$/.test(q.beforeRevision)||Number(q.beforeRevision)>2147483647))return invalid('Invalid worksheet link query.');
    const result=await withScope(pool,ctx,async c=>{
      const now=await supplementMember(c,ctx,'supplements:read',false);
      const {r}=await supplementRow(c,now,id,'supplements:read',false);
      await supplementRetained(c,r);
      if(suffix==='/reversals/history'){
        const {rows}=await c.query(`SELECT * FROM ${reversals} WHERE supplement_id=$1 AND ($2::int IS NULL OR correction_revision<$2)
          ORDER BY correction_revision DESC LIMIT 26`,[id,q.beforeRevision??null]);
        const items=[];for(const row of rows.slice(0,25))items.push(await verifiedReversal(c,row,r));
        return {items,nextBeforeRevision:rows.length>25?items.at(-1)!.correctionRevision:null};
      }
      const state=await basis(c,r);
      if(!suffix)return state;
      const {rows}=await c.query(`SELECT * FROM ${table} WHERE supplement_id=$1 AND ($2::int IS NULL OR revision<$2) ORDER BY revision DESC LIMIT 26`,[id,q.beforeRevision??null]);
      const items=[];
      for(const row of rows.slice(0,25)){
        const event=await verified(c,row,r);
        const correction=(await c.query(`SELECT * FROM ${reversals} WHERE link_id=$1`,[event.id])).rows[0];
        items.push({event,reversal:correction?await verifiedReversal(c,correction,r,event):null,supplementSuperseded:event.supplement.sha256!==state.supplement.sha256,
          worksheetSuperseded:event.worksheet.sha256!==state.worksheet?.sha256||state.worksheet?.superseded===true});
      }
      return {items,nextBeforeRevision:rows.length>25?items.at(-1)!.event.revision:null};
    },true);
    return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.post(path,options,async(request,reply)=>{
    const id=selected(request),ctx=context(request),key=request.headers['idempotency-key'];
    if(Object.keys(request.query as V).length||typeof key!=='string'||!/^[\x21-\x7e]{1,180}$/.test(key))return invalid('A valid Idempotency-Key is required.');
    const cmd=parse(request.body as V),requestHash=proposalHash({supplementId:id,...cmd});
    const result=await withScope(pool,ctx,async c=>{
      const now=await supplementMember(c,ctx,'supplements:write');
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',now.tenantId,now.entityId])]);
      const {r,job}=await supplementRow(c,now,id,'supplements:write');await supplementRetained(c,r);
      const duplicate=(await c.query(`SELECT * FROM ${table} WHERE actor=$1 AND request_key=$2`,[now.subject,key])).rows[0];
      if(duplicate){
        if(duplicate.supplement_id!==id||duplicate.request_sha256!==requestHash)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'This key belongs to another request.');
        return {event:await verified(c,duplicate,r),replayed:true};
      }
      if(job.state==='archived')throw new ApiError('JOB_ARCHIVED',409,'Archived jobs cannot accept new worksheet links.');
      const state=await basis(c,r),w=state.worksheet;
      if(state.supplement.status!=='draft'||state.revision!==cmd.expectedRevision||state.supplement.revision!==cmd.supplementRevision||
        state.supplement.sha256!==cmd.supplementSha256||w?.status!=='approved'||w.superseded||
        w.revision!==cmd.worksheetRevision||w.sha256!==cmd.worksheetSha256)return conflict('Select a current draft supplement and approved worksheet.');
      const selectedCodes=new Set(cmd.codes),lines=state.eligibleLines.filter(line=>selectedCodes.has(line.code));
      if(lines.length!==selectedCodes.size)return conflict('One or more selected lines are unavailable.');
      const coveredCents=total(lines);
      if(BigInt(coveredCents)>BigInt(state.remainingCents))return conflict('The selected lines exceed the remaining requested amount.');
      const previous=(await c.query(`SELECT a.code,a.link_id,rev.id AS reversal_id FROM ${allocations} a
        JOIN ${reversals} rev ON rev.link_id=a.link_id WHERE a.claim_id=$1 AND a.code=ANY($2::text[])
        AND NOT EXISTS (SELECT 1 FROM ${allocations} n WHERE n.claim_id=a.claim_id AND n.code=a.code AND n.previous_link_id=a.link_id)
        ORDER BY a.code COLLATE "C"`,[r.claimId,cmd.codes])).rows;
      const allocationPredecessors=previous.map(p=>({code:p.code,linkId:p.link_id,reversalId:p.reversal_id}));
      const byCode=new Map(previous.map(p=>[p.code,p]));
      const event={id:randomUUID(),claimId:r.claimId,jobId:r.jobId,branchId:r.branchId,supplement:state.supplement,worksheet:worksheetRef(w),
        revision:state.revision+1,lines,coveredCents,previouslyLinkedCents:state.linkedCents,actor:now.subject,createdAt:new Date().toISOString(),
        ...(allocationPredecessors.length?{allocationPredecessors}:{})};
      const hash=proposalHash(event);
      await c.query(`INSERT INTO ${table}(tenant_id,entity_id,id,claim_id,job_id,branch_id,supplement_id,supplement_version_id,worksheet_revision,
        worksheet_sha256,revision,actor,event,event_sha256,request_key,request_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
        [now.tenantId,now.entityId,event.id,r.claimId,r.jobId,r.branchId,id,state.supplement.versionId,w.revision,w.sha256,event.revision,now.subject,event,hash,key,requestHash]);
      await c.query(`INSERT INTO ${allocations}(tenant_id,entity_id,claim_id,link_id,code,amount_cents,previous_link_id,previous_reversal_id)
        SELECT $1,$2,$3,$4,l.* FROM unnest($5::text[],$6::numeric[],$7::uuid[],$8::uuid[]) AS l(code,amount,prior,correction)`,
        [now.tenantId,now.entityId,r.claimId,event.id,lines.map(l=>l.code),lines.map(l=>l.differenceCents),
          lines.map(l=>byCode.get(l.code)?.link_id??null),lines.map(l=>byCode.get(l.code)?.reversal_id??null)]);
      return {event:{...event,sha256:hash},replayed:false};
    });
    return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
  app.post(path+'/reversals',options,async(request,reply)=>{
    const id=selected(request),ctx=context(request),key=request.headers['idempotency-key'];
    if(Object.keys(request.query as V).length||typeof key!=='string'||!/^[\x21-\x7e]{1,180}$/.test(key))return invalid('A valid Idempotency-Key is required.');
    const cmd=reversalCommand(request.body as V),requestHash=proposalHash({supplementId:id,...cmd});
    const result=await withScope(pool,ctx,async c=>{
      const now=await supplementMember(c,ctx,'supplements:write');
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',now.tenantId,now.entityId])]);
      const {r,job}=await supplementRow(c,now,id,'supplements:write');await supplementRetained(c,r);
      const duplicate=(await c.query(`SELECT * FROM ${reversals} WHERE actor=$1 AND request_key=$2`,[now.subject,key])).rows[0];
      if(duplicate){
        if(duplicate.supplement_id!==id||duplicate.request_sha256!==requestHash)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'This key belongs to another request.');
        return {event:await verifiedReversal(c,duplicate,r),replayed:true};
      }
      if(job.state==='archived')throw new ApiError('JOB_ARCHIVED',409,'Archived jobs cannot accept corrections.');
      const sum=await totals(c,id);
      if(r.data.status!=='draft'||r.revision!==cmd.supplementRevision||sum.revision!==cmd.expectedRevision||sum.correctionRevision!==cmd.expectedCorrectionRevision)
        return conflict('Refresh the current draft and its worksheet links before correcting an attachment.');
      const version=(await c.query('SELECT * FROM roof_ops.insurance_supplement_version WHERE record_id=$1 AND number=$2',[id,r.revision])).rows[0];
      if(!version||version.snapshot_sha256!==cmd.supplementSha256)return conflict('The supplement version changed.');
      const link=(await c.query(`SELECT * FROM ${table} WHERE id=$1 AND supplement_id=$2`,[cmd.linkId,id])).rows[0];
      if(!link||link.event_sha256!==cmd.linkSha256)return conflict('Select the exact attachment belonging to this draft.');
      if((await c.query(`SELECT 1 FROM ${reversals} WHERE link_id=$1`,[cmd.linkId])).rowCount)return conflict('This worksheet attachment has already been reversed.');
      const original=await verified(c,link,r);
      const event={id:randomUUID(),claimId:r.claimId,jobId:r.jobId,branchId:r.branchId,supplement:supplementRef(version),linkId:original.id,
        linkSha256:original.sha256,linkRevision:original.revision,afterLinkRevision:sum.revision,correctionRevision:sum.correctionRevision+1,
        lines:original.lines,coveredCents:original.coveredCents,reason:cmd.reason,actor:now.subject,createdAt:new Date().toISOString()};
      const hash=proposalHash(event);
      await c.query(`INSERT INTO ${reversals}(tenant_id,entity_id,id,claim_id,supplement_id,branch_id,link_id,after_link_revision,correction_revision,
        supplement_version_id,actor,event,event_sha256,request_key,request_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [now.tenantId,now.entityId,event.id,r.claimId,id,r.branchId,original.id,sum.revision,event.correctionRevision,version.id,now.subject,event,hash,key,requestHash]);
      return {event:{...event,sha256:hash},replayed:false};
    });
    return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
