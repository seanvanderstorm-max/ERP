import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {claimId,comparisonLines,estimateSource,sourceReference,sourceReviewReasons} from './carrier-estimate.js';
import {claimMember,claimRetained,scopedClaim} from './service.js';
import {validWorksheetKey} from './scope-location.js';

type V=Record<string,any>;
type Decision={code:string;disposition:string;note:string};
type Carry={worksheetRevision:number;worksheetSha256:string;codes:string[]};
const dispositions=['pursue_supplement','accept_difference','needs_clarification'];
const validHash=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const invalid=(message:string):never=>{throw new ApiError('INVALID_REQUEST',400,message);};
const conflict=(message:string):never=>{throw new ApiError('REVISION_CONFLICT',409,message);};
const corrupt=():never=>{throw new ApiError('VARIANCE_WORKSHEET_INTEGRITY',503,'The worksheet evidence could not be verified.');};
const table='roof_ops.claim_variance_worksheet';
const select=`SELECT w.*,p.event AS prior_event,p.event_sha256 AS prior_sha FROM ${table} w
  LEFT JOIN ${table} p ON (p.tenant_id,p.entity_id,p.claim_id,p.revision)=(w.tenant_id,w.entity_id,w.claim_id,w.previous_revision)`;

function decisions(input:unknown):Decision[] {
  if(!Array.isArray(input)||input.length>400)return invalid('Enter a decision for each variance.');
  const seen=new Set<string>();
  return input.map(row=>{
    exact(row,['code','disposition','note']);
    if(!validWorksheetKey(row.code)||seen.has(row.code)||
      !dispositions.includes(row.disposition)||typeof row.note!=='string'||row.note.length>500||!row.note.trim()||
      /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(row.note))return invalid('Use distinct line codes, a disposition and a note of up to 500 characters.');
    seen.add(row.code);
    return {code:row.code,disposition:row.disposition,note:row.note.trim()};
  }).sort((a,b)=>a.code<b.code?-1:a.code>b.code?1:0);
}
function reviewRows(carrier:V,contractor:V,reviewScope?:string){
  if(reviewScope!==undefined&&reviewScope!=='source_facts')return invalid('Choose a supported worksheet review scope.');
  const rows=comparisonLines(carrier.lines,contractor.lines);
  return reviewScope==='source_facts'?rows.map(line=>({...line,reviewReasons:sourceReviewReasons(line)})).filter(line=>line.reviewReasons.length):
    rows.filter(line=>line.status!=='matched'||line.differenceCents!=='0');
}
function sourceFacts(carrier:V,contractor:V,choices:Decision[],reviewScope?:string){
  const variances=reviewRows(carrier,contractor,reviewScope);
  if(variances.length!==choices.length||variances.some((line,i)=>line.code!==choices[i]?.code))return invalid('Classify each variance exactly once.');
  return {...(reviewScope?{reviewScope}:{}),carrier:sourceReference(carrier),contractor:sourceReference(contractor),
    carrierSubtotalCents:carrier.subtotalCents,contractorSubtotalCents:contractor.subtotalCents,
    differenceCents:String(BigInt(contractor.subtotalCents)-BigInt(carrier.subtotalCents)),
    lines:variances.map((line,i)=>({...line,disposition:choices[i]!.disposition,note:choices[i]!.note}))};
}
function carryPin(p:V):Carry{
  exact(p,['worksheetRevision','worksheetSha256','codes']);
  if(!Number.isSafeInteger(p.worksheetRevision)||p.worksheetRevision<1||p.worksheetRevision>=2147483647||!validHash(p.worksheetSha256)||
    !Array.isArray(p.codes)||!p.codes.length||p.codes.length>400||!p.codes.every(validWorksheetKey)||new Set(p.codes).size!==p.codes.length)
    return invalid('Select distinct reviewed lines from an approved worksheet.');
  return {worksheetRevision:p.worksheetRevision,worksheetSha256:p.worksheetSha256,codes:[...p.codes].sort()};
}
function parse(body:V){
  const preparing=body?.action==='prepare';
  const returning=body?.action==='return';
  const required=['action','expectedRevision','expectedSha256',...(preparing?['carrierSha256','contractorSha256','decisions']:returning?['reason']:[])];
  exact(body,preparing?[...required,'reviewScope','carryForward']:required,required);
  if(!preparing&&!returning&&body.action!=='approve')return invalid('Select a worksheet action.');
  if(!Number.isSafeInteger(body.expectedRevision)||body.expectedRevision<0||body.expectedRevision>=2147483647||
    (body.expectedRevision===0?body.expectedSha256!==null:!validHash(body.expectedSha256)))return invalid('Use the current worksheet revision.');
  const revision={expectedRevision:body.expectedRevision,expectedSha256:body.expectedSha256};
  if(returning){
    if(typeof body.reason!=='string'||!body.reason.trim()||body.reason.trim().length>500||/\p{Cc}/u.test(body.reason))
      return invalid('Describe the requested correction in 1 to 500 characters.');
    return {action:'return' as const,...revision,reason:body.reason.trim()};
  }
  if(!preparing)return {action:'approve' as const,...revision};
  if(!validHash(body.carrierSha256)||!validHash(body.contractorSha256))return invalid('Use both current estimate source checksums.');
  if(Object.hasOwn(body,'reviewScope')&&body.reviewScope!=='source_facts')return invalid('Choose a supported worksheet review scope.');
  return {action:'prepare' as const,...revision,...(body.reviewScope?{reviewScope:'source_facts'}:{}),
    ...(Object.hasOwn(body,'carryForward')?{carryForward:carryPin(body.carryForward)}:{}),
    carrierSha256:body.carrierSha256,contractorSha256:body.contractorSha256,decisions:decisions(body.decisions)};
}
const choicesFrom=(lines:V[])=>lines.map(({code,disposition,note})=>({code,disposition,note}));

