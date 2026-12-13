import {withScope} from '../../src/db/scope.js';
import {proposalHash} from '../../src/proposals/presentation.js';
import {payableFixture} from './payable-fixture.js';
import {texasAccountingDay} from './cost-fixture.js';
import {ops,type warehouse} from './warehouse.js';

export async function supplierStockFixture(f:Awaited<ReturnType<typeof warehouse>>,credit=false,admissionDate?:string,now=new Date().toISOString()){
  const native=await payableFixture(f.db,credit,'accrual',false,texasAccountingDay(now));
  // Entity-level supplier documents require every active entity branch in the synthetic session.
  const branches=[...native.writer.branchIds];
  for(const user of [f.admin,f.reviewer]){
    await withScope(f.db.owner,user,c=>c.query('UPDATE roof_ops.identity_member SET branch_ids=$2 WHERE id=$1',[user.subject,branches]));
    Object.assign(user,{branchIds:branches});
  }
  const tax=await native.prepareTax(),d=native.payableData(tax);
  const prepared=(await native.createPayable(credit?'credit':'bill',d)).result.record;
  await native.acceptPayable(prepared.id);
  const payable=await native.getPayable(prepared.id),document=payable.effectiveRecord;
  const line=document.packet.calculation.lines[0];
  const billLine={recordId:document.id,revision:document.revision,sha256:proposalHash(document),allocationId:line.allocationId,lineKey:line.key};
  const valued=await stockForSupplierDocument(f,native,document,admissionDate);
  return {native,line,billLine,document,...valued,branches};
}
export async function stockForSupplierDocument(f:Awaited<ReturnType<typeof warehouse>>,native:{physical:{id:string}},document:{data:{accountingDate:string};packet:{calculation:{lines:{quantity:string}[]}}},admissionDate?:string){
  const line=document.packet.calculation.lines[0]!;
  const admitted=(await f.get(ops+'/receipt-lines')).json().items.find((item:{id:string})=>item.id===native.physical.id);
  if(!admitted)throw Error('Expected the physical receipt from the supplier document fixture.');
  const r=admitted.lines.find((l:{key:string})=>l.key==='roof');
  const receipt={recordId:admitted.id,revision:admitted.revision,sha256:admitted.sha256,lineKey:r.key};
  const p=(e:Record<string,any>)=>({recordId:e.recordId,revision:e.revision,sha256:e.sha256});
  const stock=await f.seedStock('roof',{unit:r.unit,usable:'0',damaged:'0',thirdParty:'0'});
  const sp={stockId:stock.stockId,sourceRevision:stock.revision,sourceSha256:stock.sha256};
  const opening=await f.save('establish_opening_stock',{...sp,reason:'Empty stock before receipt.'});
  const proposed=await f.save('propose_stock_cost_policy',{itemClass:'Laminates',method:'moving_average',effectiveDate:'2026-01-01',evidence:'Controller stock policy'});
  const policy=await f.save('approve_stock_cost_policy',{proposal:p(proposed),review:'Checked cost policy.'},'reviewer');
  const classification=await f.save('classify_stock_sku',{...sp,policy:p(policy),effectiveDate:'2026-01-02',evidence:'SKU mapping'});
  const intake=await f.save('receive_purchase_stock',{opening:p(opening),receipt,quantity:line.quantity,effectiveDate:admissionDate??document.data.accountingDate,evidence:'Inventory admission'});
  const provisional=await f.save('value_provisional_receipt',{receipt:p(intake),classification:p(classification),unitCostCents:'1000',evidence:'Supplier quoted preliminary rate.'});
  return {stock,opening,classification,intake,provisional};
}
