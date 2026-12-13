import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {uuidPattern,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {claimId,comparisonLines,estimateSource,sourceReference} from './carrier-estimate.js';
import {validWorksheetKey} from './scope-location.js';
import {claimMember,claimRetained,scopedClaim} from './service.js';

type V=Record<string,any>;
const table='roof_ops.claim_scope_match_event';
const bad=(message:string):never=>{throw new ApiError('INVALID_REQUEST',400,message);};
const conflict=(message:string):never=>{throw new ApiError('SCOPE_MATCH_CONFLICT',409,message);};
const corrupt=():never=>{throw new ApiError('SCOPE_MATCH_INTEGRITY',503,'The retained scope reconciliation could not be verified.');};
const hash=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const same=(a:unknown,b:unknown)=>proposalHash(a)===proposalHash(b);

function parse(p:V):V{
  const matching=p?.action==='match',splitting=p?.action==='split';
  const required=['action','expectedRevision','expectedSha256','basis'];
  exact(p,[...required,...(matching||splitting?['carrierSha256','contractorSha256','carrierKey',matching?'contractorKey':'allocations']:['matchId'])]);
  if(!Number.isSafeInteger(p.expectedRevision)||p.expectedRevision<0||p.expectedRevision>=2147483647||
    (p.expectedRevision===0?p.expectedSha256!==null:!hash(p.expectedSha256)))return bad('Use the current scope reconciliation revision.');
  if(typeof p.basis!=='string'||!p.basis.trim()||p.basis.trim().length>500||/\p{Cc}/u.test(p.basis))return bad('Give a review reason in 1 to 500 characters.');
  if(matching||splitting){
    if(!hash(p.carrierSha256)||!hash(p.contractorSha256)||!validWorksheetKey(p.carrierKey)||matching&&!validWorksheetKey(p.contractorKey))
      return bad('Choose one line from each estimate version.');
  }else if(p.action!=='withdraw'||typeof p.matchId!=='string'||!uuidPattern.test(p.matchId))return bad('Choose a reviewed match to withdraw.');
  if(splitting){
    if(!Array.isArray(p.allocations)||!p.allocations.length||p.allocations.length>200)return bad('Choose 1 to 200 contractor portions.');
    const keys=new Set<string>();
    const allocations=p.allocations.map((a:V)=>{
      exact(a,['contractorKey','carrierCents','contractorCents']);
      if(!validWorksheetKey(a.contractorKey)||keys.has(a.contractorKey)||
        ![a.carrierCents,a.contractorCents].every(x=>typeof x==='string'&&/^[1-9]\d{0,14}$/.test(x)))
        return bad('Choose distinct contractor lines and enter positive whole cents for each portion of both sources.');
      keys.add(a.contractorKey);
      return {contractorKey:a.contractorKey,carrierCents:a.carrierCents,contractorCents:a.contractorCents};
    }).sort((a:V,b:V)=>a.contractorKey<b.contractorKey?-1:1);
    return {...p,allocations,basis:p.basis.trim()};
  }
  return {...p,basis:p.basis.trim(),...(matching?{}:{matchId:p.matchId.toLowerCase()})};
}
async function pair(c:PoolClient,claim:string,carrierRevision?:number,contractorRevision?:number){
  const a=await estimateSource(c,claim,'carrier_estimate',carrierRevision),b=await estimateSource(c,claim,'contractor_scope',contractorRevision);
  const rows=a&&b?comparisonLines(a.lines,b.lines):[];
  return {carrier:sourceReference(a),contractor:sourceReference(b),carrierCandidates:rows.filter(r=>r.status==='carrier_only').map(r=>({key:r.code,line:r.carrier!})),
    contractorCandidates:rows.filter(r=>r.status==='contractor_only').map(r=>({key:r.code,line:r.contractor!}))};
}
type Pair=Awaited<ReturnType<typeof pair>>;
type Ledger={revision:number;sha256:string|null;matches:Map<string,V>;events:V[]};
const empty=():Ledger=>({revision:0,sha256:null,matches:new Map(),events:[]});
function samePair(m:V,p:Pair){return m.carrierSource.sha256===p.carrier?.sha256&&m.contractorSource.sha256===p.contractor?.sha256;}
function active(ledger:Ledger,p:Pair){return [...ledger.matches.values()].filter(m=>!m.withdrawal&&samePair(m,p));}
function capacities(ledger:Ledger,p:Pair){
  const carriers=new Map<string,bigint>(),contractors=new Map<string,bigint>();
  function add(map:Map<string,bigint>,key:string,cents:string){map.set(key,(map.get(key)??0n)+BigInt(cents));}
  for(const m of active(ledger,p)){
    if(m.allocations){
      add(carriers,m.carrier.key,m.carrierTotalCents);
      for(const a of m.allocations)add(contractors,a.contractor.key,a.contractorCents);
    }else{
      add(carriers,m.carrier.key,m.carrier.line.amountCents);add(contractors,m.contractor.key,m.contractor.line.amountCents);
    }
  }
  const decorate=(rows:Pair['carrierCandidates'],used:Map<string,bigint>)=>rows.map(i=>{
    const spent=used.get(i.key)??0n,left=BigInt(i.line.amountCents)-spent;
    if(left<0n)return corrupt();
    return {...i,usedCents:String(spent),remainingCents:String(left)};
  });
  return {carrierCandidates:decorate(p.carrierCandidates,carriers),contractorCandidates:decorate(p.contractorCandidates,contractors),
    whole:{carrierCandidates:p.carrierCandidates.filter(i=>!carriers.has(i.key)),contractorCandidates:p.contractorCandidates.filter(i=>!contractors.has(i.key))}};
}
function facts(command:V,p:Pair,ledger:Ledger){
  if(command.action==='withdraw'){
    const match=ledger.matches.get(command.matchId);
    if(!match||match.withdrawal)return conflict('The selected reviewed match is missing or already withdrawn.');
    return {carrierSource:match.carrierSource,contractorSource:match.contractorSource,matchId:command.matchId};
  }
  if(!p.carrier||!p.contractor||p.carrier.sha256!==command.carrierSha256||p.contractor.sha256!==command.contractorSha256)
    return conflict('The source estimates changed. Review the current lines before matching.');
  const position=capacities(ledger,p);
  if(command.action==='split'){
    const row=position.carrierCandidates.find(i=>i.key===command.carrierKey);
    if(!row)return conflict('Choose an unmatched carrier line from the current editions.');
    let carrierTotal=0n,contractorTotal=0n;
    const allocations=command.allocations.map((part:V)=>{
      const side=position.contractorCandidates.find(i=>i.key===part.contractorKey);
      if(!side||BigInt(part.contractorCents)>BigInt(side.remainingCents))return conflict('A contractor portion exceeds its available source amount.');
      carrierTotal+=BigInt(part.carrierCents);contractorTotal+=BigInt(part.contractorCents);
      return {contractor:{key:side.key,line:side.line},carrierCents:part.carrierCents,contractorCents:part.contractorCents};
    });
    if(carrierTotal>BigInt(row.remainingCents))return conflict('The carrier portions exceed the available carrier source amount.');
    return {carrierSource:p.carrier,contractorSource:p.contractor,carrier:{key:row.key,line:row.line},allocations,
      carrierTotalCents:String(carrierTotal),contractorTotalCents:String(contractorTotal),differenceCents:String(contractorTotal-carrierTotal)};
  }
  const candidates=position.whole,carrier=candidates.carrierCandidates.find(i=>i.key===command.carrierKey),
    contractor=candidates.contractorCandidates.find(i=>i.key===command.contractorKey);
  if(!carrier||!contractor||carrier.line.code===contractor.line.code)return conflict('Choose available lines with different source codes, one from each side.');
  return {carrierSource:p.carrier,contractorSource:p.contractor,carrier,contractor,
    differenceCents:String(BigInt(contractor.line.amountCents)-BigInt(carrier.line.amountCents))};
}
function remember(ledger:Ledger,e:V){
  if(e.action!=='withdraw'){
    ledger.matches.set(e.id,{id:e.id,revision:e.revision,sha256:e.sha256,carrierSource:e.carrierSource,contractorSource:e.contractorSource,
      carrier:e.carrier,...(e.action==='split'?{allocations:e.allocations,carrierTotalCents:e.carrierTotalCents,contractorTotalCents:e.contractorTotalCents}:{contractor:e.contractor}),
      basis:e.basis,reviewedBy:e.actor,reviewedAt:e.createdAt,differenceCents:e.differenceCents,withdrawal:null});
  }else{
    const m=ledger.matches.get(e.matchId);
    if(!m||m.withdrawal)return corrupt();
    m.withdrawal={id:e.id,revision:e.revision,sha256:e.sha256,basis:e.basis,actor:e.actor,createdAt:e.createdAt};
  }
  ledger.revision=e.revision;ledger.sha256=e.sha256;
}
async function loadLedger(c:PoolClient,claim:V){
  const ledger=empty(),cache=new Map<string,Pair>();
  for(;;){
    const {rows}=await c.query('SELECT * FROM '+table+' WHERE claim_id=$1 AND revision>$2 ORDER BY revision LIMIT 200',[claim.id,ledger.revision]);
    for(const r of rows){
      const e=r.event;
      if(!e||e.id!==r.id||e.claimId!==claim.id||e.branchId!==claim.branchId||e.jobId!==claim.jobId||e.branchId!==r.branch_id||e.jobId!==r.job_id||
        e.action!==r.action||e.actor!==r.actor||e.matchId!==r.match_id||e.revision!==ledger.revision+1||e.revision!==r.revision||
        e.previousSha256!==ledger.sha256||e.previousSha256!==r.previous_sha256||proposalHash(e)!==r.event_sha256||
        e.carrierSource?.revision!==r.carrier_revision||e.carrierSource?.sha256!==r.carrier_sha256||
        e.contractorSource?.revision!==r.contractor_revision||e.contractorSource?.sha256!==r.contractor_sha256)return corrupt();
      const key=r.carrier_sha256+':'+r.contractor_sha256;
      let p=cache.get(key);
      if(!p){p=await pair(c,claim.id,r.carrier_revision,r.contractor_revision);cache.set(key,p);}
      try{
        const cmd=parse({action:e.action,basis:e.basis,expectedRevision:ledger.revision,expectedSha256:ledger.sha256,
          ...(e.action!=='withdraw'?{carrierSha256:r.carrier_sha256,contractorSha256:r.contractor_sha256,carrierKey:e.carrier.key,
            ...(e.action==='split'?{allocations:e.allocations.map((a:V)=>({contractorKey:a.contractor.key,carrierCents:a.carrierCents,contractorCents:a.contractorCents}))}:{contractorKey:e.contractor.key})}:{matchId:e.matchId})});
        const detail=facts(cmd,p,ledger);
        for(const [name,value] of Object.entries(detail))if(!same(value,e[name]))return corrupt();
        if(cmd.basis!==e.basis||!same(e.carrierSource,p.carrier)||!same(e.contractorSource,p.contractor)||
          proposalHash({claimId:claim.id,...cmd})!==r.request_sha256)return corrupt();
      }catch{return corrupt();}
      const event={...e,sha256:r.event_sha256};remember(ledger,event);
      ledger.events.push({event,requestKey:r.request_key,requestSha256:r.request_sha256});
    }
    if(rows.length<200)return ledger;
  }
}
function matchView(m:V,p:Pair):V{return {...m,status:m.withdrawal?'withdrawn':samePair(m,p)?'active':'stale'};}
export async function scopeMatchManifest(c:PoolClient,claims:V[]){
  const result:V[]=[];
  const ids=(await c.query('SELECT DISTINCT claim_id FROM '+table+' WHERE claim_id=ANY($1::uuid[])',[claims.map(claim=>claim.id)])).rows;
  const present=new Set(ids.map(r=>r.claim_id));
  for(const claim of claims)if(present.has(claim.id)){
    for(const record of (await loadLedger(c,claim)).events)result.push(record);
  }
  return result;
}
export function registerScopeMatches(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const path='/v1/claims/:id/scope-matches',opts={preHandler:guard};
  for(const splits of [false,true])for(const history of [false,true])app.get(path+(splits?'/splits':'')+(history?'/history':''),opts,async(request,reply)=>{
    const id=claimId(request),ctx=context(request),q=request.query as V;exact(q,history?['beforeRevision']:[],[]);
    if(q.beforeRevision!==undefined&&(typeof q.beforeRevision!=='string'||!/^[1-9]\d{0,9}$/.test(q.beforeRevision)||Number(q.beforeRevision)>2147483647))return bad('Invalid match history cursor.');
    const result=await withScope(pool,ctx,async c=>{
      const now=await claimMember(c,ctx,'claims:read',false),{r}=await scopedClaim(c,now,id,'claims:read',false);await claimRetained(c,r);
      const ledger=await loadLedger(c,r),p=await pair(c,id);
      if(history){
        const all=[...ledger.matches.values()].reverse().filter(m=>!!m.allocations===splits&&(!q.beforeRevision||m.revision<Number(q.beforeRevision)));
        const items=all.slice(0,25).map(m=>matchView(m,p));
        return {items,nextBeforeRevision:all.length>25?items.at(-1)!.revision:null};
      }
      const {carrierCandidates,contractorCandidates,whole}=capacities(ledger,p);
      const current=active(ledger,p).filter(m=>!!m.allocations===splits).map(m=>matchView(m,p));
      return {revision:ledger.revision,sha256:ledger.sha256,carrier:p.carrier,contractor:p.contractor,
        ...(splits?{carrierCandidates,contractorCandidates,splits:current}:{...whole,matches:current})};
    },true);
    return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.post(path,opts,async(request,reply)=>{
    const id=claimId(request),ctx=context(request),key=request.headers['idempotency-key'];exact(request.query as V,[]);
    if(typeof key!=='string'||!/^[\x21-\x7e]{1,180}$/.test(key))return bad('A valid Idempotency-Key is required.');
    const cmd=parse(request.body as V),digest=proposalHash({claimId:id,...cmd});
    const result=await withScope(pool,ctx,async c=>{
      const now=await claimMember(c,ctx,'claims:write');
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',ctx.tenantId,ctx.entityId])]);
      const {r,job}=await scopedClaim(c,now,id,'claims:write');await claimRetained(c,r);
      const ledger=await loadLedger(c,r);
      const retry=(await c.query('SELECT claim_id,revision,request_sha256 FROM '+table+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
      if(retry){
        if(retry.claim_id!==id||retry.request_sha256!==digest)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'This key belongs to another scope reconciliation.');
        return {event:ledger.events[retry.revision-1]!.event,replayed:true};
      }
      if(job.state==='archived')return conflict('Archived jobs cannot accept scope matches.');
      if(cmd.expectedRevision!==ledger.revision||cmd.expectedSha256!==ledger.sha256)return conflict('The reconciliation changed. Refresh before saving.');
      const p=await pair(c,id),detail=facts(cmd,p,ledger),eventId=randomUUID(),revision=ledger.revision+1;
      const e={action:cmd.action,id:eventId,claimId:id,jobId:job.id,branchId:job.branchId,revision,previousSha256:ledger.sha256,
        ...detail,matchId:cmd.action==='withdraw'?cmd.matchId:eventId,basis:cmd.basis,actor:now.subject,createdAt:new Date().toISOString()};
      const sha256=proposalHash(e);
      await c.query(`INSERT INTO ${table} (tenant_id,entity_id,claim_id,job_id,branch_id,id,revision,previous_revision,previous_sha256,action,match_id,actor,
        carrier_revision,carrier_sha256,contractor_revision,contractor_sha256,event,event_sha256,request_key,request_sha256)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,
        [now.tenantId,now.entityId,id,job.id,job.branchId,eventId,revision,ledger.revision||null,ledger.sha256,e.action,e.matchId,now.subject,
          e.carrierSource.revision,e.carrierSource.sha256,e.contractorSource.revision,e.contractorSource.sha256,e,sha256,key,digest]);
      return {event:{...e,sha256},replayed:false};
    });
    return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
