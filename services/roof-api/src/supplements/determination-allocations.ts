import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {uuidPattern,type RequestContext} from '../auth/context.js';
import {validWorksheetKey} from '../claims/scope-location.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {packageEditionAt} from './package-editions.js';
import {packageSubmissionById} from './package-submissions.js';
import {supplementMember,supplementRow} from './service.js';
import {determinationAt} from './submission-determinations.js';

type V=Record<string,any>;
type Identity={linkId:string|null;code:string|null};
type Choice=Identity&{approvedCents:string;deniedCents:string;unresolvedCents:string};
type Candidate=Identity&{description:string;requestedCents:string};
const table='roof_ops.supplement_determination_allocation';
const invalid=(s:string):never=>{throw new ApiError('INVALID_REQUEST',400,s);};
const conflict=(s:string):never=>{throw new ApiError('ALLOCATION_CONFLICT',409,s);};
const corrupt=():never=>{throw new ApiError('DETERMINATION_ALLOCATION_INTEGRITY',503,'The retained carrier decision allocation could not be verified.');};
const sha=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const cents=(v:unknown)=>typeof v==='string'&&/^(0|[1-9]\d{0,14})$/.test(v);
const idOf=(v:unknown)=>typeof v==='string'&&uuidPattern.test(v)?v.toLowerCase():invalid('Select a valid supplement and submission.');
const positive=(n:unknown)=>Number.isSafeInteger(n)&&Number(n)>0&&Number(n)<=2147483647;
const keyOf=(x:Identity)=>JSON.stringify([x.linkId,x.code]);
function parse(p:V){
  exact(p,['determinationRevision','determinationSha256','expectedRevision','expectedSha256','note','lines']);
  if(!positive(p.determinationRevision)||!sha(p.determinationSha256)||!Number.isSafeInteger(p.expectedRevision)||p.expectedRevision<0||p.expectedRevision>=2147483647||
    (p.expectedRevision===0?p.expectedSha256!==null:!sha(p.expectedSha256))||!Array.isArray(p.lines)||
    typeof p.note!=='string'||!p.note.trim()||p.note.trim().length>500||/\p{Cc}/u.test(p.note))return invalid('Select the current decision and enter an allocation note of 1 to 500 characters.');
  const seen=new Set<string>();
  const lines:Choice[]=p.lines.map((l:V)=>{
    exact(l,['linkId','code','approvedCents','deniedCents','unresolvedCents']);
    if(!(l.linkId===null&&l.code===null)&&!(typeof l.linkId==='string'&&uuidPattern.test(l.linkId)&&validWorksheetKey(l.code))||
      ![l.approvedCents,l.deniedCents,l.unresolvedCents].every(cents))return invalid('Select submitted lines and enter nonnegative whole cents for each outcome.');
    const choice={linkId:l.linkId?.toLowerCase()??null,code:l.code,approvedCents:l.approvedCents,deniedCents:l.deniedCents,unresolvedCents:l.unresolvedCents};
    const key=keyOf(choice);if(seen.has(key))return invalid('Each submitted line may appear only once.');seen.add(key);return choice;
  });
  lines.sort((a,b)=>keyOf(a)<keyOf(b)?-1:1);
  return {determinationRevision:p.determinationRevision,determinationSha256:p.determinationSha256,expectedRevision:p.expectedRevision,
    expectedSha256:p.expectedSha256,note:p.note.trim(),lines};
}
function sourceLines(report:V){
  const candidates:Candidate[]=report.coverage.activeLines.map((l:V)=>({linkId:l.linkId,code:l.code,description:l.description,requestedCents:l.amountCents}));
  const linked=candidates.reduce((n,l)=>n+BigInt(l.requestedCents),0n),requested=BigInt(report.supplement.requestedCents);
  if(linked<requested)candidates.push({linkId:null,code:null,description:'Submitted request without a linked worksheet line',requestedCents:String(requested-linked)});
  return {coverageStatus:linked>requested?'over_requested':linked<requested?'unlinked_remainder':'balanced',candidates};
}
function allocation(d:V,report:V,choices:Choice[]){
  const source=sourceLines(report),selected=new Map(choices.map(line=>[keyOf(line),line]));
  if(selected.size!==source.candidates.length)return invalid('Allocate every submitted line and the remaining request exactly once.');
  let approved=0n,denied=0n,unresolved=0n;
  const lines=source.candidates.map(candidate=>{
    const chosen=selected.get(keyOf(candidate));if(!chosen)return invalid('Select the exact lines in the submitted edition.');
    const a=BigInt(chosen.approvedCents),b=BigInt(chosen.deniedCents),u=BigInt(chosen.unresolvedCents),total=a+b+u,face=BigInt(candidate.requestedCents);
    if(total>face||source.coverageStatus!=='over_requested'&&total!==face)return invalid('The decision portions must reconcile to the submitted line amount.');
    approved+=a;denied+=b;unresolved+=u;
    return {...candidate,sourceCents:candidate.requestedCents,requestedCents:String(total),approvedCents:chosen.approvedCents,deniedCents:chosen.deniedCents,unresolvedCents:chosen.unresolvedCents};
  });
  if(approved!==BigInt(d.approvedCents)||approved+denied+unresolved!==BigInt(d.requestedCents)||
    d.decision==='denial'&&unresolved!==0n||d.decision==='full_approval'&&(denied!==0n||unresolved!==0n))
    return invalid('Approved, denied and unresolved portions must reconcile to the recorded carrier decision and submitted request.');
  return {lines,totals:{requestedCents:d.requestedCents,approvedCents:String(approved),deniedCents:String(denied),unresolvedCents:String(unresolved)}};
}
const decisionPin=(d:V)=>({id:d.id,revision:d.revision,sha256:d.sha256,decision:d.decision,determinationDate:d.determinationDate,sourceReference:d.sourceReference,
  requestedCents:d.requestedCents,approvedCents:d.approvedCents});
