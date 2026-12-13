import {collectionJobAccess,promiseTable} from '../claim-collections/collection-job-journal.js';
import {promiseHistory} from '../claim-collections/collection-promises.js';
import {fulfillmentView} from '../claim-collections/promise-fulfillment.js';
import {field,conflict,type Rule} from './model.js';
import {linePin,newLine,replaceLine,selectedLine,why} from './lines.js';
import {cashLine,chooseSource,sourceField,option,retainSource,type Sources} from './sources.js';
export const promises:Sources={kind:'promise',grants:['jobs:read','billing:read','cash:read','claim-collections:read','documents:read'],
 async ids(env,jobId,after,limit){return (await env.c.query('SELECT record_id FROM '+promiseTable+' WHERE job_id=$1 AND revision=1 AND ($2::uuid IS NULL OR record_id>$2) ORDER BY record_id LIMIT $3',[jobId,after,limit])).rows.map(r=>r.record_id);},
 async get(env,jobId,key){const {job}=await collectionJobAccess(env.c,env.ctx,jobId);const present=await env.c.query('SELECT 1 FROM '+promiseTable+' WHERE job_id=$1 AND record_id=$2 LIMIT 1',[jobId,key]);if(!present.rowCount)return null;
  const v=await promiseHistory(env.c,job,key),p=v.promise,remaining=fulfillmentView(p).remainingCents;
  if(p.status!=='active'||p.invoice.source.kind!=='roofus'||remaining==='0')return null;
  return option('promise',{id:key,versionId:v.events.at(-1)!.id,sha256:p.sha256,jobId,label:p.current.promisedBy+' · '+p.current.sourceReference,
   amountCents:remaining,date:p.current.expectedDate,invoiceId:p.invoice.source.invoiceId,invoiceVersionId:p.invoice.source.invoiceVersionId,payer:p.payer.payerRole});}};
export const actions:Rule[]=[{phase:'P9D',action:'retime_collection_promise',title:'Retime part of a customer receipt',sources:promises,readGrants:promises.grants,retained:retainSource('promise'),
 fields:[cashLine('line','Planned invoice receipt',['invoice']),sourceField('promise','Collection promise','promise'),field('reason','Timing note','textarea')],async execute(env,d){
  const line=selectedLine(env.plan,d.line,x=>x.sourceKind==='invoice'&&!x.promise),promise=await chooseSource(env,promises,d.promise);
  if(line.source.id!==promise.invoiceId||line.source.versionId!==promise.invoiceVersionId||env.plan!.lines.some((l:any)=>l.promise?.id===promise.id)||BigInt(promise.amountCents)>BigInt(line.amountCents)||line.payer&&line.payer!==promise.payer)
    return conflict('Select the matching invoice and an unallocated promise within the remaining planned receipt.');
  const remainder=BigInt(line.amountCents)-BigInt(promise.amountCents),changes=[newLine({...replaceLine(line,{}),parentLineId:line.id,promise:promise.pin,payer:promise.payer,date:promise.date,amountCents:promise.amountCents})];
  if(remainder)changes.push(replaceLine(line,{amountCents:String(remainder)}));
  return {data:{line:linePin(line),promise:promise.pin,reason:why(d.reason)},result:{changes,removeIds:remainder?[]:[line.id],sourceEvidence:promise}};}}];
