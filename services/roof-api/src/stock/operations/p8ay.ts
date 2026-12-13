import {id,type V} from '../../claims/amendment-base.js';
import {proposalHash} from '../../proposals/presentation.js';
import {conflict,stockTextKey} from '../count-journal.js';
import {availability} from './availability.js';
import {change,decimal,effect,positiveAmount,scaled,stockEvents} from './balance.js';
import {oneOf,pinnedOperation,unused} from './common.js';
import {date,field,history,notFound,operation,pin,reason,reference,type Definition,type Env} from './journal.js';
import {dispatchLayers} from './transit-layers.js';
const proposal='propose_surplus_disposition',scrap='scrap_surplus_stock',link='link_surplus_movement',access=['jobs:read'],choices=['supplier_return','job_reuse','scrap'];
const sourceTypes=['return_supplier_stock','issue_picked_stock','replay_field_scan'];
async function pending(env:Env,value:V,day:string,quantity:string){
  const p=await pinnedOperation(env,value,proposal,'approved');
  if(day<p.result.effectiveDate||scaled(quantity)>scaled(p.result.openQuantity))return conflict('The movement exceeds the open disposition or predates it.');
  return p;
}
function outcome(p:V,q:string,day:string,data:V,additional:V){
  const left=scaled(p.result.openQuantity)-scaled(q);
  return {prior:p,status:left===0n?'completed':'approved',data:{...data,disposition:pin(p),quantity:q,effectiveDate:day},result:{
    lot:p.result.lot,lotSource:p.result.lotSource,opening:p.result.opening,stock:p.result.stock,method:p.result.method,authorizedQuantity:p.result.authorizedQuantity,
    openQuantity:decimal(left),baseQuantity:q,baseUnit:p.result.baseUnit,effectiveDate:day,...additional,summary:q+' '+p.result.baseUnit+' recorded for '+p.result.method+'; '+decimal(left)+' remain open.'}};
}
export const actions:Definition[]=[{
  phase:'P8AY',action:proposal,title:'Propose an obsolete lot disposition',access,fields:[operation('lot','Obsolete stock lot','allocate_stock_lot','identified'),{...field('method','Disposition','select'),choices},field('quantity','Quantity to review','decimal'),
    field('effectiveDate','Review date','date'),field('reason','Obsolescence and intended destination','textarea')],
  async execute(env,d){const l=await pinnedOperation(env,d.lot,'allocate_stock_lot','identified'),o=await pinnedOperation(env,l.data.opening,'establish_opening_stock','opened'),q=positiveAmount(d.quantity),day=date(d.effectiveDate),method=oneOf(d.method,choices);
    let assigned=0n;for(const e of await stockEvents(env,l.stockId,[proposal]))if(e.data.lot.recordId===l.recordId){
      const last=(await history(env.c,env.branchId,e.recordId)).at(-1)!.event;if(last.status!=='rejected')assigned+=scaled(last.result.authorizedQuantity);}
    if(day<l.result.effectiveDate||scaled(q)>scaled(l.data.quantity)-assigned||scaled(q)>scaled((await availability(env,l.stockId,day)).available))return conflict('Choose unassigned available units from the identified lot.');
    return {stockId:l.stockId,status:'pending',data:{lot:pin(l),method,quantity:q,effectiveDate:day,reason:reason(d.reason)},result:{lot:l.data.lot,lotSource:pin(l),opening:pin(o),stock:o.result.stock,method,
      authorizedQuantity:q,openQuantity:q,baseUnit:l.result.baseUnit,effectiveDate:day,summary:'Review '+q+' '+l.result.baseUnit+' of obsolete lot '+l.data.lot+' for '+method+'.'}};}
},{
  phase:'P8AY',action:'review_surplus_disposition',title:'Review a surplus disposition',access,review:true,fields:[operation('proposal','Disposition proposal',proposal,'pending'),{...field('decision','Decision','select'),choices:['approved','rejected']},field('reason','Review reason','textarea')],
  async execute(env,d){const p=await pinnedOperation(env,d.proposal,proposal,'pending'),decision=oneOf(d.decision,['approved','rejected']);if(p.actor===env.ctx.subject)return conflict('A different person must review the proposed disposition.');
    return {prior:p,status:decision,data:{proposal:pin(p),decision,reason:reason(d.reason)},result:{...p.result,summary:decision+' '+p.result.method+' for lot '+p.result.lot+'.'}};}
},{
  phase:'P8AY',action:scrap,title:'Record physical disposal of approved surplus',access,fields:[operation('disposition','Approved disposal',proposal,'approved'),field('quantity','Quantity physically scrapped','decimal'),
    field('effectiveDate','Disposal date','date'),field('evidence','Disposal ticket and lot proof','text')],
  async execute(env,d){const day=date(d.effectiveDate),q=positiveAmount(d.quantity),p=await pending(env,d.disposition,day,q),evidence=reference(d.evidence);
    if(p.result.method!=='scrap'||scaled(q)>scaled((await availability(env,p.stockId,day)).available))return conflict('Use the approved disposal method and available stock.');
    const identity=proposalHash([p.stockId,stockTextKey(evidence)]),prior=await stockEvents(env,p.stockId,[scrap]);if(prior.some(e=>e.result.movementIdentity===identity))return conflict('This disposal ticket is already recorded.');
    const movement=await effect(env,p.stockId,day,'delta',change({usable:'-'+q})),layers=await dispatchLayers(env,p.stockId,p.result.stock.itemCode,p.result.baseUnit,day,q);
    return outcome(p,q,day,{evidence},{...movement,...layers,movementIdentity:identity,lotRemoved:q,movementKind:'physical_disposal'});}
},{
  phase:'P8AY',action:link,title:'Link a completed return or job reuse',access,fields:[operation('disposition','Approved disposition',proposal,'approved'),
    {...field('movement','Physical return or job issue','operation'),referenceActions:sourceTypes,referenceStatuses:['returned','issued']},
    field('quantity','Quantity evidenced for this lot','decimal'),field('effectiveDate','Verification date','date'),field('evidence','Lot-specific movement proof','text')],
  async execute(env,d){
    const day=date(d.effectiveDate),q=positiveAmount(d.quantity),p=await pending(env,d.disposition,day,q),raw=(await history(env.c,env.branchId,id(d.movement?.recordId))).at(-1)?.event;if(!raw)return notFound();
    if(!sourceTypes.includes(raw.operation))return conflict('Choose a verified supplier return or completed job issue.');
    const isReturn=raw.operation==='return_supplier_stock',m=await pinnedOperation(env,d.movement,raw.operation,isReturn?'returned':'issued');
    if((isReturn?'supplier_return':'job_reuse')!==p.result.method||m.stockId!==p.stockId||m.result.effectiveDate<p.result.effectiveDate||m.result.effectiveDate>day)return conflict('The physical movement must match the approved method, stock and date.');
    const prior=await stockEvents(env,p.stockId,[link]),used=prior.filter(e=>e.data.movement.recordId===m.recordId).reduce((n,e)=>n+scaled(e.result.baseQuantity),0n);
    if(scaled(q)>scaled(m.result.baseQuantity)-used)return conflict('This portion of the physical movement was already attributed.');
    return outcome(p,q,day,{movement:pin(m),evidence:reference(d.evidence)},{movementKind:m.action,movement:pin(m),lotRemoved:q});}
}];
