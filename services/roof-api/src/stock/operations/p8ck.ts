import {bad,type V} from '../../claims/amendment-base.js';
import {financeMember} from '../../finance/service.js';
import {conflict} from '../count-journal.js';
import {oneOf,pinnedOperation,unused} from './common.js';
import {date,field,operation,pin,reason,type Definition,type Env} from './journal.js';
import {access,assetEvents} from './p8ci.js';
import {classify} from './p8cj.js';
import {due} from './reservations.js';
import {cents,proportionalSlice} from './stock-value-math.js';
import {moneyReview} from './stock-value-position.js';
export const book='create_asset_book_schedule';
export const bookField=()=>operation('book','Asset book schedule',book,'scheduled');
export function periodEnd(start:string,offset:number){
  const d=new Date(start.slice(0,7)+'-01T12:00:00Z');d.setUTCMonth(d.getUTCMonth()+offset+1,0);return d.toISOString().slice(0,10);
}
export function calculateBook(b:V,cutoff:string,adjustments:V[]=[],disposal:V|null=null){
  const cost=BigInt(b.costCents),residual=BigInt(b.residualCents),shift=b.convention==='following_month'?1:0,months=b.months as number,rows=[];
  let carry=cost,depreciation=0n,impairment=0n,segmentBase=cost-residual,segmentStart=0;
  const end=disposal&&disposal.result.disposalDate<cutoff?disposal.result.disposalDate:cutoff;
  for(let i=0;i<months;i++){
    const day=periodEnd(b.inService,i+shift);if(day>end)break;
    const charge=proportionalSlice(segmentBase,BigInt(months-segmentStart),BigInt(i-segmentStart),1n);
    depreciation+=charge;carry-=charge;
    const applied=adjustments.filter(e=>e.result.effectiveDate===day);let reduction=0n;
    for(const a of applied)reduction+=BigInt(a.result.reductionCents);
    if(reduction>carry-residual)return conflict('The retained impairment exceeds the depreciable book balance.');
    if(reduction){impairment+=reduction;carry-=reduction;segmentBase=carry-residual;segmentStart=i+1;}
    rows.push({periodEnd:day,chargeCents:String(charge),accumulatedCents:String(depreciation),impairmentCents:String(reduction),carryingCents:String(carry),adjustments:applied.map(pin)});
  }
  return {costCents:String(cost),residualCents:String(residual),accumulatedCents:String(depreciation),impairmentCents:String(impairment),carryingCents:String(carry),rows,through:cutoff,
    disposal:disposal&&disposal.result.disposalDate<=cutoff?pin(disposal):null};
}
export async function bookPosition(env:Env,b:V,cutoff:string){
  const adjustments=await assetEvents(env,['approve_asset_impairment'],'bookId',b.recordId);
  const disposal=(await assetEvents(env,['record_asset_disposal'],'bookId',b.recordId)).at(-1)??null;
  const result=calculateBook(b.result,cutoff,adjustments,disposal);
  return result.disposal?{...result,derecognizedCents:result.carryingCents,carryingCents:'0'}:{...result,derecognizedCents:'0'};
}
export const actions:Definition[]=[{
  phase:'P8CK',action:book,title:'Create a book depreciation schedule',access,review:true,actionGrants:moneyReview,
  fields:[operation('classification','Capitalized asset',classify,'capitalized'),field('inService','In-service date','date'),field('residualCents','Residual value','money'),field('months','Useful life in months','integer'),
    {...field('convention','First monthly charge','select'),choices:['month_of_service','following_month']},field('evidence','Commissioning and book convention','textarea')],
  async execute(env,d){
    await financeMember(env.c,env.ctx,'finance:review',false);const a=await pinnedOperation(env,d.classification,classify,'capitalized'),day=date(d.inService),residual=cents(d.residualCents);
    if(!Number.isSafeInteger(d.months)||d.months<1||d.months>1200)return bad('Select a useful life from one through 1,200 months.');
    if(day<a.result.acquiredOn||residual>BigInt(a.result.costCents))return conflict('Service must follow acquisition and residual cannot exceed cost.');
    await unused(env,book,a.recordId);const convention=oneOf(d.convention,['month_of_service','following_month']),terms={acquisitionId:a.result.acquisitionId,equipmentId:a.result.equipmentId,tag:a.result.tag,sourceJobId:a.result.sourceJobId,
      costCents:a.result.costCents,inService:day,residualCents:String(residual),months:d.months,method:'straight_line',convention};
    const first=periodEnd(day,convention==='following_month'?1:0),sample=calculateBook(terms,first);
    return {status:'scheduled',data:{classification:pin(a),inService:day,residualCents:String(residual),months:d.months,convention,evidence:reason(d.evidence)},result:{identity:a.recordId,...terms,firstEligiblePeriod:first,
      firstChargeCents:sample.rows[0]!.chargeCents,summary:a.result.tag+' scheduled over '+d.months+' months starting '+first+'.'}};
  }
},{
  phase:'P8CK',action:'inspect_asset_book_schedule',title:'Review book depreciation through a date',access,actionGrants:moneyReview,fields:[bookField(),field('cutoff','Book projection through','date')],
  async execute(env,d){await financeMember(env.c,env.ctx,'finance:review',false);const b=await pinnedOperation(env,d.book,book,'scheduled'),cutoff=due(d.cutoff);
    if(cutoff<b.result.inService)return conflict('Choose a cutoff on or after in-service.');
    const r=await bookPosition(env,b,cutoff);return {status:'reviewed',data:{book:pin(b),cutoff},result:{...r,bookId:b.recordId,tag:b.result.tag,summary:'Book balance for '+b.result.tag+' through '+cutoff+'.'}};}
}];
