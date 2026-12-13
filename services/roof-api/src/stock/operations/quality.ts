import {wording,type V} from '../../claims/amendment-base.js';
import {proposalHash} from '../../proposals/presentation.js';
import {conflict,stockTextKey} from '../count-journal.js';
import {availability} from './availability.js';
import {change,decimal,effect,position,positiveAmount,scaled,stockEvents} from './balance.js';
import {pinnedOperation,unused} from './common.js';
import {date,field,operation,pin,reference,reason,type Definition,type Env} from './journal.js';
export async function lotPosition(env:Env,stockId:string,lotInput:string,day:string){
  const lot=stockTextKey(wording(lotInput,120,'the lot number or unknown'));
  const labels=await stockEvents(env,stockId,['allocate_stock_lot'],day),stock=await position(env,stockId,day);
  if(!stock.quantities)return conflict('Establish stock first.');
  const known=labels.filter(e=>stockTextKey(e.data.lot)===lot);
  if(lot!=='unknown'&&!known.length)return conflict('Choose an identified lot from this bin or enter unknown.');
  const entries=await stockEvents(env,stockId,['quarantine_stock','release_quarantined_stock','record_stock_damage','scrap_damaged_stock'],day);
  const relevant=entries.filter(e=>e.result.lotKey===lot);
  const knownMovement=entries.filter(e=>e.result.lotKey!=='unknown').reduce((n,e)=>n+scaled(e.result.lotPhysicalChange??'0'),0n);
  const amount=lot==='unknown'?scaled(stock.quantities.physical)-labels.reduce((n,e)=>n+scaled(e.data.quantity),0n)-knownMovement:
    known.reduce((n,e)=>n+scaled(e.data.quantity),0n)+relevant.reduce((n,e)=>n+scaled(e.result.lotPhysicalChange??'0'),0n);
  const quarantined=relevant.reduce((n,e)=>n+scaled(e.result.lotQuarantineChange??'0'),0n);
  const damaged=relevant.reduce((n,e)=>n+scaled(e.result.lotDamagedChange??'0'),0n);
  return {lotKey:lot,physical:amount,quarantined,damaged,entries:known.map(pin)};
}
export function qualityAction(phase:string,action:string,title:string,condition:'damaged'|'quarantined'):Definition{
  return {phase,action,title,fields:[operation('opening','Stock location','establish_opening_stock','opened'),field('lot','Lot number or unknown','text'),
    field('quantity','Affected quantity','decimal'),field('effectiveDate','Observation date','date'),field('reason','Disposition reason','textarea'),field('evidence','Observation reference','text')],
    async execute(env,d){
      const o=await pinnedOperation(env,d.opening,'establish_opening_stock','opened'),q=positiveAmount(d.quantity),day=date(d.effectiveDate),evidence=reference(d.evidence);
      const lot=await lotPosition(env,o.stockId,d.lot,day),a=await availability(env,o.stockId,day);
      if(scaled(q)>scaled(a.available)||scaled(q)>lot.physical-lot.quarantined-lot.damaged)return conflict('The selected lot has insufficient uncommitted usable stock.');
      const identity=proposalHash([o.stockId,lot.lotKey,stockTextKey(evidence)]);await unused(env,action,identity);
      const source=(await position(env,o.stockId,day)).last,applied=await effect(env,o.stockId,day,'delta',change({usable:'-'+q,[condition]:q}));
      return {stockId:o.stockId,status:condition==='damaged'?'damaged':'held',data:{opening:pin(o),lot:d.lot.trim(),quantity:q,effectiveDate:day,reason:reason(d.reason),evidence},
        result:{...applied,identity,lotKey:lot.lotKey,lotSources:lot.entries,stockSource:source?pin(source):null,lotDamagedChange:condition==='damaged'?q:'0',
          lotQuarantineChange:condition==='quarantined'?q:'0',available:decimal(scaled(a.available)-scaled(q)),effectiveDate:day,baseQuantity:q,baseUnit:o.result.baseUnit,
          summary:q+' '+o.result.baseUnit+' moved from usable to '+condition+'.'}};
    }};
}
