import {conflict,stockTextKey} from '../count-journal.js';
import {decimal,scaled} from './balance.js';
import {pinnedOperation} from './common.js';
import {operation,pin,field,reference,type Definition} from './journal.js';
import {planAccess} from './p8as.js';
export const actions:Definition[]=[{
  phase:'P8AU',action:'size_supplier_pack_proposal',title:'Round replenishment to supplier packs',access:planAccess,fields:[operation('suggestion','Net replenishment suggestion','suggest_stock_replenishment','suggested'),
    operation('conversion','Approved pack conversion','propose_unit_conversion','approved'),field('evidence','Supplier pack reference','text')],
  async execute(env,d){
    const s=await pinnedOperation(env,d.suggestion,'suggest_stock_replenishment','suggested'),c=await pinnedOperation(env,d.conversion,'propose_unit_conversion','approved');
    if(stockTextKey(s.result.stock.itemCode)!==stockTextKey(c.result.itemCode)||stockTextKey(s.result.baseUnit)!==stockTextKey(c.result.baseUnit))return conflict('Choose an approved supplier pack for the suggested SKU and base unit.');
    const q=scaled(s.result.requiredQuantity),size=scaled(c.result.basePerUnit),packs=(q+size-1n)/size,total=packs*size;
    return {stockId:s.stockId,status:'sized',data:{suggestion:pin(s),conversion:pin(c),evidence:reference(d.evidence)},result:{requiredQuantity:s.result.requiredQuantity,packs:String(packs),packUnit:c.result.fromUnit,
      unitsPerPack:c.result.basePerUnit,proposedQuantity:decimal(total),overage:decimal(total-q),baseUnit:s.result.baseUnit,
      summary:String(packs)+' '+c.result.fromUnit+' supply '+decimal(total)+' '+s.result.baseUnit+' including '+decimal(total-q)+' above requirement.'}};
  }
}];
