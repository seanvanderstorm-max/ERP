import {financeMember} from '../../finance/service.js';
import {conflict} from '../count-journal.js';
import {pinnedOperation,unused} from './common.js';
import {date,field,operation,pin,reason,type Definition,type Env} from './journal.js';
import {assetEvents} from './p8ci.js';
import {book,bookField,bookPosition,periodEnd} from './p8ck.js';
import {assetDocument,docsAccess} from './p8cl.js';
import {cents} from './stock-value-math.js';
import {moneyReview,moneyWrite} from './stock-value-position.js';
import type {V} from '../../claims/amendment-base.js';
export const proposal='propose_asset_impairment',accept='approve_asset_impairment';
export async function validate(env:Env,b:V,day:string,value:bigint){
  if((await assetEvents(env,['record_asset_disposal'],'bookId',b.recordId)).length)return conflict('This fixed asset is already disposed.');
  const r=await bookPosition(env,b,day),prior=await assetEvents(env,[accept],'bookId',b.recordId);
  if(prior.some(e=>e.result.effectiveDate>=day)||r.disposal||day!==periodEnd(day,0)||!r.rows.some(x=>x.periodEnd===day)||value<BigInt(r.residualCents)||value>=BigInt(r.carryingCents))
    return conflict('Use an eligible open month end after previous impairment, with support between residual and the prior carrying value.');
  return r;
}
export const actions:Definition[]=[{
  phase:'P8CM',action:proposal,title:'Propose a supported asset impairment',access:docsAccess,actionGrants:moneyWrite,fields:[bookField(),field('effectiveDate','Effective month end','date'),
    field('supportedCents','Externally supported carrying amount','money'),field('document','Impairment support document','asset_document'),field('reason','Impairment basis','textarea')],
  async execute(env,d){await financeMember(env.c,env.ctx,'finance:write',false);const b=await pinnedOperation(env,d.book,book,'scheduled'),day=date(d.effectiveDate),amount=cents(d.supportedCents),r=await validate(env,b,day,amount);
    const doc=await assetDocument(env,b.result.sourceJobId,d.document);return {status:'proposed',data:{book:pin(b),effectiveDate:day,supportedCents:String(amount),document:doc,reason:reason(d.reason)},result:{bookId:b.recordId,
      equipmentId:b.result.equipmentId,sourceJobId:b.result.sourceJobId,effectiveDate:day,priorCarryingCents:r.carryingCents,supportedCents:String(amount),reductionCents:String(BigInt(r.carryingCents)-amount),
      summary:'Proposed an impairment for '+b.result.tag+' at '+day+'.'}};}
},{
  phase:'P8CM',action:accept,title:'Approve a supported asset impairment',access:docsAccess,actionGrants:moneyReview,review:true,fields:[operation('proposal','Proposed asset impairment',proposal,'proposed'),field('reason','Independent assessment','textarea')],
  async execute(env,d){await financeMember(env.c,env.ctx,'finance:review',false);const p=await pinnedOperation(env,d.proposal,proposal,'proposed'),b=await pinnedOperation(env,p.data.book,book,'scheduled');
    if(p.actor===env.ctx.subject)return conflict('A different controller must approve the supported impairment.');
    const {documentId,versionId,sha256}=p.data.document;await assetDocument(env,b.result.sourceJobId,{documentId,versionId,sha256});
    const r=await validate(env,b,p.result.effectiveDate,BigInt(p.result.supportedCents));if(r.carryingCents!==p.result.priorCarryingCents)return conflict('The prior carrying amount changed. Prepare a new impairment.');
    await unused(env,accept,p.recordId);return {status:'approved',data:{proposal:pin(p),book:pin(b),reason:reason(d.reason)},result:{...p.result,identity:p.recordId,summary:'Approved a carrying-value reduction for '+b.result.tag+' at '+p.result.effectiveDate+'.'}};}
}];
