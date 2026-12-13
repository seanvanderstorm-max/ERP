import {entryPeriod} from './stock-periods.js';
import {id,type V} from '../../claims/amendment-base.js';
import {conflict,stockTextKey} from '../count-journal.js';
import {history,table,notFound,type Env} from './journal.js';
import {pinnedOperation} from './common.js';
import {stockUnits,roundedRatio} from './stock-value-math.js';

export const financialRead=['finance:read','finance:entity'];
export const moneyReview=['finance:review'];
export const moneyWrite=['finance:write'];
export async function receivedSource(env:Env,value:V){
  const source=(await history(env.c,env.branchId,id(value?.recordId))).at(-1)?.event;
  if(!source)return notFound();
  if(!['receive_purchase_stock','receive_damaged_stock'].includes(source.operation))return conflict('Select a warehouse admission.');
  return pinnedOperation(env,value,source.operation,'received');
}
export async function approvedClass(env:Env,value:V,itemCode:string,day:string){
  const chosen=await pinnedOperation(env,value,'classify_stock_sku','classified');
  const key=stockTextKey(itemCode);
  const {rows}=await env.c.query('SELECT record_id FROM '+table+
    " WHERE branch_id=$1 AND operation='classify_stock_sku' AND revision=1 AND event#>>'{result,itemKey}'=$2 AND event#>>'{result,effectiveDate}'<=$3"+
    " ORDER BY event#>>'{result,effectiveDate}' DESC LIMIT 1",[env.branchId,key,day]);
  if(chosen.result.itemKey!==key||rows[0]?.record_id!==chosen.recordId||chosen.result.method!=='moving_average')
    return conflict('Select the cost classification effective for this item on the valuation date.');
  return chosen;
}
export type ValueEffect={stockId:string;day:string;unit:string;quantityChange:string;amountChangeCents:string};
export async function values(env:Env,stockId:string,through?:string){
  const {rows}=await env.c.query('SELECT record_id,revision FROM '+table+
    " WHERE branch_id=$1 AND ((stock_id=$2 AND event#>'{result,valueEffect}' IS NOT NULL) OR (event#>'{result,valueEffects}') ? $3) ORDER BY entry_sequence",
    [env.branchId,stockId,stockId]);
  let quantity=0n,value=0n,lastDay='';
  const layers=new Map<string,bigint>(),events:V[]=[];
  for(const row of rows){
    const event=(await history(env.c,env.branchId,row.record_id,row.revision)).at(-1)!.event;
    const effect=(event.result.valueEffects?.[stockId]??event.result.valueEffect) as ValueEffect;
    if(effect.stockId!==stockId||effect.day.length!==10)throw new Error('Inventory valuation source mismatch');
    if(through&&effect.day>through)continue;
    const negative=effect.quantityChange.startsWith('-'),absolute=stockUnits(effect.quantityChange.replace(/^-/,''));
    const change=negative?-absolute:absolute;quantity+=change;value+=BigInt(effect.amountChangeCents);
    let sum=0n;
    const layerChanges=event.result.sourceQuantitiesByStock?.[stockId]??event.result.sourceQuantities??{};
    for(const [source,delta] of Object.entries(layerChanges) as [string,string][]){
      const adjustment=BigInt(delta),left=(layers.get(source)??0n)+adjustment;
      if(left<0n)throw new Error('Inventory source quantity exhausted');
      layers.set(source,left);sum+=adjustment;
    }
    if(sum!==change)throw new Error('Inventory source shares do not match the value entry');
    events.push(event);
    if(lastDay<effect.day)lastDay=effect.day;
  }
  return {quantity,value,lastDay,layers,events};
}
export function releaseLayers(layers:Map<string,bigint>,take:bigint){
  if(take<=0n)return conflict('Choose a positive inventory quantity.');
  const relief:Record<string,string>={};let remaining=take;
  // Issuing an explicitly tracked source takes priority. For interchangeable pool stock
  // attribute relief in admission order while retaining the moving-average monetary basis.
  for(const [id,available] of layers){
    const used=available<remaining?available:remaining;
    if(used>0n){relief[id]=String(-used);remaining-=used;}
    if(remaining===0n)break;
  }
  if(remaining!==0n)return conflict('The selected stock lacks enough valued source quantity.');
  return relief;
}
export function issueLayers(layers:Map<string,bigint>,take:bigint,issue:V){
  const remaining=new Map(layers),relief:Record<string,string>={};let untraced=take;
  for(const link of issue.result.layerChanges??[]){
    if(link.stockId!==issue.stockId||!String(link.quantity).startsWith('-'))continue;
    const used=stockUnits(link.quantity.slice(1)),available=remaining.get(link.receiptId)??0n;
    if(used>available||used>untraced)return conflict('Value the original source stock before this issue.');
    relief[link.receiptId]=String(BigInt(relief[link.receiptId]??'0')-used);
    remaining.set(link.receiptId,available-used);untraced-=used;
  }
  if(untraced>0n)for(const [id,amount] of Object.entries(releaseLayers(remaining,untraced)))relief[id]=String(BigInt(relief[id]??'0')+BigInt(amount));
  return relief;
}
export async function positionForEntry(env:Env,stockId:string,day:string){
  await entryPeriod(env,stockId,day);
  const position=await values(env,stockId);
  if(position.lastDay>day)return conflict('A later valuation exists. Record a dated correction in the open period.');
  return position;
}
export async function carryingSlice(env:Env,stockId:string,day:string,quantity:string){
  const position=await positionForEntry(env,stockId,day),take=stockUnits(quantity);
  if(take<=0n||take>position.quantity||position.value<0n)return conflict('The selected quantity exceeds the valued stock available.');
  return take===position.quantity?position.value:roundedRatio(position.value*take,position.quantity);
}