async function approvedBefore(c:PoolClient,id:string,before:number|null):Promise<V|null>{
  const row=(await c.query(select+" WHERE w.claim_id=$1 AND ($2::int IS NULL OR w.revision<$2) AND w.event->>'status'='approved' ORDER BY w.revision DESC LIMIT 1",[id,before])).rows[0];
  return row?fromRow(c,row):null;
}
function carryOptions(approved:V|null,rows:ReturnType<typeof reviewRows>){
  const eligible:Decision[]=[],unavailable:{code:string;reason:string}[]=[];
  const indexed=new Map(rows.map(line=>[line.code,line]));
  for(const prior of approved?.lines??[]){
    const current=indexed.get(prior.code);
    if(!current)unavailable.push({code:prior.code,reason:'not_in_review'});
    else if(proposalHash([current.carrier,current.contractor])!==proposalHash([prior.carrier,prior.contractor]))
      unavailable.push({code:prior.code,reason:'source_changed'});
    else eligible.push({code:prior.code,disposition:prior.disposition,note:prior.note});
  }
  return {eligible,unavailable};
}
async function validateCarry(c:PoolClient,id:string,revision:number,pin:Carry,carrier:V,contractor:V,choices:Decision[],reviewScope?:string){
  const approved=await approvedBefore(c,id,revision);
  if(!approved||approved.revision!==pin.worksheetRevision||approved.sha256!==pin.worksheetSha256)
    return conflict('The reviewed worksheet changed. Refresh before carrying decisions forward.');
  const {eligible}=carryOptions(approved,reviewRows(carrier,contractor,reviewScope));
  const priors=new Map(eligible.map(d=>[d.code,d])),revised=new Map(choices.map(d=>[d.code,d]));
  for(const code of pin.codes){
    const old=priors.get(code),next=revised.get(code);
    if(!old||!next||old.disposition!==next.disposition||old.note!==next.note)
      return conflict('A carried decision must match the reviewed source lines, disposition and note.');
  }
}
async function fromRow(c:PoolClient,row:V):Promise<V>{
  const e=row.event,previous=row.prior_event;
  if(proposalHash(e)!==row.event_sha256||e.claimId!==row.claim_id||e.jobId!==row.job_id||e.branchId!==row.branch_id||
    e.actor!==row.actor||e.id!==row.id||e.revision!==row.revision||e.previousSha256!==row.previous_sha256||
    row.previous_sha256!==row.prior_sha||(previous&&proposalHash(previous)!==row.prior_sha)||
    e.carrier.revision!==row.carrier_revision||e.carrier.sha256!==row.carrier_sha256||
    e.contractor.revision!==row.contractor_revision||e.contractor.sha256!==row.contractor_sha256)return corrupt();
  const carrier=await estimateSource(c,e.claimId,'carrier_estimate',row.carrier_revision);
  const contractor=await estimateSource(c,e.claimId,'contractor_scope',row.contractor_revision);
  if(!carrier||!contractor||carrier.jobId!==e.jobId||contractor.jobId!==e.jobId||carrier.branchId!==e.branchId||contractor.branchId!==e.branchId)return corrupt();
  try {
    const choices=decisions(choicesFrom(e.lines)),facts=sourceFacts(carrier,contractor,choices,e.reviewScope);
    for(const [key,value] of Object.entries(facts))if(proposalHash(e[key])!==proposalHash(value))return corrupt();
    const expected={expectedRevision:e.revision-1,expectedSha256:e.previousSha256};
    const carry=Object.hasOwn(e,'carryForward')?carryPin(e.carryForward):null;
    if(carry&&proposalHash(carry)!==proposalHash(e.carryForward))return corrupt();
    const command=e.status==='prepared'?{action:'prepare',...expected,...(e.reviewScope?{reviewScope:e.reviewScope}:{}),
      ...(carry?{carryForward:carry}:{}),carrierSha256:e.carrier.sha256,contractorSha256:e.contractor.sha256,decisions:choices}:
      e.status==='returned'?parse({action:'return',...expected,reason:e.returnReason}):{action:'approve',...expected};
    if(proposalHash({claimId:e.claimId,...command})!==row.request_sha256)return corrupt();
    if(e.status==='prepared'){
      if(e.actor!==e.preparedBy)return corrupt();
      if(carry)await validateCarry(c,e.claimId,e.revision,carry,carrier,contractor,choices,e.reviewScope);
    }else if(!['approved','returned'].includes(e.status)||previous?.status!=='prepared'||previous.actor!==e.preparedBy||e.preparedBy===e.actor||
      previous.carrier.sha256!==e.carrier.sha256||previous.contractor.sha256!==e.contractor.sha256||previous.reviewScope!==e.reviewScope||
      proposalHash(previous.carryForward??null)!==proposalHash(carry)||
      proposalHash(previous.lines)!==proposalHash(e.lines))return corrupt();
  }catch{return corrupt();}
  return {...e,sha256:row.event_sha256} as V;
}
export async function worksheetEvent(c:PoolClient,id:string,revision?:number){
  const result=revision===undefined?await c.query(select+' WHERE w.claim_id=$1 ORDER BY w.revision DESC LIMIT 1',[id]):
    await c.query(select+' WHERE w.claim_id=$1 AND w.revision=$2',[id,revision]);
  const row=result.rows[0];
  return row?fromRow(c,row):null;
}
export async function worksheetSuperseded(c:PoolClient,event:V|null){
  return event!==null&&((await estimateSource(c,event.claimId,'carrier_estimate'))?.sha256!==event.carrier.sha256||
    (await estimateSource(c,event.claimId,'contractor_scope'))?.sha256!==event.contractor.sha256);
}
export async function worksheetManifest(c:PoolClient,branches:readonly string[]){
  const {rows}=await c.query(select+' WHERE w.branch_id=ANY($1::uuid[]) ORDER BY w.claim_id,w.revision',[branches]);
  const result=[];
  for(const row of rows)result.push({event:await fromRow(c,row),requestKey:row.request_key,requestSha256:row.request_sha256});
  return result;
}

