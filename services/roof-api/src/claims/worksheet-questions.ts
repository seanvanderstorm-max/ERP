import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {uuidPattern,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {claimId} from './carrier-estimate.js';
import {validWorksheetKey} from './scope-location.js';
import {claimMember,claimRetained,scopedClaim} from './service.js';
import {worksheetEvent,worksheetSuperseded} from './variance-worksheet.js';

type V=Record<string,any>;
const table='roof_ops.claim_worksheet_question_event';
const invalid=(message:string):never=>{throw new ApiError('INVALID_REQUEST',400,message);};
const conflict=(message:string):never=>{throw new ApiError('WORKSHEET_QUESTION_CONFLICT',409,message);};
const corrupt=():never=>{throw new ApiError('WORKSHEET_QUESTION_INTEGRITY',503,'The retained worksheet question could not be verified.');};
const isSha=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const pin=(w:V)=>({id:w.id,revision:w.revision,sha256:w.sha256,status:w.status});
function note(v:unknown,max:number,label:string){
  if(typeof v!=='string'||!v.trim()||v.trim().length>max||/\p{Cc}/u.test(v))return invalid('Enter '+label+' in 1 to '+max+' characters.');
  return v.trim();
}
function day(v:unknown){
  if(typeof v!=='string'||!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(v)||v<'0001-01-01'||!Number.isFinite(Date.parse(v+'T00:00:00Z'))||
    new Date(v+'T00:00:00Z').toISOString().slice(0,10)!==v)return invalid('Enter a valid calendar date.');
  return v;
}
function parse(p:V):V{
  const resolving=p?.action==='resolve';
  exact(p,['action','expectedRevision','expectedSha256',...(resolving?['questionId','evidenceDate','evidenceReference','answer']:['worksheetRevision','worksheetSha256','lineKey','ownerName','dueDate','question'])]);
  if(!Number.isSafeInteger(p.expectedRevision)||p.expectedRevision<0||p.expectedRevision>=2147483647||
    (p.expectedRevision===0?p.expectedSha256!==null:!isSha(p.expectedSha256)))return invalid('Refresh the question list before saving.');
  if(resolving){
    if(typeof p.questionId!=='string'||!uuidPattern.test(p.questionId))return invalid('Select a retained question.');
    return {...p,questionId:p.questionId.toLowerCase(),evidenceDate:day(p.evidenceDate),
      evidenceReference:note(p.evidenceReference,200,'the evidence reference'),answer:note(p.answer,1000,'the answer')};
  }
  if(p.action!=='ask'||!Number.isSafeInteger(p.worksheetRevision)||
    p.worksheetRevision<1||p.worksheetRevision>2147483647||!isSha(p.worksheetSha256)||!validWorksheetKey(p.lineKey))
    return invalid('Choose a line on the current worksheet and refresh the question list.');
  return {...p,ownerName:note(p.ownerName,160,'the owner name or desk'),question:note(p.question,1000,'the question'),dueDate:day(p.dueDate)};
}
function lineAt(w:V,key:string){
  const line=w.lines.find((l:V)=>l.code===key);
  if(!line)return conflict('Choose a retained line on this worksheet.');
  return {key,line};
}
async function checked(c:PoolClient,row:V,claim:V,worksheets:Map<number,V>,question?:V):Promise<V>{
  const e=row.event;
  if(!e||proposalHash(e)!==row.event_sha256||e.action!==row.action||e.actor!==row.actor||e.id!==row.id||
    e.questionId!==row.question_id||e.claimId!==claim.id||e.claimId!==row.claim_id||e.jobId!==claim.jobId||e.branchId!==claim.branchId||
    e.jobId!==row.job_id||e.branchId!==row.branch_id||e.revision!==row.revision||e.previousSha256!==row.previous_sha256||
    e.worksheet?.revision!==row.worksheet_revision||e.worksheet?.sha256!==row.worksheet_sha256)return corrupt();
  if(e.action==='resolve'){
    const original=question??await loadQuestion(c,claim,e.questionId,worksheets);
    if(!original||original.revision>=e.revision||proposalHash(original.worksheet)!==proposalHash(e.worksheet)||
      proposalHash(original.line)!==proposalHash(e.line)||e.evidenceDate>String(e.createdAt).slice(0,10))return corrupt();
    try{
      const cmd=parse({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,questionId:e.questionId,
        evidenceDate:e.evidenceDate,evidenceReference:e.evidenceReference,answer:e.answer});
      if(cmd.questionId!==original.id||cmd.evidenceReference!==e.evidenceReference||cmd.answer!==e.answer||
        proposalHash({claimId:claim.id,...cmd})!==row.request_sha256)return corrupt();
    }catch{return corrupt();}
    return {...e,sha256:row.event_sha256};
  }
  if(e.action!=='ask'||e.id!==e.questionId)return corrupt();
  let w=worksheets.get(row.worksheet_revision);
  if(!w){w=await worksheetEvent(c,claim.id,row.worksheet_revision)??undefined;if(!w)return corrupt();worksheets.set(row.worksheet_revision,w);}
  try{
    const cmd=parse({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,worksheetRevision:w.revision,
      worksheetSha256:w.sha256,lineKey:e.line.key,ownerName:e.ownerName,dueDate:e.dueDate,question:e.question});
    if(cmd.ownerName!==e.ownerName||cmd.question!==e.question||proposalHash(pin(w))!==proposalHash(e.worksheet)||
      proposalHash(lineAt(w,cmd.lineKey))!==proposalHash(e.line)||proposalHash({claimId:claim.id,...cmd})!==row.request_sha256)return corrupt();
  }catch{return corrupt();}
  return {...e,sha256:row.event_sha256} as V;
}
async function loadQuestion(c:PoolClient,claim:V,id:string,cache:Map<number,V>){
  const row=(await c.query('SELECT * FROM '+table+" WHERE claim_id=$1 AND id=$2 AND action='ask'",[claim.id,id])).rows[0];
  return row?checked(c,row,claim,cache):null;
}
async function head(c:PoolClient,claim:V,cache:Map<number,V>){
  const row=(await c.query('SELECT * FROM '+table+' WHERE claim_id=$1 ORDER BY revision DESC LIMIT 1',[claim.id])).rows[0];
  return row?checked(c,row,claim,cache):null;
}
function view(e:V,r:V|null){return {id:e.id,revision:e.revision,sha256:e.sha256,worksheet:e.worksheet,line:e.line,ownerName:e.ownerName,
  dueDate:e.dueDate,question:e.question,askedBy:e.actor,askedAt:e.createdAt,status:r?'resolved':'open',resolution:r?{id:r.id,revision:r.revision,
    sha256:r.sha256,evidenceDate:r.evidenceDate,evidenceReference:r.evidenceReference,answer:r.answer,resolvedBy:r.actor,resolvedAt:r.createdAt}:null};}
export async function worksheetQuestionManifest(c:PoolClient,claims:V[]){
  const byId=new Map(claims.map(claim=>[claim.id,claim])),rows=(await c.query('SELECT * FROM '+table+' WHERE claim_id=ANY($1::uuid[]) ORDER BY claim_id,revision',[[...byId.keys()]])).rows;
  let claimId:string|undefined,revision=0,sha256:string|null=null;
  const cache=new Map<number,V>(),out:V[]=[];
  for(const row of rows){
    if(row.claim_id!==claimId){claimId=row.claim_id;revision=0;sha256=null;cache.clear();}
    if(row.revision!==revision+1||row.previous_sha256!==sha256)return corrupt();
    const event=await checked(c,row,byId.get(row.claim_id)!,cache);
    out.push({event,requestKey:row.request_key,requestSha256:row.request_sha256});
    revision=event.revision;sha256=event.sha256;
  }
  return out;
}
export function registerWorksheetQuestions(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const path='/v1/claims/:id/worksheet-clarifications',opts={preHandler:guard};
  app.get(path,opts,async(request,reply)=>{
    const id=claimId(request),q=request.query as V,ctx=context(request);exact(q,['beforeRevision','status'],[]);
    if(q.beforeRevision!==undefined&&(typeof q.beforeRevision!=='string'||!/^[1-9]\d{0,9}$/.test(q.beforeRevision)||Number(q.beforeRevision)>2147483647)||
      q.status!==undefined&&!['open','resolved'].includes(q.status))return invalid('Select a valid question status or page cursor.');
    const result=await withScope(pool,ctx,async c=>{
      const now=await claimMember(c,ctx,'claims:read',false),{r}=await scopedClaim(c,now,id,'claims:read',false);await claimRetained(c,r);
      const w=await worksheetEvent(c,id),cache=new Map<number,V>();if(w)cache.set(w.revision,w);
      const latest=await head(c,r,cache),superseded=await worksheetSuperseded(c,w);
      const questionJoin=` FROM ${table} q LEFT JOIN ${table} a ON (a.tenant_id,a.entity_id,a.claim_id,a.question_id)=(q.tenant_id,q.entity_id,q.claim_id,q.id)
        AND a.action='resolve' WHERE q.claim_id=$1 AND q.action='ask'`;
      const rows=(await c.query('SELECT q.*,to_jsonb(a) AS resolution_row'+questionJoin+
        ' AND ($2::int IS NULL OR q.revision<$2) AND ($3::text IS NULL OR (a.id IS NULL)=($3=\'open\')) ORDER BY q.revision DESC LIMIT 26',
        [id,q.beforeRevision??null,q.status??null])).rows;
      const openCount=(await c.query('SELECT count(*)::int AS count'+questionJoin+' AND a.id IS NULL',[id])).rows[0].count;
      const items=[];
      for(const row of rows.slice(0,25)){
        const question=await checked(c,row,r,cache),resolution=row.resolution_row?await checked(c,row.resolution_row,r,cache,question):null;
        items.push(view(question,resolution));
      }
      return {revision:latest?.revision??0,sha256:latest?.sha256??null,worksheet:w?pin(w):null,superseded,
        lineCandidates:w&&!superseded?w.lines.map((line:V)=>({key:line.code,line})):[],
        items,nextBeforeRevision:rows.length>25?items.at(-1)!.revision:null,openCount};
    },true);
    return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.post(path,opts,async(request,reply)=>{
    const id=claimId(request),ctx=context(request),key=request.headers['idempotency-key'];exact(request.query as V,[]);
    if(typeof key!=='string'||!/^[\x21-\x7e]{1,180}$/.test(key))return invalid('A valid Idempotency-Key is required.');
    const cmd=parse(request.body as V),requestSha=proposalHash({claimId:id,...cmd});
    const result=await withScope(pool,ctx,async c=>{
      const now=await claimMember(c,ctx,'claims:write');
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',ctx.tenantId,ctx.entityId])]);
      const {r,job}=await scopedClaim(c,now,id,'claims:write');await claimRetained(c,r);
      const cache=new Map<number,V>(),retry=(await c.query('SELECT * FROM '+table+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
      if(retry){
        if(retry.claim_id!==id||retry.request_sha256!==requestSha)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'This key belongs to another clarification.');
        return {event:await checked(c,retry,r,cache),replayed:true};
      }
      if(job.state==='archived')return conflict('Archived jobs cannot accept worksheet clarifications.');
      const latest=await head(c,r,cache),revision=latest?.revision??0,previousSha256=latest?.sha256??null;
      if(cmd.expectedRevision!==revision||cmd.expectedSha256!==previousSha256)return conflict('The question list changed. Refresh before saving.');
      const eventId=randomUUID(),createdAt=new Date().toISOString();
      let details:V;
      if(cmd.action==='ask'){
        const w=await worksheetEvent(c,id);
        if(!w||w.revision!==cmd.worksheetRevision||w.sha256!==cmd.worksheetSha256||await worksheetSuperseded(c,w))
          return conflict('Choose a line on the current worksheet and source editions.');
        details={questionId:eventId,worksheet:pin(w),line:lineAt(w,cmd.lineKey),ownerName:cmd.ownerName,dueDate:cmd.dueDate,question:cmd.question};
      }else{
        const question=await loadQuestion(c,r,cmd.questionId,cache);
        if(!question)return conflict('Select a question from this claim.');
        if((await c.query('SELECT 1 FROM '+table+" WHERE claim_id=$1 AND question_id=$2 AND action='resolve'",[id,cmd.questionId])).rowCount)
          return conflict('This question already has a recorded answer.');
        if(cmd.evidenceDate>createdAt.slice(0,10))return invalid('The dated evidence cannot be in the future.');
        details={questionId:question.id,worksheet:question.worksheet,line:question.line,
          evidenceDate:cmd.evidenceDate,evidenceReference:cmd.evidenceReference,answer:cmd.answer};
      }
      const e:V={id:eventId,claimId:id,jobId:r.jobId,branchId:r.branchId,actor:now.subject,createdAt,
        revision:revision+1,previousSha256,action:cmd.action,...details};
      const sha256=proposalHash(e);
      await c.query(`INSERT INTO ${table}(tenant_id,entity_id,claim_id,job_id,branch_id,id,question_id,revision,previous_revision,previous_sha256,action,actor,
        worksheet_revision,worksheet_sha256,event,event_sha256,request_key,request_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
        [now.tenantId,now.entityId,id,r.jobId,r.branchId,e.id,e.questionId,e.revision,revision||null,previousSha256,e.action,now.subject,e.worksheet.revision,e.worksheet.sha256,e,sha256,key,requestSha]);
      return {event:{...e,sha256},replayed:false};
    });
    return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
