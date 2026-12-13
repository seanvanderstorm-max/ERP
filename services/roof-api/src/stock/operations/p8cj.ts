import {financeMember} from '../../finance/service.js';
import {proposalHash} from '../../proposals/presentation.js';
import {conflict,stockTextKey} from '../count-journal.js';
import {oneOf,pinnedOperation,unused} from './common.js';
import {date,field,operation,pin,reason,reference,type Definition} from './journal.js';
import {access,acquire,acquisitionField,assetEvents,packet} from './p8ci.js';
import {cents} from './stock-value-math.js';
import {moneyReview} from './stock-value-position.js';
export const classify='decide_asset_classification',policy='define_asset_capital_policy';
export const actions:Definition[]=[{
  phase:'P8CJ',action:policy,title:'Record an effective capitalization policy',access,actionGrants:moneyReview,review:true,fields:[field('reference','Company policy','text'),field('version','Policy version','text'),
    field('thresholdCents','Capitalization threshold','money'),field('effectiveDate','Policy effective date','date'),field('evidence','Approved policy source','textarea')],
  async execute(env,d){
    await financeMember(env.c,env.ctx,'finance:review',false);const ref=reference(d.reference),version=reference(d.version),threshold=cents(d.thresholdCents),day=date(d.effectiveDate);
    const key=stockTextKey(ref),identity=proposalHash([key,stockTextKey(version)]);await unused(env,policy,identity);
    const prior=await assetEvents(env,[policy],'policyKey',key);if(prior.some(e=>e.result.effectiveDate===day))return conflict('A policy edition already starts on this date.');
    return {status:'effective',data:{reference:ref,version,thresholdCents:String(threshold),effectiveDate:day,evidence:reason(d.evidence)},result:{identity,policyKey:key,reference:ref,version,thresholdCents:String(threshold),effectiveDate:day,
      summary:ref+' version '+version+' applies from '+day+'.'}};
  }
},{
  phase:'P8CJ',action:classify,title:'Decide capitalization or expense',access,actionGrants:moneyReview,review:true,fields:[acquisitionField(),operation('policy','Effective capitalization policy',policy,'effective'),
    {...field('decision','Controller decision','select'),choices:['capitalize','expense']},field('reason','Classification reason','textarea')],
  async execute(env,d){
    await financeMember(env.c,env.ctx,'finance:review',false);
    const a=await pinnedOperation(env,d.acquisition,acquire,'assembled'),p=await pinnedOperation(env,d.policy,policy,'effective'),source=await packet(env,a),chosen=oneOf(d.decision,['capitalize','expense']);
    if(a.actor===env.ctx.subject||(await assetEvents(env,['add_asset_acquisition_cost'],'acquisitionId',a.recordId)).some(e=>e.actor===env.ctx.subject))
      return conflict('A different controller must review the assembly and its eligible components.');
    const applicable=(await assetEvents(env,[policy],'policyKey',p.result.policyKey)).filter(e=>e.result.effectiveDate<=a.result.acquiredOn).sort((x,y)=>x.result.effectiveDate.localeCompare(y.result.effectiveDate)).at(-1);
    if(applicable?.sha256!==p.sha256)return conflict('Choose the policy edition effective on the acquisition date.');
    const expected=BigInt(source.costCents)>=BigInt(p.result.thresholdCents)?'capitalize':'expense';
    if(chosen!==expected)return conflict('The decision must match the supplied policy threshold.');
    await unused(env,classify,a.recordId);return {status:chosen==='capitalize'?'capitalized':'expensed',data:{acquisition:pin(a),policy:pin(p),decision:chosen,reason:reason(d.reason)},result:{identity:a.recordId,
      acquisitionId:a.recordId,equipmentId:a.result.equipmentId,tag:a.result.tag,acquiredOn:a.result.acquiredOn,sourceJobId:a.result.sourceJobId,...source,decision:chosen,thresholdCents:p.result.thresholdCents,policyVersion:p.result.version,
      summary:a.result.tag+' classified as '+(chosen==='capitalize'?'a capital asset':'expense')+' under '+p.result.reference+' '+p.result.version+'.'}};
  }
}];