export function registerVarianceWorksheet(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext) {
  const path='/v1/claims/:id/variance-worksheet',options={preHandler:guard};
  app.get(path+'/carry-forward',options,async(request,reply)=>{
    const id=claimId(request),ctx=context(request),q=request.query as V;
    exact(q,['reviewScope'],[]);if(q.reviewScope!==undefined&&q.reviewScope!=='source_facts')return invalid('Choose a supported worksheet review scope.');
    const result=await withScope(pool,ctx,async c=>{
      const now=await claimMember(c,ctx,'claims:read',false),{r}=await scopedClaim(c,now,id,'claims:read',false);await claimRetained(c,r);
      const approved=await approvedBefore(c,id,null),carrier=await estimateSource(c,id,'carrier_estimate'),contractor=await estimateSource(c,id,'contractor_scope');
      const rows=carrier&&contractor?reviewRows(carrier,contractor,q.reviewScope):[];
      return {approved:approved?{id:approved.id,revision:approved.revision,sha256:approved.sha256}:null,
        carrierSha256:carrier?.sha256??null,contractorSha256:contractor?.sha256??null,...carryOptions(approved,rows)};
    },true);
    return reply.header('Cache-Control','private, no-store').send(result);
  });
  for(const history of [false,true])app.get(path+(history?'/history':''),options,async(request,reply)=>{
    const id=claimId(request),ctx=context(request),q=request.query as V;
    if(Object.keys(q).some(k=>!history||k!=='beforeRevision')||q.beforeRevision!==undefined&&
      (typeof q.beforeRevision!=='string'||!/^[1-9]\d{0,9}$/.test(q.beforeRevision)||Number(q.beforeRevision)>2147483647))return invalid('Invalid worksheet query.');
    const result=await withScope(pool,ctx,async c=>{
      const now=await claimMember(c,ctx,'claims:read',false);
      const {r}=await scopedClaim(c,now,id,'claims:read',false);
      await claimRetained(c,r);
      if(history){
        const {rows}=await c.query(select+' WHERE w.claim_id=$1 AND ($2::int IS NULL OR w.revision<$2) ORDER BY w.revision DESC LIMIT 26',[id,q.beforeRevision??null]);
        const items=[];
        for(const row of rows.slice(0,25))items.push(await fromRow(c,row));
        return {items,nextBeforeRevision:rows.length>25?items.at(-1)!.revision:null};
      }
      const event=await worksheetEvent(c,id);
      const superseded=await worksheetSuperseded(c,event);
      return {claimId:id,revision:event?.revision??0,latest:event,superseded};
    },true);
    return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.post(path,options,async(request,reply)=>{
    const id=claimId(request),ctx=context(request),key=request.headers['idempotency-key'];
    if(Object.keys(request.query as V).length||typeof key!=='string'||!/^[\x21-\x7e]{1,180}$/.test(key))return invalid('A valid Idempotency-Key is required.');
    const command=parse(request.body as V),requestHash=proposalHash({claimId:id,...command});
    const result=await withScope(pool,ctx,async c=>{
      const now=await claimMember(c,ctx,'claims:write');
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',now.tenantId,now.entityId])]);
      const {r,job}=await scopedClaim(c,now,id,'claims:write');
      await claimRetained(c,r);
      const duplicate=(await c.query(select+' WHERE w.actor=$1 AND w.request_key=$2',[now.subject,key])).rows[0];
      if(duplicate){
        if(duplicate.request_sha256!==requestHash||duplicate.claim_id!==id)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'This key belongs to another request.');
        return {event:await fromRow(c,duplicate),replayed:true};
      }
      if(job.state==='archived')throw new ApiError('JOB_ARCHIVED',409,'Archived jobs cannot accept worksheet changes.');
      const prior=await worksheetEvent(c,id);
      if((prior?.revision??0)!==command.expectedRevision||(prior?.sha256??null)!==command.expectedSha256)return conflict('The worksheet changed. Refresh before saving.');
      const preparing=command.action==='prepare',returning=command.action==='return';
      if(!preparing){
        if(prior?.status!=='prepared')return conflict('Select a prepared worksheet for review.');
        if(prior.preparedBy===now.subject)throw new ApiError('SEPARATION_OF_DUTIES',403,'Another person must review the worksheet.');
      }
      const carrier=await estimateSource(c,id,'carrier_estimate',returning?prior!.carrier.revision:undefined);
      const contractor=await estimateSource(c,id,'contractor_scope',returning?prior!.contractor.revision:undefined);
      if(!carrier||!contractor)return conflict('Both estimates are required to prepare a worksheet.');
      if(carrier.sha256!==(preparing?command.carrierSha256:prior!.carrier.sha256)||
        contractor.sha256!==(preparing?command.contractorSha256:prior!.contractor.sha256))return conflict('The estimates changed. Review the latest comparison.');
      const choices=preparing?command.decisions:choicesFrom(prior!.lines),reviewScope=preparing?command.reviewScope:prior!.reviewScope;
      const facts=sourceFacts(carrier,contractor,choices,reviewScope);
      const carryForward=preparing?command.carryForward:prior!.carryForward;
      if(preparing&&carryForward)await validateCarry(c,id,command.expectedRevision+1,carryForward,carrier,contractor,choices,reviewScope);
      const event={id:randomUUID(),claimId:id,jobId:r.jobId,branchId:r.branchId,revision:command.expectedRevision+1,previousSha256:command.expectedSha256,
        status:preparing?'prepared':returning?'returned':'approved',...(returning?{returnReason:command.reason}:{}),
        actor:now.subject,preparedBy:preparing?now.subject:prior!.preparedBy,createdAt:new Date().toISOString(),
        ...(carryForward?{carryForward}:{}),...facts};
      const hash=proposalHash(event);
      await c.query(`INSERT INTO ${table}(tenant_id,entity_id,claim_id,job_id,branch_id,revision,id,actor,previous_revision,previous_sha256,
        carrier_revision,carrier_sha256,contractor_revision,contractor_sha256,event,event_sha256,request_key,request_sha256)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,[now.tenantId,now.entityId,id,event.jobId,event.branchId,event.revision,
        event.id,event.actor,prior?.revision??null,event.previousSha256,carrier.revision,carrier.sha256,contractor.revision,contractor.sha256,event,hash,key,requestHash]);
      return {event:{...event,sha256:hash},replayed:false};
    });
    return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
