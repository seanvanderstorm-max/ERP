import {proposalHash} from '../../proposals/presentation.js';
import {bad} from '../../claims/amendment-base.js';
import {exact} from '../../estimates/calculation.js';
import {conflict} from '../count-journal.js';
import {field,pin,reference,type Definition} from './journal.js';
import {pinnedOperation,unused} from './common.js';
import {lineAccess,payableLine} from './stock-payable-source.js';
import {moneyReview,receivedSource,type ValueEffect} from './stock-value-position.js';
import {stockUnits,weightedSplit} from './stock-value-math.js';
import {apportioned} from './stock-movement-value.js';

export const actions:Definition[]=[{phase:'P8BD',action:'allocate_stock_freight',title:'Allocate landed freight to receipts',review:true,access:lineAccess,actionGrants:moneyReview,
  fields:[field('billLine','Source freight line','payable-bill'),field('lines','Receipt allocation lines','weighted-receipts'),field('evidence','Weight basis and evidence','textarea')],
  async execute(env,d){
    if(!Array.isArray(d.lines)||d.lines.length<1||d.lines.length>1000)return bad('Choose between one and 1,000 receipt lines for this charge.');
    const bill=await payableLine(env,d.billLine,'bill'),freight=BigInt(bill.line.freightCents);
    if(freight<=0n)return conflict('Choose a bill line with a positive freight component.');
    const identity=proposalHash(['freight',bill.pin.recordId,bill.pin.allocationId,bill.pin.lineKey]);
    await unused(env,'allocate_stock_freight',identity);
    const sources=[];
    for(const row of d.lines){
      exact(row,['receipt','weight']);
      const receipt=await pinnedOperation(env,row.receipt,'value_provisional_receipt','provisional');
      const admission=await receivedSource(env,receipt.data.receipt);
      if(admission.result.jobId!==bill.jobId||admission.result.effectiveDate>bill.date)return conflict('Choose receipts for the freight source job through the charge date.');
      const weight=stockUnits(row.weight);
      if(weight<=0n)return bad('Each freight weight must be positive.');
      sources.push({receipt,weight,entered:row.weight});
    }
    const shares=weightedSplit(freight,sources.map(s=>({key:s.receipt.recordId,weight:s.weight})));
    const rows=[],effects:Record<string,ValueEffect>={};let held=0n;
    for(const {receipt,entered} of sources){
      const stockId=receipt.stockId,amount=BigInt(shares[receipt.recordId]!),original=stockUnits(receipt.result.baseQuantity);
      const {held:inventory,effects:heldEffects,parts}=await apportioned(env,receipt.data.receipt.recordId,stockId,receipt.result.baseUnit,bill.date,amount,original);
      held+=inventory;
      for(const [id,e] of Object.entries(heldEffects)){
        const prior=effects[id];effects[id]={...e,amountChangeCents:String(BigInt(prior?.amountChangeCents??'0')+BigInt(e.amountChangeCents))};
      }
      rows.push({receipt:pin(receipt),weight:entered,allocatedCents:String(amount),inventoryCents:String(inventory),inventoryByPool:parts,issuedCents:String(amount-inventory)});
    }
    return {status:'allocated',data:{billLine:bill.pin,lines:rows.map(r=>({receipt:r.receipt,weight:r.weight})),evidence:reference(d.evidence)},
      result:{identity,chargeCents:String(freight),inventoryChangeCents:String(held),issuedCostChangeCents:String(freight-held),
        sourceQuantities:{},valueEffects:effects,allocations:rows,summary:'Allocated the full supplier freight component over '+rows.length+' reviewed receipt lines.'}};
  }}];
