import {conflict,stockTextKey} from '../count-journal.js';
import {proposalHash} from '../../proposals/presentation.js';
import {field,operation,pin,reference,table,type Definition} from './journal.js';
import {pinnedOperation,unused} from './common.js';
import {lineAccess,payableLine} from './stock-payable-source.js';
import {moneyReview,receivedSource} from './stock-value-position.js';
import {stockUnits} from './stock-value-math.js';
import {apportioned} from './stock-movement-value.js';

export const actions:Definition[]=[{phase:'P8BC',action:'reconcile_stock_purchase_price',title:'Reconcile a supplier price difference',
  review:true,access:lineAccess,actionGrants:moneyReview,
  fields:[operation('provisional','Provisional receipt value','value_provisional_receipt','provisional'),
    field('billLine','Supplier bill line','payable-bill'),field('review','Price review evidence','textarea')],
  async execute(env,d){
    const value=await pinnedOperation(env,d.provisional,'value_provisional_receipt','provisional'),bill=await payableLine(env,d.billLine,'bill');
    const receipt=await receivedSource(env,value.data.receipt),s=receipt.result,origin=receipt.data.receipt;
    const row=(await env.c.query('SELECT snapshot,snapshot_sha256 FROM roof_ops.material_receipt_version WHERE record_id=$1 AND number=$2',
      [origin.recordId,origin.revision])).rows[0];
    if(!row||row.snapshot_sha256!==origin.sha256||proposalHash(row.snapshot)!==origin.sha256||row.snapshot.branchId!==env.branchId||
      row.snapshot.issueId!==bill.issueId||bill.vendorId!==s.vendorId||bill.jobId!==s.jobId||bill.purchaseLineKey!==s.lineKey||
      stockTextKey(bill.line.unit)!==stockTextKey(s.sourceUnit)||stockUnits(bill.line.quantity)!==stockUnits(s.sourceQuantity))
      return conflict('Select the matching supplier, purchase line, unit and quantity for this receipt.');
    await unused(env,'reconcile_stock_purchase_price',value.recordId);
    await unused(env,'correct_closed_inventory_cost',value.recordId);
    const billKey=proposalHash([bill.pin.recordId,bill.pin.allocationId,bill.pin.lineKey]);
    if((await env.c.query('SELECT 1 FROM '+table+" WHERE branch_id=$1 AND operation IN ('reconcile_stock_purchase_price','correct_closed_inventory_cost') AND event#>>'{result,billKey}'=$2 LIMIT 1",
      [env.branchId,billKey])).rowCount)return conflict('This bill line has already reconciled a stock receipt.');
    const gross=BigInt(bill.line.baseCents)-BigInt(bill.line.discountCents),variance=gross-BigInt(value.result.provisionalCents);
    const {held,effects,parts}=await apportioned(env,receipt.recordId,value.stockId,s.baseUnit,bill.date,variance,stockUnits(value.result.baseQuantity));
    return {stockId:value.stockId,status:'reconciled',data:{provisional:pin(value),billLine:bill.pin,review:reference(d.review)},
      result:{identity:value.recordId,billKey,supplierDocument:bill.reference,provisionalCents:value.result.provisionalCents,invoiceMaterialCents:String(gross),
        differenceCents:String(variance),inventoryChangeCents:String(held),issuedCostChangeCents:String(variance-held),sourceQuantities:{},
        valueEffect:effects[value.stockId],valueEffects:effects,inventoryByPool:parts,
        summary:'Reconciled the material price net of discount. Freight and tax are identified separately on the original supplier line.'}};
  }}];
