import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,headPin,id,sha,type V} from '../claims/amendment-base.js';
import {requestKey} from '../claims/customer-amendments.js';
import {sourceParagraph} from '../claim-collections/mortgage-draws.js';
import {withScope} from '../db/scope.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {workpaperConflict,workpaperCorrupt,workpaperMissing,workpaperRevision} from './contract-facts.js';
import {positionHistory,positionPin,positionTable,positionVisible,type PositionReceipt} from './contract-positions.js';
import {effectiveFrozenPosition} from './cutoff-closes.js';
import {costToCostEarnings} from './illustrative-wip.js';
import {accountingCutoff} from './policy-assignments.js';
import {signedJobAccess} from './signed-job-base.js';

export const rollforwardTable='roof_ops.wip_period_rollforward_event';
export const rollforwardPin=(e:V)=>({id:e.id,revision:e.revision,sha256:e.sha256,apiPath:'/v1/jobs/'+e.jobId+'/wip-workpaper/positions/'+e.cutoff+'/rollforward/revisions/'+e.revision});
function input(p:V):V{
  exact(p,['action','expectedRevision','expectedSha256','candidateSha256','reason']);const head=headPin(p);
  if(p.action!=='save_rollforward'||!sha(p.candidateSha256))return bad('Choose the dated rollforward with its exact accepted opening and closing.');
  return {action:p.action,...head,candidateSha256:p.candidateSha256,reason:sourceParagraph(p.reason,1000,'the period reconciliation basis')};
}
function figures(r:PositionReceipt){
  const e=r.event,v=e.candidate,earned=v.earned,m=r.proof.measure?.event.data;
  return {cutoff:e.cutoff,position:positionPin(e),method:v.method,...v.amounts,signedPriceCents:r.proof.price.event.data.closingCents,
    eligibleActualCents:m?.eligibleActualCents??null,eligibleForecastCents:m?.eligibleForecastCents??null,price:earned.price,forecast:earned.forecast,measurement:earned.measurement};
}
export function rollforwardCalculation(opening:V,closing:V){
  const change=(key:string)=>String(BigInt(closing[key])-BigInt(opening[key])),costChange=(key:string)=>opening[key]===null||closing[key]===null?null:change(key);
  const movements={signedPriceCents:change('signedPriceCents'),eligibleActualCents:costChange('eligibleActualCents'),eligibleForecastCents:costChange('eligibleForecastCents'),
    earnedCents:change('earnedCents'),grossBilledCents:change('grossBilledCents'),retainedIncludedCents:change('retainedIncludedCents')};
  let price=0n,actual=0n,forecast=0n;
  if(opening.method==='cost_to_cost'&&closing.method==='cost_to_cost'){
    const p1=BigInt(opening.signedPriceCents),p2=BigInt(closing.signedPriceCents),a1=BigInt(opening.eligibleActualCents),a2=BigInt(closing.eligibleActualCents),
      f1=BigInt(opening.eligibleForecastCents),f2=BigInt(closing.eligibleForecastCents);
    const start=costToCostEarnings(p1,a1,f1),repriced=costToCostEarnings(p2,a1,f1),newActual=costToCostEarnings(p2,a2,f1),newForecast=costToCostEarnings(p2,a2,f2);
    price=repriced-start;actual=newActual-repriced;forecast=newForecast-newActual;
  }
  const measurement=BigInt(movements.earnedCents)-price-actual-forecast,billing=-BigInt(movements.grossBilledCents),net=price+actual+forecast+measurement+billing;
  const raw={currency:'USD',kind:opening.position.sha256===closing.position.sha256?'opening_anchor':'period_movement',opening,closing,movements,
    effects:{priceEarnedCents:String(price),actualCostEarnedCents:String(actual),forecastEarnedCents:String(forecast),measurementAdjustmentCents:String(measurement),billingEffectCents:String(billing),netMovementCents:String(net)},
    tied:BigInt(opening.positionCents)+net===BigInt(closing.positionCents)};
  if(!raw.tied)return workpaperCorrupt();return {...raw,sha256:proposalHash(raw)};
}
export type RollforwardReceipt={event:V;opening:PositionReceipt;closing:PositionReceipt;requestKey:string;requestSha256:string};
export const rollforwardVisible=(now:RequestContext,r:{opening:PositionReceipt;closing:PositionReceipt})=>positionVisible(now,r.opening)&&positionVisible(now,r.closing);
async function accepted(c:PoolClient,job:V,cutoff:string,revision?:number){
  const h=await positionHistory(c,job,cutoff,revision);return revision?h.find(r=>r.event.revision===revision&&r.event.decision==='accept'):h.filter(r=>r.event.decision==='accept').at(-1);
}
export async function currentRollforward(c:PoolClient,now:RequestContext,job:V,cutoff:string){
  const closing=await accepted(c,job,cutoff);if(!closing)return null;
  const row=(await c.query('SELECT cutoff::text AS day FROM '+positionTable+" WHERE job_id=$1 AND cutoff<$2 AND event->>'decision'='accept' ORDER BY cutoff DESC,revision DESC LIMIT 1",[job.id,cutoff])).rows[0];
  const opening=row?(await effectiveFrozenPosition(c,job,row.day)??await accepted(c,job,row.day)):closing;if(!opening)return workpaperCorrupt();
  return rollforwardVisible(now,{opening,closing})?rollforwardCalculation(figures(opening),figures(closing)):null;
}
export async function rollforwardHistory(c:PoolClient,job:V,cutoff:string,through?:number){
  const {rows}=await c.query('SELECT *,cutoff::text AS day,opening_cutoff::text AS opening_day FROM '+rollforwardTable+' WHERE job_id=$1 AND cutoff=$2 AND ($3::int IS NULL OR revision<=$3) ORDER BY revision',[job.id,cutoff,through??null]);
  const results:RollforwardReceipt[]=[],positions=new Map<string,PositionReceipt>();
  async function read(day:string,rev:number,hash:string){
    let p=positions.get(hash);if(!p){p=await accepted(c,job,day,rev);if(!p||p.event.sha256!==hash)return workpaperCorrupt();positions.set(hash,p);}return p;
  }
  for(const r of rows){
    const e=r.event,last=results.at(-1)?.event;
    if(!e||e.id!==r.id||e.jobId!==job.id||r.job_id!==job.id||e.branchId!==job.branchId||r.branch_id!==job.branchId||e.customerId!==job.customerId||r.customer_id!==job.customerId||
      e.cutoff!==cutoff||r.day!==cutoff||e.revision!==r.revision||e.revision!==(last?.revision??0)+1||e.previousSha256!==r.previous_sha256||e.previousSha256!==(last?.sha256??null)||
      e.actor!==r.actor||e.financialEffect!=='none'||proposalHash(e)!==r.event_sha256||r.opening_day>cutoff)return workpaperCorrupt();
    const opening=await read(r.opening_day,r.opening_revision,r.opening_sha256),closing=await read(cutoff,r.position_revision,r.position_sha256);
    if(opening.event.cutoff===closing.event.cutoff&&opening.event.sha256!==closing.event.sha256)return workpaperCorrupt();
    const candidate=rollforwardCalculation(figures(opening),figures(closing));if(proposalHash(e.candidate)!==proposalHash(candidate))return workpaperCorrupt();
    const cmd=input({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,candidateSha256:candidate.sha256,reason:e.reason});
    if(proposalHash({jobId:job.id,cutoff,...cmd})!==r.request_sha256)return workpaperCorrupt();results.push({event:{...e,sha256:r.event_sha256},opening,closing,requestKey:r.request_key,requestSha256:r.request_sha256});
  }return results;
}
export async function rollforwardPreservation(c:PoolClient,now:RequestContext){
  if(!['jobs:read','contracts:read','finance:read'].every(g=>now.grants.includes(g)))return [];
  const list=(await c.query('SELECT DISTINCT x.job_id,x.cutoff::text AS day,j.branch_id,j.customer_id FROM '+rollforwardTable+' x JOIN roof_ops.job j ON (j.tenant_id,j.entity_id,j.id,j.branch_id,j.customer_id)=(x.tenant_id,x.entity_id,x.job_id,x.branch_id,x.customer_id) WHERE x.branch_id=ANY($1::uuid[]) ORDER BY job_id,day',[now.branchIds])).rows;
  const out:V[]=[];for(const j of list)for(const r of await rollforwardHistory(c,{id:j.job_id,branchId:j.branch_id,customerId:j.customer_id},j.day))
    out.push(rollforwardVisible(now,r)?{event:r.event,requestKey:r.requestKey,requestSha256:r.requestSha256}:{id:r.event.id,jobId:j.job_id,revision:r.event.revision,sha256:r.event.sha256,restricted:true});return out;
}
export function registerRollforwards(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const R='/v1/jobs/:jobId/wip-workpaper/positions/:cutoff/rollforward',opts={preHandler:guard};
  for(const suffix of ['','/revisions/:revision'])app.get(R+suffix,opts,async(req,reply)=>{
    const p=req.params as V,jobId=id(p.jobId),cutoff=accountingCutoff(p.cutoff),rev=p.revision===undefined?undefined:workpaperRevision(p.revision),ctx=context(req);exact(req.query as V,[]);
    const s=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId);requireGrant(now,'finance:read',job.branchId);
      const h=await rollforwardHistory(c,job,cutoff,rev),last=h.at(-1),hidden=!!last&&!rollforwardVisible(now,last);
      if(rev!==undefined){if(last?.event.revision!==rev)return workpaperMissing();return hidden?{event:null,restricted:true}:{event:last.event};}
      const candidate=await currentRollforward(c,now,job,cutoff),sourceCurrent=!!last&&!hidden&&candidate?.sha256===last.event.candidate.sha256;
      return {jobId,cutoff,revision:last?.event.revision??0,sha256:last?.event.sha256??null,latest:!hidden?last?.event??null:null,latestRestricted:hidden,candidate,sourceCurrent,
        canSave:!!candidate&&!sourceCurrent&&job.state!=='archived'&&now.grants.includes('finance:write'),financialEffect:'none'};
    },true);return reply.header('Cache-Control','private, no-store').send(s);
  });
  app.post(R,opts,async(req,reply)=>{
    exact(req.query as V,[]);const p=req.params as V,jobId=id(p.jobId),cutoff=accountingCutoff(p.cutoff),ctx=context(req),cmd=input(req.body as V),key=requestKey(req),hash=proposalHash({jobId,cutoff,...cmd});
    const s=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId,true);requireGrant(now,'finance:read',job.branchId);requireGrant(now,'finance:write',job.branchId);
      const h=await rollforwardHistory(c,job,cutoff),last=h.at(-1),old=(await c.query('SELECT id,request_sha256 FROM '+rollforwardTable+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
      if(old){if(old.request_sha256!==hash)return workpaperConflict('This key belongs to a different period rollforward.');const r=h.find(i=>i.event.id===old.id)??workpaperCorrupt();return rollforwardVisible(now,r)?{event:r.event,replayed:true}:{event:null,restricted:true,replayed:true};}
      const candidate=await currentRollforward(c,now,job,cutoff);
      if(!candidate||job.state==='archived'||cmd.expectedRevision!==(last?.event.revision??0)||cmd.expectedSha256!==(last?.event.sha256??null)||candidate.sha256!==cmd.candidateSha256||last?.event.candidate.sha256===candidate.sha256)
        return workpaperConflict('Refresh the dated accepted opening and closing positions before saving a changed rollforward.');
      const e={id:randomUUID(),jobId,branchId:job.branchId,customerId:job.customerId,cutoff,revision:cmd.expectedRevision+1,previousSha256:cmd.expectedSha256,actor:now.subject,
        createdAt:new Date().toISOString(),action:cmd.action,candidate,reason:cmd.reason,financialEffect:'none'},sha256=proposalHash(e);
      await c.query('INSERT INTO '+rollforwardTable+'(tenant_id,entity_id,branch_id,job_id,customer_id,cutoff,id,revision,previous_revision,previous_sha256,actor,opening_cutoff,opening_revision,opening_sha256,position_revision,position_sha256,event,event_sha256,request_key,request_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)',
        [now.tenantId,now.entityId,job.branchId,jobId,job.customerId,cutoff,e.id,e.revision,last?.event.revision??null,e.previousSha256,now.subject,candidate.opening.cutoff,candidate.opening.position.revision,
          candidate.opening.position.sha256,candidate.closing.position.revision,candidate.closing.position.sha256,e,sha256,key,hash]);return {event:{...e,sha256},replayed:false};
    });return reply.code(s.replayed?200:201).header('Cache-Control','private, no-store').send(s);
  });
}
