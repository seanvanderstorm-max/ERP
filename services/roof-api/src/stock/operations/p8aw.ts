import {wording} from '../../claims/amendment-base.js';
import {proposalHash} from '../../proposals/presentation.js';
import {conflict,stockTextKey} from '../count-journal.js';
import {availability} from './availability.js';
import {scaled} from './balance.js';
import {pinnedOperation,unused} from './common.js';
import {date,field,operation,pin,reason,reference,type Definition} from './journal.js';
import {planAccess} from './p8as.js';
const certification='record_lot_warranty',requirement='record_scheduled_material_need';
export const actions:Definition[]=[{
  phase:'P8AW',action:certification,title:'Record a lot warranty certification',fields:[operation('lot','Identified stock lot','allocate_stock_lot','identified'),field('warranty','Manufacturer warranty program','text'),
    field('certificate','Certificate and edition','text'),field('expiresOn','Warranty eligibility through','date')],
  async execute(env,d){const l=await pinnedOperation(env,d.lot,'allocate_stock_lot','identified'),w=wording(d.warranty,160,'the manufacturer warranty program'),cert=reference(d.certificate);
    const {due}=await import('./reservations.js'),expires=due(d.expiresOn),identity=proposalHash([l.recordId,stockTextKey(w),stockTextKey(cert)]);
    if(expires<l.result.effectiveDate)return conflict('The certification must cover an identifiable stock lot.');
    await unused(env,certification,identity);return {stockId:l.stockId,status:'pending',data:{lot:pin(l),warranty:w,certificate:cert,expiresOn:expires},result:{identity,lot:l.data.lot,color:l.data.color,
      warranty:w,expiresOn:expires,certificate:cert,summary:'Warranty certificate '+cert+' for '+l.data.color+' lot '+l.data.lot+'.'}};}
},{
  phase:'P8AW',action:'verify_lot_warranty',title:'Verify a lot warranty certification',review:true,fields:[operation('certificate','Lot warranty certificate',certification,'pending'),field('reason','Verification evidence','textarea')],
  async execute(env,d){const c=await pinnedOperation(env,d.certificate,certification,'pending');if(c.actor===env.ctx.subject)return conflict('An independent reviewer must verify warranty eligibility.');
    return {prior:c,status:'verified',data:{...c.data,certificateSource:pin(c),reason:reason(d.reason)},result:{...c.result,summary:'Verified '+c.result.warranty+' for lot '+c.result.lot+'.'}};}
},{
  phase:'P8AW',action:'compare_lot_compatibility',title:'Compare lots against job color and warranty',access:planAccess,fields:[operation('requirement','Scheduled material requirement',requirement,'scheduled'),
    field('lot','Required lot','text'),field('color','Required color','text'),field('warranty','Required warranty program','text'),field('specification','Approved job specification','text'),
    operation('candidateA','First certified lot',certification,'verified'),operation('candidateB','Second certified lot',certification,'verified'),field('cutoff','Selection date','date')],
  async execute(env,d){
    const l=await pinnedOperation(env,d.requirement,requirement,'scheduled'),o=await pinnedOperation(env,l.data.opening,'establish_opening_stock','opened'),day=date(d.cutoff);
    const {checkRequirement}=await import('./p8av.js');await checkRequirement(env,l);
    const spec={lot:reference(d.lot),color:reference(d.color),warranty:reference(d.warranty),specification:reference(d.specification)};
    const a=await pinnedOperation(env,d.candidateA,certification,'verified'),b=await pinnedOperation(env,d.candidateB,certification,'verified');
    if(a.data.lot.recordId===b.data.lot.recordId||day<l.result.effectiveDate)return conflict('Choose two distinct certified lots and a current requirement date.');
    const rows=[];
    for(const c of [a,b]){
      const lot=await pinnedOperation(env,c.data.lot,'allocate_stock_lot','identified'),bin=await pinnedOperation(env,lot.data.opening,'establish_opening_stock','opened');
      const {lotRemovals}=await import('./lot-disposition.js'),removed=await lotRemovals(env,lot.stockId,day);
      const reasons=[];
      if(stockTextKey(bin.result.stock.itemCode)!==stockTextKey(o.result.stock.itemCode)||stockTextKey(bin.result.baseUnit)!==stockTextKey(o.result.baseUnit))reasons.push('Different item or unit');
      if(stockTextKey(spec.lot)!==stockTextKey(c.result.lot))reasons.push('Lot mismatch');
      if(stockTextKey(spec.color)!==stockTextKey(c.result.color))reasons.push('Color mismatch');
      if(stockTextKey(spec.warranty)!==stockTextKey(c.result.warranty)||day>c.result.expiresOn)reasons.push('Warranty mismatch or expired');
      if(day<lot.result.effectiveDate)reasons.push('Lot was identified after cutoff');
      else if(scaled((await availability(env,lot.stockId,day)).available)<scaled(l.result.baseQuantity)||scaled(lot.data.quantity)-(removed.byLot.get(lot.recordId)??0n)<scaled(l.result.baseQuantity))reasons.push('Insufficient available quantity');
      rows.push({stockId:lot.stockId,itemCode:bin.result.stock.itemCode,lot:c.result.lot,color:c.result.color,warranty:c.result.warranty,eligible:!reasons.length,
        reason:reasons.join(', ')||'Matches item, lot, color, warranty and quantity',certificate:pin(c),allocation:pin(lot)});
    }
    const matches=rows.filter(r=>r.eligible);
    return {stockId:l.stockId,status:'compared',data:{requirement:pin(l),...spec,candidateA:pin(a),candidateB:pin(b),cutoff:day},result:{rows,selected:matches.length===1?matches[0]!.allocation:null,
      summary:matches.length===1?'Selected '+matches[0]!.color+' lot '+matches[0]!.lot+'.':matches.length+' eligible lots; review the comparison.'}};
  }
}];
