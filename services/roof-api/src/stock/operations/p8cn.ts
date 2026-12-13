import {financeMember} from '../../finance/service.js';
import {conflict} from '../count-journal.js';
import {oneOf,pinnedOperation,unused} from './common.js';
import {date,field,operation,pin,reason,type Definition} from './journal.js';
import {assetField,sourceEquipment} from './p8bp.js';
import {booking,related} from './p8bt.js';
import {assetEvents} from './p8ci.js';
import {book,bookField,bookPosition} from './p8ck.js';
import {assetDocument,docsAccess} from './p8cl.js';
import {cents} from './stock-value-math.js';
import {moneyReview} from './stock-value-position.js';
export const dispose='record_asset_disposal';
export const actions:Definition[]=[{
  phase:'P8CN',action:dispose,title:'Record sale or retirement of a fixed asset',access:docsAccess,review:true,actionGrants:moneyReview,fields:[bookField(),assetField(),
    {...field('method','Disposal method','select'),choices:['sale','retirement']},field('disposalDate','Disposal date','date'),field('proceedsCents','Supported net proceeds','money'),
    field('document','Sale or retirement document','asset_document'),field('reason','Disposal terms and authorization','textarea')],
  async execute(env,d){
    await financeMember(env.c,env.ctx,'finance:review',false);const b=await pinnedOperation(env,d.book,book,'scheduled'),a=await sourceEquipment(env,d.equipment),day=date(d.disposalDate),
      method=oneOf(d.method,['sale','retirement']),proceeds=cents(d.proceedsCents);
    if(a.recordId!==b.result.equipmentId||a.result.asset.custody!=='yard'||day<a.result.asset.at.slice(0,10)||day<b.result.inService)
      return conflict('Select this book’s equipment in company custody and a disposal date after service and the last custody event.');
    if(method==='retirement'&&proceeds!==0n)return conflict('Record zero proceeds for a retirement, or choose a supported sale.');
    if((await related(env,booking,a.recordId)).some(r=>['requested','approved'].includes(r.status)&&r.result.end>day+'T00:00:00.000Z'))
      return conflict('Resolve overlapping or future equipment bookings before its disposal.');
    if((await assetEvents(env,['approve_asset_impairment'],'bookId',b.recordId)).some(e=>e.result.effectiveDate>day))return conflict('The disposal cannot precede a recorded impairment.');
    await unused(env,dispose,b.recordId);const state=await bookPosition(env,b,day),doc=await assetDocument(env,b.result.sourceJobId,d.document);
    return {status:'disposed',data:{book:pin(b),equipment:pin(a),method,disposalDate:day,proceedsCents:String(proceeds),document:doc,reason:reason(d.reason)},result:{identity:b.recordId,bookId:b.recordId,
      equipmentId:a.recordId,tag:a.result.asset.tag,sourceJobId:b.result.sourceJobId,method,disposalDate:day,proceedsCents:String(proceeds),costCents:state.costCents,accumulatedCents:state.accumulatedCents,
      impairmentCents:state.impairmentCents,carryingCents:state.carryingCents,gainLossCents:String(proceeds-BigInt(state.carryingCents)),summary:'Recorded '+method+' of '+a.result.asset.tag+' on '+day+'.'}};
  }
}];
