import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {bad,id,positive,sha,wording,type V} from '../claims/amendment-base.js';
import {requestKey} from '../claims/customer-amendments.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {quantity,quantityText} from '../material-receipts/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {conflict,countHistory,countIdentity,countWrite,missing,stockBranch,type CountReceipt} from './count-journal.js';

const table='roof_ops.stock_count_variance';
const corrupt=():never=>{throw new ApiError('STOCK_VARIANCE_INTEGRITY',503,'The saved variance explanation or its source counts could not be verified.');};
const buckets=['usable','damaged','quarantined','thirdParty'] as const;
const signed=(n:bigint)=>n<0n?'-'+quantityText(-n):quantityText(n);

export function deltas(from:V,to:V){
  const changes=Object.fromEntries(buckets.map(k=>[k,quantity(to.data[k])-quantity(from.data[k])])) as Record<typeof buckets[number],bigint>;
  const owned=changes.usable+changes.damaged+changes.quarantined;
  return {physical:signed(owned+changes.thirdParty),companyOwned:signed(owned),
    usable:signed(changes.usable),damaged:signed(changes.damaged),quarantined:signed(changes.quarantined),thirdParty:signed(changes.thirdParty)};
}

function pair(history:CountReceipt[],fromRevision:number,toRevision:number){
  const from=history[fromRevision-1]?.event,to=history[toRevision-1]?.event;
  if(!from||!to)return missing();
  if(from.status!=='accepted'||to.status!=='accepted')return conflict('Select two accepted count editions.');
  if(from.data.countDate>to.data.countDate||from.data.countDate===to.data.countDate&&from.revision>=to.revision)
    return conflict('Select the earlier physical count first. For counts on the same date, select the earlier edition first.');
  return {from,to};
}
const pins=(from:V,to:V)=>({fromRevision:from.revision,toRevision:to.revision,fromSha256:from.sha256,toSha256:to.sha256});

function explanation(row:V,from:V,to:V){
  if(row.stock_id!==from.stockId||row.stock_id!==to.stockId||row.branch_id!==from.branchId||row.branch_id!==to.branchId||
    row.key_sha256!==countIdentity(from.data)||from.revision!==row.from_revision||to.revision!==row.to_revision||
    from.sha256!==row.from_sha256||to.sha256!==row.to_sha256)return corrupt();
  const command={branchId:row.branch_id,stockId:row.stock_id,...pins(from,to),reason:row.reason};
  const result={id:row.id,...command,actor:row.actor,createdAt:row.created_at.toISOString(),financialEffect:'none'};
  if(proposalHash(command)!==row.request_sha256||proposalHash(result)!==row.explanation_sha256)return corrupt();
  return {...result,sha256:row.explanation_sha256};
}