function checked(row:V,d:V,edition:V):V{
  const e=row.event;
  if(!e||proposalHash(e)!==row.event_sha256||e.id!==row.id||e.actor!==row.actor||e.revision!==row.revision||e.previousSha256!==row.previous_sha256||
    e.determinationId!==d.id||e.determinationId!==row.determination_id||e.determinationSha256!==d.sha256||e.determinationSha256!==row.determination_sha256||
    e.determinationRevision!==d.revision||e.determinationRevision!==row.determination_revision||e.submissionId!==d.submissionId||e.submissionId!==row.submission_id||
    e.supplementId!==d.supplementId||e.supplementId!==row.supplement_id||e.claimId!==d.claimId||e.claimId!==row.claim_id||e.jobId!==d.jobId||e.jobId!==row.job_id||
    e.branchId!==d.branchId||e.branchId!==row.branch_id||e.editionId!==edition.id||e.editionSha256!==edition.sha256||d.editionSha256!==edition.sha256)return corrupt();
  try{
    const cmd=parse({determinationRevision:d.revision,determinationSha256:d.sha256,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,note:e.note,
      lines:e.lines.map(({linkId,code,approvedCents,deniedCents,unresolvedCents}:Choice)=>({linkId,code,approvedCents,deniedCents,unresolvedCents}))});
    const facts=allocation(d,edition.report,cmd.lines);
    if(cmd.note!==e.note||proposalHash(facts)!==proposalHash({lines:e.lines,totals:e.totals})||
      proposalHash({supplementId:e.supplementId,submissionId:e.submissionId,...cmd})!==row.request_sha256)return corrupt();
  }catch{return corrupt();}
  return {...e,sha256:row.event_sha256};
}
export async function determinationAllocation(c:PoolClient,d:V,edition:V){
  const row=(await c.query('SELECT * FROM '+table+' WHERE determination_id=$1 ORDER BY revision DESC LIMIT 1',[d.id])).rows[0];
  return row?checked(row,d,edition):null;
}
export async function allocationManifest(c:PoolClient,determinations:{event:V}[],editions:{event:V}[]){
  const decisions=new Map(determinations.map(({event})=>[event.id,event])),sources=new Map(editions.map(({event})=>[event.id,event]));
  const {rows}=await c.query('SELECT * FROM '+table+' WHERE determination_id=ANY($1::uuid[]) ORDER BY determination_id,revision',[[...decisions.keys()]]);
  const heads=new Map<string,V>();
  return rows.map(row=>{
    const d=decisions.get(row.determination_id),edition=d&&sources.get(d.editionId);if(!d||!edition)return corrupt();
    const event=checked(row,d,edition),prior=heads.get(d.id);
    if(event.revision!==(prior?.revision??0)+1||event.previousSha256!==(prior?.sha256??null))return corrupt();
    heads.set(d.id,event);return {event,requestKey:row.request_key,requestSha256:row.request_sha256};
  });
}
async function frozenEdition(c:PoolClient,id:string,submissionId:string){
  const submission=await packageSubmissionById(c,id,submissionId),edition=await packageEditionAt(c,id,submission.editionRevision);
  if(!edition||edition.id!==submission.editionId||edition.sha256!==submission.editionSha256||edition.sourceSha256!==submission.sourceSha256)return corrupt();
  return edition;
}
export function registerDeterminationAllocations(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const path='/v1/supplements/:id/package-submissions/:submissionId/determinations/line-allocations',options={preHandler:guard};
  for(const history of [false,true])app.get(path+(history?'/history':''),options,async(request,reply)=>{
    const params=request.params as V,id=idOf(params.id),submissionId=idOf(params.submissionId),ctx=context(request),q=request.query as V;
    exact(q,history?['determinationRevision','beforeRevision']:['determinationRevision'],[]);
    if(Object.values(q).some(v=>typeof v!=='string'||!/^[1-9]\d{0,9}$/.test(v)||!positive(Number(v))))return invalid('Select a valid decision revision or history page.');
    const result=await withScope(pool,ctx,async c=>{
      const now=await supplementMember(c,ctx,'supplements:read',false);await supplementRow(c,now,id,'supplements:read',false);
      const edition=await frozenEdition(c,id,submissionId),current=await determinationAt(c,submissionId);
      const d=q.determinationRevision===undefined||current?.revision===Number(q.determinationRevision)?current:await determinationAt(c,submissionId,Number(q.determinationRevision));
      if(q.determinationRevision!==undefined&&!d)throw new ApiError('NOT_FOUND',404,'That carrier decision was not found.');
      if(history){
        const rows=d?(await c.query('SELECT * FROM '+table+' WHERE determination_id=$1 AND ($2::int IS NULL OR revision<$2) ORDER BY revision DESC LIMIT 26',[d.id,q.beforeRevision??null])).rows:[];
        const items=rows.slice(0,25).map(row=>checked(row,d!,edition));return {items,nextBeforeRevision:rows.length>25?items.at(-1)!.revision:null};
      }
      const latest=d?await determinationAllocation(c,d,edition):null;
      return {determination:d?decisionPin(d):null,currentDetermination:!!d&&current?.id===d.id,...sourceLines(edition.report),
        revision:latest?.revision??0,sha256:latest?.sha256??null,latest};
    },true);
    return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.post(path,options,async(request,reply)=>{
    const params=request.params as V,id=idOf(params.id),submissionId=idOf(params.submissionId),ctx=context(request),key=request.headers['idempotency-key'];
    exact(request.query as V,[]);if(typeof key!=='string'||!/^[\x21-\x7e]{1,180}$/.test(key))return invalid('A valid Idempotency-Key is required.');
    const cmd=parse(request.body as V),digest=proposalHash({supplementId:id,submissionId,...cmd});
    const result=await withScope(pool,ctx,async c=>{
      const now=await supplementMember(c,ctx,'supplements:write');
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',now.tenantId,now.entityId])]);
      const {r,job}=await supplementRow(c,now,id,'supplements:write'),edition=await frozenEdition(c,id,submissionId);
      const duplicate=(await c.query('SELECT * FROM '+table+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
      if(duplicate){
        if(duplicate.supplement_id!==id||duplicate.submission_id!==submissionId||duplicate.request_sha256!==digest)
          throw new ApiError('IDEMPOTENCY_CONFLICT',409,'This key belongs to another decision allocation.');
        const original=await determinationAt(c,submissionId,duplicate.determination_revision);
        if(!original)return corrupt();
        return {event:checked(duplicate,original,edition),replayed:true};
      }
      if(job.state==='archived')return conflict('Archived jobs cannot accept an allocation.');
      const d=await determinationAt(c,submissionId);
      if(!d||d.revision!==cmd.determinationRevision||d.sha256!==cmd.determinationSha256)return conflict('The carrier decision changed. Review the current decision.');
      const prior=await determinationAllocation(c,d,edition);
      if(cmd.expectedRevision!==(prior?.revision??0)||cmd.expectedSha256!==(prior?.sha256??null))return conflict('The breakdown changed. Refresh before saving.');
      const facts=allocation(d,edition.report,cmd.lines);
      const e={id:randomUUID(),supplementId:id,claimId:r.claimId,jobId:r.jobId,branchId:r.branchId,submissionId,
        determinationId:d.id,determinationRevision:d.revision,determinationSha256:d.sha256,editionId:edition.id,editionSha256:edition.sha256,
        revision:cmd.expectedRevision+1,previousSha256:cmd.expectedSha256,...facts,note:cmd.note,actor:now.subject,createdAt:new Date().toISOString()};
      const hash=proposalHash(e);
      await c.query(`INSERT INTO ${table}(tenant_id,entity_id,supplement_id,claim_id,job_id,branch_id,submission_id,determination_id,determination_revision,determination_sha256,
        id,revision,previous_revision,previous_sha256,actor,event,event_sha256,request_key,request_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
        [now.tenantId,now.entityId,id,r.claimId,r.jobId,r.branchId,submissionId,d.id,d.revision,d.sha256,e.id,e.revision,prior?.revision??null,e.previousSha256,now.subject,e,hash,key,digest]);
      return {event:{...e,sha256:hash},replayed:false};
    });
    return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
