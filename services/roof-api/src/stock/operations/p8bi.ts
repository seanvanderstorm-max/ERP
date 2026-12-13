import {conflict} from '../count-journal.js';
import {proposalHash} from '../../proposals/presentation.js';
import {field,operation,pin,reference,type Definition} from './journal.js';
import {pinnedOperation,unused} from './common.js';
import {decimal} from './balance.js';
import {lineAccess} from './stock-payable-source.js';
import {moneyReview} from './stock-value-position.js';
import {netLayer,valuationTrail} from './stock-movement-value.js';
import {stockUnits,weightedSplit} from './stock-value-math.js';

const action='attribute_late_landed_cost';
export const actions:Definition[]=[{phase:'P8BI',action,title:'Trace late freight to held stock and issued jobs',review:true,access:lineAccess,actionGrants:moneyReview,
  fields:[operation('freight','Allocated supplier freight','allocate_stock_freight','allocated'),operation('receipt','Valued receipt','value_provisional_receipt','provisional'),
    field('review','Attribution evidence','textarea')],
  async execute(env,d){
    const freight=await pinnedOperation(env,d.freight,'allocate_stock_freight','allocated'),receipt=await pinnedOperation(env,d.receipt,'value_provisional_receipt','provisional');
    const row=freight.result.allocations.find((r:{receipt:{recordId:string}})=>r.receipt.recordId===receipt.recordId);
    if(!row)return conflict('This supplier freight allocation does not include the selected receipt.');
    const identity=proposalHash([freight.recordId,receipt.recordId]);await unused(env,action,identity);
    const source=receipt.data.receipt.recordId,jobs=new Map<string,{jobId:string;costCode:string;units:bigint;sources:ReturnType<typeof pin>[]}>();
    let held=0n,found=false;
    for(const e of await valuationTrail(env,source,receipt.recordId)){
      if(e.recordId===freight.recordId){found=true;break;}
      const qty=netLayer(e,source);
      held+=qty;
      if(!qty||!['value_moving_average_issue','value_unused_job_return'].includes(e.action))continue;
      const {jobId,costCode}=e.result,key=JSON.stringify([jobId,costCode]);
      const bucket=jobs.get(key)??{jobId,costCode,units:0n,sources:[] as ReturnType<typeof pin>[]};
      bucket.units-=qty;bucket.sources.push(pin(e));jobs.set(key,bucket);
    }
    const relieved=stockUnits(receipt.result.baseQuantity)-held,issued=[...jobs].reduce((n,[,j])=>n+j.units,0n),other=relieved-issued;
    if(!found||held<0n||other<0n||[...jobs.values()].some(j=>j.units<0n))return conflict('Reconcile the receipt quantities at the original freight allocation.');
    const weights=[...jobs].filter(([,j])=>j.units>0n).map(([key,j])=>({key,weight:j.units}));
    if(other>0n)weights.push({key:'other',weight:other});
    const disposition=BigInt(row.issuedCents);
    if(!weights.length&&disposition!==0n)return conflict('Freight relief has no supported quantity disposition.');
    const shares=weights.length?weightedSplit(disposition,weights):{};
    const allocations=[...jobs].filter(([,j])=>j.units>0n).map(([key,j])=>({jobId:j.jobId,costCode:j.costCode,quantity:decimal(j.units),amountCents:shares[key],sources:j.sources}));
    return {stockId:receipt.stockId,status:'attributed',data:{freight:pin(freight),receipt:pin(receipt),review:reference(d.review)},
      result:{identity,effectiveDate:freight.result.valueEffects[receipt.stockId].day,allocatedCents:row.allocatedCents,heldQuantity:decimal(held),inventoryCents:row.inventoryCents,
        issuedQuantity:decimal(issued),issuedCents:String(disposition-BigInt(shares.other??'0')),otherQuantity:decimal(other),otherDispositionCents:shares.other??'0',
        jobAllocations:allocations,summary:'Traced the original freight allocation to the units held and the jobs that had consumed stock at that point.'}};
  }}];