function queryRevision(value:unknown){
  const n=Number(value);
  return typeof value==='string'&&String(n)===value&&positive(n)?n:bad('Choose a valid count edition.');
}
function body(value:V){
  exact(value,['fromRevision','toRevision','fromSha256','toSha256','reason']);
  if(!positive(value.fromRevision)||!positive(value.toRevision)||!sha(value.fromSha256)||!sha(value.toSha256))return bad('Choose two count editions and their checksums.');
  return {fromRevision:value.fromRevision,toRevision:value.toRevision,fromSha256:value.fromSha256,toSha256:value.toSha256,
    reason:wording(value.reason,1000,'an explanation of the quantity variance')};
}
function savedRow(c:PoolClient,branchId:string,stockId:string,from:number,to:number){
  return c.query('SELECT * FROM '+table+' WHERE branch_id=$1 AND stock_id=$2 AND from_revision=$3 AND to_revision=$4',[branchId,stockId,from,to]);
}
export function registerStockVariances(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const path='/v1/branches/:branchId/stock-counts/:stockId/variance',opts={preHandler:guard};
  app.get(path,opts,async(req,reply)=>{
    const p=req.params as V,q=req.query as V;
    exact(q,['fromRevision','toRevision']);
    const branchId=id(p.branchId),stockId=id(p.stockId),fromRevision=queryRevision(q.fromRevision),toRevision=queryRevision(q.toRevision);
    const result=await withScope(pool,context(req),async c=>{
      const current=await stockBranch(c,context(req),branchId);
      const history=await countHistory(c,branchId,stockId,Math.max(fromRevision,toRevision));
      const {from,to}=pair(history,fromRevision,toRevision);
      const saved=(await savedRow(c,branchId,stockId,fromRevision,toRevision)).rows[0];
      return {from,to,delta:deltas(from,to),explanation:saved?explanation(saved,from,to):null,
        canExplain:!saved&&current.grants.includes(countWrite),financialEffect:'none'};
    },true);
    return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.post(path,opts,async(req,reply)=>{
    const p=req.params as V,branchId=id(p.branchId),stockId=id(p.stockId),key=requestKey(req);
    exact(req.query as V,[]);
    const command={branchId,stockId,...body(req.body as V)},requestHash=proposalHash(command);
    const result=await withScope(pool,context(req),async c=>{
      const current=await stockBranch(c,context(req),branchId,countWrite);
      // Serialize retries by actor and competing submissions by count pair.
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['stock-variance',current.tenantId,current.entityId,current.subject,key])]);
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['stock-variance-pair',current.tenantId,current.entityId,stockId,command.fromRevision,command.toRevision])]);
      const {from,to}=pair(await countHistory(c,branchId,stockId,Math.max(command.fromRevision,command.toRevision)),command.fromRevision,command.toRevision);
      if(from.sha256!==command.fromSha256||to.sha256!==command.toSha256)return conflict('The checksums do not match the selected accepted editions.');
      const used=(await c.query('SELECT * FROM '+table+' WHERE actor=$1 AND request_key=$2',[current.subject,key])).rows[0];
      if(used){
        if(used.request_sha256!==requestHash)return conflict('This request key belongs to another variance explanation.');
        return {explanation:explanation(used,from,to),replayed:true};
      }
      if((await savedRow(c,branchId,stockId,from.revision,to.revision)).rowCount)return conflict('An explanation already exists for these two editions.');
      const entry={id:randomUUID(),...command,actor:current.subject,createdAt:new Date().toISOString(),financialEffect:'none'};
      const digest=proposalHash(entry);
      await c.query('INSERT INTO '+table+'(tenant_id,entity_id,branch_id,stock_id,id,key_sha256,from_revision,from_sha256,to_revision,to_sha256,'+
        'actor,created_at,reason,explanation_sha256,request_key,request_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)',
        [current.tenantId,current.entityId,branchId,stockId,entry.id,countIdentity(from.data),from.revision,from.sha256,to.revision,to.sha256,
          entry.actor,entry.createdAt,entry.reason,digest,key,requestHash]);
      return {explanation:{...entry,sha256:digest},replayed:false};
    });
    return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}

export async function stockVariancePreservation(c:PoolClient,counts:CountReceipt[]){
  if(!counts.length)return [];
  // These source histories already passed membership, branch visibility and hash-chain verification.
  const histories=new Map<string,CountReceipt[]>();
  for(const receipt of counts){
    const key=receipt.event.stockId;
    if(!histories.has(key))histories.set(key,[]);
    histories.get(key)!.push(receipt);
  }
  const {rows}=await c.query('SELECT * FROM '+table+' WHERE stock_id=ANY($1::uuid[]) ORDER BY branch_id,stock_id,from_revision,to_revision',[[...histories.keys()]]);
  return rows.map(row=>{
    try{
      const {from,to}=pair(histories.get(row.stock_id)!,row.from_revision,row.to_revision);
      return {explanation:explanation(row,from,to),requestKey:row.request_key,requestSha256:row.request_sha256};
    }catch{return corrupt();}
  });
}
