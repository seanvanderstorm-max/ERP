import {conflict} from '../count-journal.js';
import {field,operation,pin,reference,amount,type Definition} from './journal.js';
import {pinnedOperation,unused} from './common.js';
import {financialRead,moneyReview,approvedClass,positionForEntry} from './stock-value-position.js';
import {cents,stockUnits} from './stock-value-math.js';

export const actions:Definition[]=[{phase:'P8BA',action:'value_opening_stock',title:'Value an opening stock balance',review:true,access:financialRead,actionGrants:moneyReview,
  fields:[operation('opening','Opening stock','establish_opening_stock','opened'),operation('classification','SKU cost class','classify_stock_sku','classified'),
    field('supportedQuantity','Supported owned quantity','decimal'),field('amountCents','Opening stock value (USD)','money'),field('evidence','Opening valuation reference','text')],
  async execute(env,d){
    const opening=await pinnedOperation(env,d.opening,'establish_opening_stock','opened'),s=opening.result;
    const classification=await approvedClass(env,d.classification,s.stock.itemCode,s.effectiveDate);
    if(!opening.stockId)return conflict('The opening stock record is missing its stock identity.');
    const quantity=amount(d.supportedQuantity),value=cents(d.amountCents);
    if(quantity!==s.quantities.companyOwned||stockUnits(quantity)===0n&&value!==0n)return conflict('The supported value must cover the exact company-owned opening quantity.');
    await unused(env,'value_opening_stock',opening.stockId);
    const position=await positionForEntry(env,opening.stockId,s.effectiveDate);
    if(position.lastDay)return conflict('The opening must be the first valued stock entry.');
    const valueEffect={stockId:opening.stockId,day:s.effectiveDate,unit:s.stock.unit,quantityChange:quantity,amountChangeCents:String(value)};
    return {stockId:opening.stockId,status:'valued',data:{opening:pin(opening),classification:pin(classification),supportedQuantity:quantity,amountCents:String(value),evidence:reference(d.evidence)},
      result:{identity:opening.stockId,valueEffect,sourceQuantities:{[opening.recordId]:String(stockUnits(quantity))},ownedQuantity:quantity,baseUnit:s.stock.unit,stockValueCents:String(value),summary:'Opening value recorded for '+quantity+' '+s.stock.unit+' of '+s.stock.itemCode+'.'}};
  }}];
