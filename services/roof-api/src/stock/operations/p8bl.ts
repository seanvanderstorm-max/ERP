import {proposalHash} from '../../proposals/presentation.js';
import {financeMember} from '../../finance/service.js';
import {conflict} from '../count-journal.js';
import {date,field,operation,pin,reference,table,type Definition} from './journal.js';
import {pinnedOperation,unused} from './common.js';
import {decimal} from './balance.js';
import {moneyReview,values,positionForEntry,receivedSource} from './stock-value-position.js';
import {lineAccess,payableLine} from './stock-payable-source.js';
import {stockPeriods} from './stock-periods.js';
import {stockUnits} from './stock-value-math.js';
import {apportioned} from './stock-movement-value.js';

const seal='seal_stock_valuation_cutoff',correct='correct_closed_inventory_cost';
export const actions:Definition[]=[
  {phase:'P8BL',action:seal,title:'Retain stock value at a closed cutoff',review:true,access:lineAccess,actionGrants:moneyReview,
    fields:[operation('opening','Opening stock','establish_opening_stock','opened'),field('cutoff','Closed period end','date'),field('evidence','Close evidence','textarea')],
    async execute(env,d){
      await financeMember(env.c,env.ctx,'finance:review',false);
      const opening=await pinnedOperation(env,d.opening,'establish_opening_stock','opened'),day=date(d.cutoff),periods=await stockPeriods(env,day);
      if(periods.length!==1||!periods[0]!.current||periods[0]!.state!=='closed'||periods[0]!.endsOn!==day)return conflict('Select the end of an independently accepted closed financial period.');
      const identity=proposalHash([opening.stockId,day]);await unused(env,seal,identity);
      const position=await values(env,opening.stockId,day);
      if(!position.lastDay)return conflict('The selected stock has no valuation in this cutoff.');
      return {stockId:opening.stockId,status:'sealed',data:{opening:pin(opening),cutoff:day,evidence:reference(d.evidence)},
        result:{identity,cutoff:day,period:periods[0],baseUnit:opening.result.stock.unit,quantity:decimal(position.quantity),valueCents:String(position.value),
          sources:position.events.map(pin),summary:'Retained the stock valuation and source editions at the independently closed period end.'}};
    }},
  {phase:'P8BL',action:correct,title:'Correct an earlier stock cost in the open period',review:true,access:lineAccess,actionGrants:moneyReview,
    fields:[operation('cutoff','Closed inventory cutoff',seal,'sealed'),operation('provisional','Original provisional receipt','value_provisional_receipt','provisional'),
      field('billLine','Late supplier bill line','payable-bill'),field('effectiveDate','Open correction date','date'),field('review','Controller correction evidence','textarea')],
    async execute(env,d){
      await financeMember(env.c,env.ctx,'finance:review',false);
      const closed=await pinnedOperation(env,d.cutoff,seal,'sealed'),receipt=await pinnedOperation(env,d.provisional,'value_provisional_receipt','provisional');
      const day=date(d.effectiveDate),periods=await stockPeriods(env,day),bill=await payableLine(env,d.billLine,'bill'),source=await receivedSource(env,receipt.data.receipt);
      if(day<=closed.result.cutoff||bill.date>day||periods.length!==1||!periods[0]!.current||periods[0]!.state!=='open'||periods[0]!.profileId!==closed.result.period.profileId)
        return conflict('Choose an accepted open period for this entity profile after closing, on or after the supplier accounting date.');
      if(receipt.stockId!==closed.stockId||!closed.result.sources.some((s:{sha256:string})=>s.sha256===receipt.sha256)||source.result.jobId!==bill.jobId||
        source.result.vendorId!==bill.vendorId||bill.purchaseLineKey!==source.result.lineKey||bill.line.unit!==source.result.sourceUnit||
        stockUnits(bill.line.quantity)!==stockUnits(source.result.sourceQuantity))return conflict('The closed receipt must match the supplier, job, quantity and purchase line.');
      const native=(await env.c.query('SELECT snapshot,snapshot_sha256 FROM roof_ops.material_receipt_version WHERE record_id=$1 AND number=$2',[source.data.receipt.recordId,source.data.receipt.revision])).rows[0];
      if(!native||proposalHash(native.snapshot)!==source.data.receipt.sha256||native.snapshot.issueId!==bill.issueId)return conflict('The original purchase issue does not match this bill.');
      const billKey=proposalHash([bill.pin.recordId,bill.pin.allocationId,bill.pin.lineKey]);
      await unused(env,correct,receipt.recordId);await unused(env,'reconcile_stock_purchase_price',receipt.recordId);
      if((await env.c.query('SELECT 1 FROM '+table+" WHERE branch_id=$1 AND event#>>'{result,billKey}'=$2 LIMIT 1",[env.branchId,billKey])).rowCount)return conflict('This supplier line has already been reconciled.');
      const amount=BigInt(bill.line.baseCents)-BigInt(bill.line.discountCents)-BigInt(receipt.result.provisionalCents);
      const {held,parts,effects}=await apportioned(env,source.recordId,closed.stockId,receipt.result.baseUnit,day,amount,stockUnits(receipt.result.baseQuantity));
      return {stockId:closed.stockId,status:'corrected',data:{cutoff:pin(closed),provisional:pin(receipt),billLine:bill.pin,effectiveDate:day,review:reference(d.review)},
        result:{identity:receipt.recordId,billKey,period:periods[0],sealedValueCents:closed.result.valueCents,differenceCents:String(amount),inventoryChangeCents:String(held),
          issuedCostChangeCents:String(amount-held),sourceQuantities:{},inventoryByPool:parts,valueEffect:effects[closed.stockId],valueEffects:effects,
          summary:'Recognized the documented receipt price correction in the open period and preserved the original closed cutoff.'}};
    }}];
