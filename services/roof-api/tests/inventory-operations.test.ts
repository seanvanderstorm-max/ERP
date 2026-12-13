import assert from 'node:assert/strict';
import {test} from 'node:test';
import {withScope} from '../src/db/scope.js';
import {materialReceiptManifest} from '../src/material-receipts/manifest.js';
import {branchAId,branchBId} from './helpers/principals.js';
import {ops,warehouse} from './helpers/warehouse.js';

test('P8D a different assigned operator records a blind recount without seeing expected quantities',async()=>{
  const f=await warehouse();
  try{
    const e=await f.seedStock(),input={stockId:e.stockId,sourceRevision:e.revision,sourceSha256:e.sha256,assigneeId:f.counter.subject,dueDate:'2026-01-09'};
    const forms=(await f.get(ops+'/forms')).json().forms;
    assert.ok(forms.some((v:{action:string})=>v.action==='assign_blind_recount'));
    const members=(await f.get(ops+'/members')).json().items;
    assert.ok(members.some((v:{id:string})=>v.id===f.counter.subject));assert.doesNotMatch(JSON.stringify(members),/provider_subject|issuer|inventory-counter/);
    assert.equal((await f.command('assign_blind_recount',{...input,assigneeId:f.admin.subject})).statusCode,409);
    assert.equal((await f.command('assign_blind_recount',{...input,assigneeId:f.other.subject})).statusCode,404);
    assert.equal((await f.command('assign_blind_recount',{...input,sourceSha256:'a'.repeat(64)})).statusCode,409);
    const assignment=await f.save('assign_blind_recount',input);
    assert.equal(assignment.status,'assigned');assert.equal(assignment.financialEffect,'none');
    assert.equal((await f.command('assign_blind_recount',input)).statusCode,409);
    assert.deepEqual((await f.get(ops+'/mine','counter2')).json().items,[]);
    const mine=(await f.get(ops+'/mine','counter')).json().items[0];
    assert.deepEqual(Object.keys(mine).sort(),['id','stock','dueDate','status','observation'].sort());
    assert.deepEqual(Object.keys(mine.stock).sort(),['itemCode','itemName','unit','location','bin'].sort());
    assert.equal(mine.observation,null);assert.equal(mine.id,assignment.recordId);
    assert.equal((await f.get(ops+'/'+mine.id,'counter')).statusCode,403);
    const data={countDate:'2026-01-07',sourceReference:'Independent tally',usable:'10',damaged:'1',quarantined:'0',thirdParty:'4'};
    const route=ops+'/mine/'+mine.id;
    assert.equal((await f.post(route,data,'counter2')).statusCode,404);
    assert.equal((await f.post(route,{...data,countDate:'2026-01-01'},'counter')).statusCode,400);
    const replies=await Promise.all([f.post(route,data,'counter','blind-tally'),f.post(route,data,'counter','blind-tally')]);
    assert.deepEqual(replies.map(r=>r.statusCode).sort(),[200,201]);assert.deepEqual(replies[0]!.json().task.observation,data);
    assert.equal((await f.post(route,{...data,usable:'11'},'counter','blind-tally')).statusCode,409);
    assert.equal((await f.post(route,data,'counter')).statusCode,409);
    const detail=(await f.get(ops+'/'+mine.id)).json();
    assert.equal(detail.items.length,2);assert.equal(detail.latest.actor,f.counter.subject);assert.equal(detail.latest.status,'observed');
    assert.equal((await f.get(ops+'?action=assign_blind_recount&status=assigned')).json().items.length,0);
    assert.equal((await f.get(ops+'?action=assign_blind_recount&status=observed')).json().items.length,1);
    assert.deepEqual((await f.get(ops.replace(branchAId,branchBId)+'/mine','other')).json().items,[]);
    assert.equal((await materialReceiptManifest(f.pool,f.admin)).inventoryOperations?.length,2);
    await f.db.owner.query('UPDATE roof_ops.identity_member SET disabled_at=now() WHERE id=$1',[f.counter.subject]);
    assert.equal((await f.post(route,data,'counter','blind-tally')).statusCode,403);
    await withScope(f.db.owner,f.admin,c=>c.query("UPDATE roof_ops.inventory_operation_event SET request_sha256=repeat('f',64) WHERE id=$1",[detail.latest.id]));
    await assert.rejects(materialReceiptManifest(f.pool,f.admin),{code:'INVENTORY_INTEGRITY'});
  }finally{await f.close();}
});

test('P8E independently resolves two pinned competing observations or requests a fresh count',async()=>{
  const f=await warehouse();
  try{
    const stock=await f.seedStock(),a=await f.recount(stock,'counter','10'),b=await f.recount(stock,'counter2','12');
    const p=(e:typeof a)=>({recordId:e.recordId,revision:e.revision,sha256:e.sha256});
    const d={first:p(a),second:p(b),decision:'first',reason:'Rechecked ten bundles on the dated count sheet.'};
    assert.equal((await f.command('adjudicate_recounts',{...d,first:{...p(a),sha256:'a'.repeat(64)}})).statusCode,409);
    assert.equal((await f.command('adjudicate_recounts',{...d,second:p(a)})).statusCode,409);
    const e=await f.save('adjudicate_recounts',d);
    assert.equal(e.status,'resolved');assert.equal(e.result.firstUsable,'10');assert.equal(e.result.secondUsable,'12');assert.equal(e.result.selectedUsable,'10');
    assert.equal(e.result.selectedQuantities.physical,'10');assert.deepEqual(e.data.first,p(a));assert.deepEqual(e.data.second,p(b));
    assert.equal((await f.command('adjudicate_recounts',{...d,first:p(b),second:p(a)})).statusCode,409);
    const another=await f.recount(stock,'counter2','9');
    const r=await f.save('adjudicate_recounts',{...d,second:p(another),decision:'request_recount'});
    assert.equal(r.status,'recount_required');assert.equal(r.result.selectedQuantities,null);assert.equal(r.result.selectedUsable,null);
    assert.equal((await materialReceiptManifest(f.pool,f.admin)).inventoryOperations?.length,8);
  }finally{await f.close();}
});

test('P8F a reviewed adjustment affects physical stock once and preserves the witnessed prior book balance',async()=>{
  const f=await warehouse();
  try{
    const s=await f.seedStock(),a=await f.recount(s,'counter','10'),b=await f.recount(s,'counter2','12');
    const p=(e:typeof a)=>({recordId:e.recordId,revision:e.revision,sha256:e.sha256});
    const adj=await f.save('adjudicate_recounts',{first:p(a),second:p(b),decision:'first',reason:'Verified ten on shelf.'});
    const d={adjudication:p(adj),bookQuantity:'12',bookReference:'Book card 19',reason:'Book adjustment after physical count.'};
    const proposal=await f.save('propose_quantity_adjustment',d);
    assert.equal(proposal.result.delta,'-2');assert.equal(proposal.result.effect,undefined);
    assert.equal((await f.command('propose_quantity_adjustment',d)).statusCode,409);
    const approval={proposal:p(proposal),reason:'Inspected count and stock card.'};
    assert.equal((await f.command('approve_quantity_adjustment',approval)).statusCode,409);
    const rs=await Promise.all([f.command('approve_quantity_adjustment',approval,'reviewer','adj-key'),f.command('approve_quantity_adjustment',approval,'reviewer','adj-key')]);
    assert.deepEqual(rs.map(r=>r.statusCode).sort(),[200,201]);
    const e=rs[0]!.json().event;
    assert.equal(e.result.previousQuantity,'12');assert.equal(e.result.authorizedQuantity,'10');assert.equal(e.result.delta,'-2');
    assert.equal(e.result.quantities.physical,'10');assert.equal(e.result.effect.buckets.usable,'10');
    assert.equal((await f.command('approve_quantity_adjustment',approval,'reviewer')).statusCode,409);
    const {position}=await import('../src/stock/operations/balance.js');
    const read=(day:string)=>withScope(f.pool,f.admin,c=>position({c,ctx:f.admin,branchId:branchAId},s.stockId,day),true);
    assert.equal((await read('2026-01-06')).quantities,null);assert.equal((await read('2026-01-07')).quantities?.physical,'10');
  }finally{await f.close();}
});

test('P8G opens a zero starting register once and carries an authorized stock adjustment into the opening',async()=>{
  const f=await warehouse();
  try{
    const s=await f.seedStock(),cmd={stockId:s.stockId,sourceRevision:s.revision,sourceSha256:s.sha256,reason:'Reviewed opening sheet.'};
    const rs=await Promise.all([f.command('establish_opening_stock',cmd,'admin','opening'),f.command('establish_opening_stock',cmd,'admin','opening')]);
    assert.deepEqual(rs.map(r=>r.statusCode).sort(),[200,201]);assert.equal(rs[0]!.json().event.result.quantities.physical,'19');
    assert.equal((await f.command('establish_opening_stock',cmd)).statusCode,409);
    const t=await f.seedStock('ADJUSTED'),a=await f.recount(t,'counter','10'),b=await f.recount(t,'counter2','12');
    const p=(e:typeof a)=>({recordId:e.recordId,revision:e.revision,sha256:e.sha256});
    const adjudication=await f.save('adjudicate_recounts',{first:p(a),second:p(b),decision:'first',reason:'Ten seen.'});
    const proposed=await f.save('propose_quantity_adjustment',{adjudication:p(adjudication),bookQuantity:'12',bookReference:'Book sheet',reason:'Reconcile counted units.'});
    const adjusted=await f.save('approve_quantity_adjustment',{proposal:p(proposed),reason:'Verified adjustment.'},'reviewer');
    const opening=await f.save('establish_opening_stock',{stockId:t.stockId,sourceRevision:t.revision,sourceSha256:t.sha256,reason:'Opening with signed adjustment.'});
    assert.equal(opening.result.sourceQuantities.physical,'19');assert.equal(opening.result.baseQuantity,'10');assert.deepEqual(opening.result.priorAdjustment,p(adjusted));
    const zero=await f.seedStock('EMPTY',{usable:'0',damaged:'0',quarantined:'0',thirdParty:'0'});
    const empty=await f.save('establish_opening_stock',{stockId:zero.stockId,sourceRevision:zero.revision,sourceSha256:zero.sha256,reason:'Verified empty truck.'});
    assert.equal(empty.result.quantities.physical,'0');
  }finally{await f.close();}
});

test('P8H an independent SKU-specific packing conversion converts a case of twelve and rejects a different SKU',async()=>{
  const f=await warehouse();
  try{
    const s=await f.seedStock('TILE',{unit:'each'}),other=await f.seedStock('OTHER-TILE',{unit:'each'});
    const stock=(e:typeof s)=>({stockId:e.stockId,sourceRevision:e.revision,sourceSha256:e.sha256});
    const p=(e:typeof s)=>({recordId:e.recordId,revision:e.revision,sha256:e.sha256});
    const proposed=await f.save('propose_unit_conversion',{...stock(s),fromUnit:'case',basePerUnit:'12',evidence:'Case label A12.'});
    assert.equal((await f.command('approve_unit_conversion',{proposal:p(proposed),reason:'Checked label.'})).statusCode,409);
    const approved=await f.save('approve_unit_conversion',{proposal:p(proposed),reason:'Checked label.'},'reviewer');
    const input={conversion:p(approved),...stock(s),sourceQuantity:'1',evidence:'Purchase row 1'};
    const output=await f.save('convert_item_quantity',input);
    assert.equal(output.result.baseQuantity,'12');assert.equal(output.result.baseUnit,'each');
    assert.equal((await f.command('convert_item_quantity',{...input,...stock(other)})).statusCode,409);
  }finally{await f.close();}
});

test('P8I separates two gray lots under one bin and preserves the unknown remainder',async()=>{
  const f=await warehouse();
  try{
    const s=await f.seedStock('GRAY',{usable:'10',thirdParty:'0',damaged:'0'}),o=await f.save('establish_opening_stock',{stockId:s.stockId,sourceRevision:s.revision,sourceSha256:s.sha256,reason:'Opening count.'});
    const opening={recordId:o.recordId,revision:o.revision,sha256:o.sha256};
    const a=await f.save('allocate_stock_lot',{opening,lot:'A',color:'Gray',quantity:'6',evidence:'Label A'});
    assert.equal(a.result.unallocated,'4');assert.equal(a.result.legacyLot,'unknown');
    assert.equal((await f.command('allocate_stock_lot',{opening,lot:'A',color:'Blue',quantity:'1',evidence:'Disputed color'})).statusCode,409);
    const b=await f.save('allocate_stock_lot',{opening,lot:'B',color:'Gray',quantity:'4',evidence:'Label B'});
    assert.equal(b.result.lotQuantity,'4');assert.equal(b.result.unallocated,'0');
    assert.equal((await f.command('allocate_stock_lot',{opening,lot:'C',color:'Gray',quantity:'1',evidence:'Label C'})).statusCode,409);
  }finally{await f.close();}
});

test('P8J attributes five held bundles to two owners then limits each reclaim to its remaining stock',async()=>{
  const f=await warehouse();
  try{
    const s=await f.seedStock(),o=await f.save('establish_opening_stock',{stockId:s.stockId,sourceRevision:s.revision,sourceSha256:s.sha256,reason:'Opening count.'});
    const pin=(e:typeof s)=>({recordId:e.recordId,revision:e.revision,sha256:e.sha256});
    const a=await f.save('assign_consignment_owner',{opening:pin(o),ownerKind:'vendor',ownerName:'TX supply',quantity:'3',evidence:'Vendor tag'});
    const b=await f.save('assign_consignment_owner',{opening:pin(o),ownerKind:'homeowner',ownerName:'A homeowner',quantity:'2',evidence:'Customer tag'});
    assert.equal(a.result.unattributed,'2');assert.equal(b.result.unattributed,'0');
    const reclaim={attribution:pin(b),quantity:'1.5',effectiveDate:'2026-01-15',evidence:'Signed pickup'};
    const r=await f.save('reclaim_consigned_stock',reclaim);assert.equal(r.result.ownerQuantity,'0.5');assert.equal(r.result.quantities.thirdParty,'3.5');
    assert.equal(r.result.quantities.companyOwned,'14');
    assert.equal((await f.command('reclaim_consigned_stock',{...reclaim,quantity:'1',evidence:'Extra pickup'})).statusCode,409);
    const v=await f.save('reclaim_consigned_stock',{...reclaim,attribution:pin(a),quantity:'3',evidence:'Supplier pickup'});
    assert.equal(v.result.quantities.physical,'14.5');assert.equal(v.result.quantities.thirdParty,'0.5');
  }finally{await f.close();}
});

test('P8K availability excludes other condition buckets and deducts each commitment exactly once',async()=>{
  const f=await warehouse();
  try{
    const s=await f.seedStock('AVAILABLE',{quarantined:'1'}),o=await f.save('establish_opening_stock',{stockId:s.stockId,sourceRevision:s.revision,sourceSha256:s.sha256,reason:'Reviewed opening.'});
    const p=(e:typeof s)=>({recordId:e.recordId,revision:e.revision,sha256:e.sha256});
    const input={opening:p(o),committed:'4',commitmentReference:'Job PO 009',effectiveDate:'2026-01-15'};
    const a=await f.save('assess_availability',input);
    assert.equal(a.result.usable,'12');assert.equal(a.result.damaged,'2');assert.equal(a.result.quarantined,'1');assert.equal(a.result.thirdParty,'5');
    assert.equal(a.result.available,'8');assert.equal(a.result.committed,'4');
    const repeat=await f.save('assess_availability',input);assert.equal(repeat.result.available,'8');assert.equal(repeat.result.commitmentChange,'0');
    assert.equal((await f.command('assess_availability',{...input,committed:'9',commitmentReference:'Second job'})).statusCode,409);
    const released=await f.save('release_evidenced_commitment',{assessment:p(a),quantity:'1',effectiveDate:'2026-01-16',evidence:'Job cancelled one unit'});
    assert.equal(released.result.committed,'3');assert.equal(released.result.available,'9');
    const before=await f.save('assess_availability',{opening:p(o),committed:'0',commitmentReference:'Count day inquiry',effectiveDate:'2026-01-10'});
    assert.equal(before.result.available,'12');
  }finally{await f.close();}
});

test('P8L admits an accepted receipt line once, retaining its exact edition and unit without posting money',async()=>{
  const f=await warehouse();
  try{
    const {stockReceiptFixture}=await import('./helpers/warehouse-receipt.js');
    const {receipt,opening:o}=await stockReceiptFixture(f);
    const data={opening:{recordId:o.recordId,revision:o.revision,sha256:o.sha256},receipt,quantity:'10',effectiveDate:'2026-10-18',evidence:'Warehouse ticket 1'};
    assert.equal((await f.command('receive_purchase_stock',{...data,receipt:{...receipt,sha256:'f'.repeat(64)}})).statusCode,409);
    const rs=await Promise.all([f.command('receive_purchase_stock',data,'admin','in-1'),f.command('receive_purchase_stock',data,'admin','in-1')]);
    assert.deepEqual(rs.map(r=>r.statusCode).sort(),[200,201]);const e=rs[0]!.json().event;
    assert.equal(e.result.baseQuantity,'10');assert.equal(e.result.quantities.physical,'10');assert.equal(e.result.remainingSourceQuantity,'0');assert.deepEqual(e.data.receipt,receipt);
    assert.equal(e.financialEffect,'none');assert.equal((await f.command('receive_purchase_stock',{...data,evidence:'Another ticket'})).statusCode,409);
  }finally{await f.close();}
});

test('P8M puts seven received units in the original bin and three in a second bin with a balanced movement',async()=>{
  const f=await warehouse();
  try{
    const {stockReceiptFixture}=await import('./helpers/warehouse-receipt.js'),{position}=await import('../src/stock/operations/balance.js');
    const {receipt,stock,opening}=await stockReceiptFixture(f),p=(e:typeof stock)=>({recordId:e.recordId,revision:e.revision,sha256:e.sha256});
    const b=await f.seedStock('roof',{bin:'B2',unit:'squares',usable:'0',damaged:'0',quarantined:'0',thirdParty:'0'});
    const dest=await f.save('establish_opening_stock',{stockId:b.stockId,sourceRevision:b.revision,sourceSha256:b.sha256,reason:'Bin B2 empty.'});
    const day='2026-10-18',r=await f.save('receive_purchase_stock',{opening:p(opening),receipt,quantity:'10',effectiveDate:day,evidence:'Admit all ten.'});
    const source={receipt:p(r),destination:p(opening),quantity:'7',effectiveDate:day,evidence:'Seven at dock.'};
    assert.equal((await f.save('put_away_receipt',source)).result.remainingToPlace,'3');
    const moved=await f.save('put_away_receipt',{...source,destination:p(dest),quantity:'3',evidence:'Three to B2.'});
    assert.equal(moved.result.destinationQuantity,'3');assert.equal(moved.result.remainingToPlace,'0');
    const stocks=await withScope(f.pool,f.admin,async c=>Promise.all([stock.stockId,b.stockId].map(id=>position({c,ctx:f.admin,branchId:branchAId},id,day))),true);
    assert.deepEqual(stocks.map(s=>s.quantities?.physical),['7','3']);
    assert.equal((await f.command('put_away_receipt',{...source,quantity:'1',evidence:'One extra.'})).statusCode,409);
  }finally{await f.close();}
});

test('P8N a direct job delivery consumes the accepted receipt allowance once and adds zero warehouse stock',async()=>{
  const f=await warehouse();
  try{
    const {stockReceiptFixture}=await import('./helpers/warehouse-receipt.js'),{receipt,opening,job}=await stockReceiptFixture(f,'8');
    const p={recordId:opening.recordId,revision:opening.revision,sha256:opening.sha256},d={receipt,jobId:job,quantity:'8',effectiveDate:'2026-10-18',evidence:'Job policy DD-8 signed delivery.'};
    assert.equal((await f.command('route_direct_to_job',{...d,jobId:{...job,revision:job.revision+1}})).statusCode,409);
    const e=await f.save('route_direct_to_job',d);assert.equal(e.result.baseQuantity,'8');assert.equal(e.result.jobId,job.id);assert.equal(e.result.warehouseQuantity,'0');assert.equal(e.result.effect,undefined);
    assert.equal((await f.command('route_direct_to_job',{...d,evidence:'Duplicate ticket'})).statusCode,409);
    assert.equal((await f.command('receive_purchase_stock',{opening:p,receipt,quantity:'1',effectiveDate:d.effectiveDate,evidence:'Wrong warehouse admission'})).statusCode,409);
  }finally{await f.close();}
});

test('P8O a ten-unit intake keeps eight usable and two damaged and refuses a third damaged unit',async()=>{
  const f=await warehouse();
  try{
    const {stockReceiptFixture}=await import('./helpers/warehouse-receipt.js'),{receipt,opening}=await stockReceiptFixture(f,'8','2');
    const d={opening:{recordId:opening.recordId,revision:opening.revision,sha256:opening.sha256},receipt,quantity:'8',effectiveDate:'2026-10-18',evidence:'Usable intake'};
    await f.save('receive_purchase_stock',d);
    const e=await f.save('receive_damaged_stock',{...d,quantity:'2',evidence:'Torn bundles held.'});
    assert.equal(e.result.quantities.physical,'10');assert.equal(e.result.quantities.usable,'8');assert.equal(e.result.quantities.damaged,'2');
    assert.equal((await f.command('receive_damaged_stock',{...d,quantity:'1',evidence:'Unfounded damage entry'})).statusCode,409);
  }finally{await f.close();}
});

test('P8P authorized consignment title increases company ownership without changing physical stock',async()=>{
  const f=await warehouse();
  try{
    const s=await f.seedStock(),o=await f.save('establish_opening_stock',{stockId:s.stockId,sourceRevision:s.revision,sourceSha256:s.sha256,reason:'Opening.'});
    const p=(e:typeof s)=>({recordId:e.recordId,revision:e.revision,sha256:e.sha256});
    const a=await f.save('assign_consignment_owner',{opening:p(o),ownerKind:'vendor',ownerName:'Supply Co',quantity:'3',evidence:'Tags.'});
    const d={attribution:p(a),quantity:'3',condition:'usable',effectiveDate:'2026-01-15',evidence:'Vendor authorization 26-14'};
    const e=await f.save('release_consignment_title',d,'reviewer');assert.equal(e.result.quantities.physical,'19');assert.equal(e.result.quantities.companyOwned,'17');
    assert.equal(e.result.quantities.thirdParty,'2');assert.equal(e.result.ownerQuantity,'0');
    assert.equal((await f.command('reclaim_consigned_stock',{attribution:p(a),quantity:'1',effectiveDate:d.effectiveDate,evidence:'Stale pickup'})).statusCode,409);
  }finally{await f.close();}
});

test('P8Q quarantining three of eight usable lot units immediately leaves five available',async()=>{
  const f=await warehouse();
  try{
    const s=await f.seedStock('HOLD',{usable:'8',damaged:'0',thirdParty:'0'}),o=await f.save('establish_opening_stock',{stockId:s.stockId,sourceRevision:s.revision,sourceSha256:s.sha256,reason:'Opening.'});
    const opening={recordId:o.recordId,revision:o.revision,sha256:o.sha256};await f.save('allocate_stock_lot',{opening,lot:'LOT-1',color:'Gray',quantity:'8',evidence:'Tag 1'});
    const d={opening,quantity:'3',lot:'LOT-1',effectiveDate:'2026-01-15',reason:'Suspected defect',evidence:'Inspection Q1'};
    assert.equal((await f.command('quarantine_stock',{...d,lot:'OTHER'})).statusCode,409);
    const e=await f.save('quarantine_stock',d);assert.equal(e.result.available,'5');assert.equal(e.result.quantities.quarantined,'3');assert.equal(e.result.quantities.physical,'8');
    assert.equal((await f.command('quarantine_stock',{...d,quantity:'6',evidence:'Q2'})).statusCode,409);
  }finally{await f.close();}
});

test('P8R a partial inspection releases two of three held units and preserves one linked to its hold',async()=>{
  const f=await warehouse();
  try{
    const s=await f.seedStock('HELD',{usable:'8',damaged:'0',thirdParty:'0'}),o=await f.save('establish_opening_stock',{stockId:s.stockId,sourceRevision:s.revision,sourceSha256:s.sha256,reason:'Opening.'});
    const p=(e:typeof s)=>({recordId:e.recordId,revision:e.revision,sha256:e.sha256});
    const h=await f.save('quarantine_stock',{opening:p(o),lot:'unknown',quantity:'3',effectiveDate:'2026-01-15',reason:'Check condition',evidence:'Q1'});
    const d={hold:p(h),quantity:'2',effectiveDate:'2026-01-17',evidence:'Inspector certificate 1'},e=await f.save('release_quarantined_stock',d,'reviewer');
    assert.equal(e.result.quantities.usable,'7');assert.equal(e.result.quantities.quarantined,'1');assert.equal(e.result.remainingHeld,'1');
    assert.equal((await f.command('release_quarantined_stock',{...d,evidence:'Excess certificate'},'reviewer')).statusCode,409);
  }finally{await f.close();}
});

test('P8S recording two damaged stock units changes condition but preserves ownership, physical totals and source evidence',async()=>{
  const f=await warehouse();
  try{
    const s=await f.seedStock(),o=await f.save('establish_opening_stock',{stockId:s.stockId,sourceRevision:s.revision,sourceSha256:s.sha256,reason:'Opening.'});
    const opening={recordId:o.recordId,revision:o.revision,sha256:o.sha256};
    const e=await f.save('record_stock_damage',{opening,lot:'unknown',quantity:'2',effectiveDate:'2026-01-10',reason:'Torn wrap',evidence:'Photo entry 1'});
    assert.equal(e.result.quantities.usable,'10');assert.equal(e.result.quantities.damaged,'4');assert.equal(e.result.quantities.physical,'19');assert.equal(e.result.quantities.companyOwned,'14');
    assert.deepEqual(e.result.stockSource,opening);
  }finally{await f.close();}
});

test('P8T a documented disposal of two damaged units reduces owned and physical balances exactly once',async()=>{
  const f=await warehouse();
  try{
    const s=await f.seedStock(),o=await f.save('establish_opening_stock',{stockId:s.stockId,sourceRevision:s.revision,sourceSha256:s.sha256,reason:'Opening.'});
    const d={source:{recordId:o.recordId,revision:o.revision,sha256:o.sha256},quantity:'2',effectiveDate:'2026-01-20',reason:'Damaged beyond reuse',evidence:'Disposal log 1'};
    const rs=await Promise.all([f.command('scrap_damaged_stock',d,'reviewer','scrap-1'),f.command('scrap_damaged_stock',d,'reviewer','scrap-1')]);
    assert.deepEqual(rs.map(r=>r.statusCode).sort(),[200,201]);const e=rs[0]!.json().event;
    assert.equal(e.result.quantities.physical,'17');assert.equal(e.result.quantities.companyOwned,'12');assert.equal(e.result.quantities.damaged,'0');
    assert.equal((await f.command('scrap_damaged_stock',{...d,quantity:'1',evidence:'Scrap log 2'},'reviewer')).statusCode,409);
  }finally{await f.close();}
});

test('P8U returns two of ten unconsumed units to their actual supplier and retains a traceable balance of eight',async()=>{
  const f=await warehouse();
  try{
    const {stockReceiptFixture}=await import('./helpers/warehouse-receipt.js'),{receipt,opening:o}=await stockReceiptFixture(f);
    const p=(e:typeof o)=>({recordId:e.recordId,revision:e.revision,sha256:e.sha256});
    const r=await f.save('receive_purchase_stock',{opening:p(o),receipt,quantity:'10',effectiveDate:'2026-10-18',evidence:'Warehouse receipt A'});
    const d={receipt:p(r),opening:p(o),quantity:'2',effectiveDate:'2026-10-19',evidence:'Supplier RMA-2'};
    const e=await f.save('return_supplier_stock',d);assert.equal(e.result.remainingReceiptQuantity,'8');assert.equal(e.result.quantities.usable,'8');
    assert.equal(e.result.vendorId,r.result.vendorId);assert.deepEqual(e.data.receipt,p(r));
    assert.equal((await f.command('return_supplier_stock',{...d,quantity:'9',evidence:'Excess return'})).statusCode,409);
  }finally{await f.close();}
});

test('P8V reserves usable stock to an exact job edition without double-deducting previously evidenced demand',async()=>{
  const f=await warehouse();
  try{
    const {warehouseJobStock,opPin}=await import('./helpers/warehouse-job-stock.js'),s=await warehouseJobStock(f);
    await f.save('assess_availability',{opening:opPin(s.opening),committed:'4',commitmentReference:'Demand A',effectiveDate:s.day});
    const r=await s.reserve('4','Demand A');
    assert.equal(r.result.externalCovered,'4');assert.equal(r.result.commitmentChange,'0');assert.equal(r.result.available,'6');
    const input={opening:opPin(s.opening),jobId:s.job,quantity:'7',demandReference:'Demand B',effectiveDate:s.day,dueDate:'2026-10-24'};
    assert.equal((await f.command('reserve_job_stock',input)).statusCode,409);
    const competitors=await Promise.all([f.command('reserve_job_stock',{...input,quantity:'4',demandReference:'C'}),f.command('reserve_job_stock',{...input,quantity:'4',demandReference:'D'})]);
    assert.deepEqual(competitors.map(r=>r.statusCode).sort(),[201,409]);
    assert.equal((await f.command('reserve_job_stock',{...input,jobId:{...s.job,revision:100}})).statusCode,409);
  }finally{await f.close();}
});

test('P8W reducing an open four-unit reservation to three releases one and retains the initial edition',async()=>{
  const f=await warehouse();
  try{
    const {warehouseJobStock,opPin}=await import('./helpers/warehouse-job-stock.js'),s=await warehouseJobStock(f),r=await s.reserve('4');
    const d={reservation:opPin(r),quantity:'3',effectiveDate:s.day,reason:'Revised job demand'};
    const e=await f.save('amend_job_reservation',d);assert.equal(e.result.previousQuantity,'4');assert.equal(e.result.authorizedQuantity,'3');assert.equal(e.result.available,'7');
    assert.equal((await f.command('amend_job_reservation',d)).statusCode,409);
    const history=(await f.get(ops+'/'+r.recordId)).json().items;assert.equal(history.length,2);assert.equal(history[0].result.authorizedQuantity,'4');
  }finally{await f.close();}
});

test('P8X cancelling job demand releases the open commitment and leaves physical stock untouched',async()=>{
  const f=await warehouse();
  try{
    const {warehouseJobStock,opPin}=await import('./helpers/warehouse-job-stock.js'),s=await warehouseJobStock(f),r=await s.reserve('4');
    const d={reservation:opPin(r),effectiveDate:s.day,reason:'Owner cancelled the demand.',evidence:'Job cancellation C1'};
    const e=await f.save('cancel_job_reservation',d);assert.equal(e.result.releasedQuantity,'4');assert.equal(e.result.available,'10');
    assert.equal(e.result.effect,undefined);assert.equal(e.status,'released');assert.equal((await f.command('cancel_job_reservation',d)).statusCode,409);
  }finally{await f.close();}
});

test('P8Y the dated queue finds overdue demand and an extension or release resolves it',async()=>{
  const f=await warehouse();
  try{
    const {warehouseJobStock,opPin}=await import('./helpers/warehouse-job-stock.js'),s=await warehouseJobStock(f),r=await s.reserve('4');
    const q=ops+'/overdue-reservations?cutoff=2026-10-23';assert.equal((await f.get(q)).json().rows[0].jobId,s.job.id);
    assert.equal((await f.get(q.replace('10-23','10-22'))).json().rows.length,0);
    const e=await f.save('resolve_overdue_reservation',{reservation:opPin(r),decision:'extend',effectiveDate:'2026-10-23',dueDate:'2026-10-25',reason:'Crew rescheduled.'});
    assert.equal(e.result.dueDate,'2026-10-25');assert.equal((await f.get(q)).json().rows.length,0);
    const v=await f.save('review_overdue_reservations',{cutoff:'2026-10-26',afterId:''});assert.equal(v.result.rows[0].remaining,'4');
    const released=await f.save('resolve_overdue_reservation',{reservation:opPin(e),decision:'release',effectiveDate:'2026-10-26',dueDate:'2026-10-26',reason:'No further need.'});
    assert.equal(released.result.releasedQuantity,'4');
  }finally{await f.close();}
});

test('P8Z the pick list pins the job and shows each outstanding SKU, bin and exact remaining reservation',async()=>{
  const f=await warehouse();
  try{
    const {warehouseJobStock}=await import('./helpers/warehouse-job-stock.js'),s=await warehouseJobStock(f);
    const r=await s.reserve('4');
    const d={jobId:s.job,cutoff:s.day,afterId:''},e=await f.save('build_job_pick_list',d);
    assert.equal(e.result.rows.length,1);const line=e.result.rows[0];
    assert.equal(line.remaining,'4');assert.equal(line.itemCode,'roof');assert.equal(line.bin,'B4');assert.equal(line.reservation.sha256,r.sha256);
    await f.save('pick_reserved_stock',{reservation:line.reservation,quantity:'1',effectiveDate:s.day,evidence:'Initial pick ticket'});
    const read=await f.get(ops+'/job-pick-list?cutoff='+s.day+'&jobId='+s.job.id+'&jobRevision='+s.job.revision);
    assert.equal(read.json().rows[0].remaining,'3');assert.equal(read.json().rows[0].picked,'1');
    assert.equal((await f.save('build_job_pick_list',{...d,cutoff:'2026-01-01'})).result.rows.length,0);
  }finally{await f.close();}
});

test('P8AA one reservation can pick two units in A and three in B while conserving all five committed units',async()=>{
  const f=await warehouse();
  try{
    const {warehouseJobStock,opPin}=await import('./helpers/warehouse-job-stock.js'),{availability}=await import('../src/stock/operations/availability.js');
    const s=await warehouseJobStock(f),r=await s.reserve('5'),b=await f.seedStock('roof',{bin:'B2',unit:'squares',usable:'3',damaged:'0',quarantined:'0',thirdParty:'0'});
    const o=await f.save('establish_opening_stock',{stockId:b.stockId,sourceRevision:b.revision,sourceSha256:b.sha256,reason:'Three in B2'});
    const d={reservation:opPin(r),sourceBin:opPin(s.opening),quantity:'2',effectiveDate:s.day,evidence:'Pick A'};
    await f.save('pick_from_bin',d);const moved=await f.save('pick_from_bin',{...d,sourceBin:opPin(o),quantity:'3',evidence:'Pick B'});
    assert.equal(moved.result.remainingToPick,'0');assert.deepEqual(moved.data.sourceBin,opPin(o));
    const stocks=await withScope(f.pool,f.admin,async c=>Promise.all([s.stock.stockId,b.stockId].map(id=>availability({c,ctx:f.admin,branchId:branchAId},id,s.day))),true);
    assert.deepEqual(stocks.map(s=>s.committed),['2','3']);assert.deepEqual(stocks.map(s=>s.available),['8','0']);
    const report=await f.save('build_job_pick_list',{jobId:s.job,cutoff:s.day,afterId:''});assert.equal(report.result.rows.length,0);
  }finally{await f.close();}
});

test('P8AB a short pick of three against five preserves two units of uncovered work including zero-found retries',async()=>{
  const f=await warehouse();
  try{
    const {warehouseJobStock,opPin}=await import('./helpers/warehouse-job-stock.js'),s=await warehouseJobStock(f),r=await s.reserve('5');
    const d={reservation:opPin(r),requested:'5',quantity:'3',effectiveDate:s.day,evidence:'Pick sheet A',reason:'Shelf short'};
    const e=await f.save('record_short_pick',d);assert.equal(e.result.uncovered,'2');assert.equal(e.result.remainingToPick,'2');
    const z=await f.save('record_short_pick',{...d,requested:'2',quantity:'0',evidence:'Second verified empty shelf'});
    assert.equal(z.result.remainingToPick,'2');assert.equal(z.result.pickedQuantity,'0');
    const report=await f.save('build_job_pick_list',{jobId:s.job,cutoff:s.day,afterId:''});assert.equal(report.result.rows[0].remaining,'2');
    assert.equal((await f.command('record_short_pick',{...d,requested:'1',quantity:'1'})).statusCode,409);
  }finally{await f.close();}
});

test('P8AC repeated issues deliver four picked units to the proper job cost code and reduce shelf quantity once',async()=>{
  const f=await warehouse();
  try{
    const {warehouseJobStock,opPin}=await import('./helpers/warehouse-job-stock.js'),s=await warehouseJobStock(f),r=await s.reserve('4');
    const pick=await f.save('pick_reserved_stock',{reservation:opPin(r),quantity:'4',effectiveDate:s.day,evidence:'PICK-4'});
    const d={pick:opPin(pick),quantity:'4',costCode:'ROOF-01',effectiveDate:s.day,evidence:'Issue 4'};
    const rs=await Promise.all([f.command('issue_picked_stock',d,'admin','issue-4'),f.command('issue_picked_stock',d,'admin','issue-4')]);
    assert.deepEqual(rs.map(x=>x.statusCode).sort(),[200,201]);const e=rs[0]!.json().event;
    assert.equal(e.result.quantities.usable,'6');assert.equal(e.result.jobId,s.job.id);assert.equal(e.result.costCode,'ROOF-01');
    assert.equal(e.result.layerChanges[0].receiptId,s.admission.recordId);
    assert.equal((await f.command('return_supplier_stock',{receipt:opPin(s.admission),opening:opPin(s.opening),quantity:'7',effectiveDate:s.day,evidence:'Over return'})).statusCode,409);
    assert.equal((await f.command('issue_picked_stock',{...d,quantity:'1',evidence:'Over issue'})).statusCode,409);
  }finally{await f.close();}
});

test('P8AD one undamaged return against four issued restores source inventory and leaves three on the job',async()=>{
  const f=await warehouse();
  try{
    const {warehouseJobStock,opPin}=await import('./helpers/warehouse-job-stock.js'),s=await warehouseJobStock(f),r=await s.reserve('4');
    const pick=await f.save('pick_reserved_stock',{reservation:opPin(r),quantity:'4',effectiveDate:s.day,evidence:'Pick four'});
    const i=await f.save('issue_picked_stock',{pick:opPin(pick),quantity:'4',costCode:'ROOF-01',effectiveDate:s.day,evidence:'Issue four'});
    const d={issue:opPin(i),quantity:'1',effectiveDate:s.day,evidence:'One inspected unused square.'};
    const e=await f.save('return_unused_job_stock',d);assert.equal(e.result.quantities.usable,'7');assert.equal(e.result.remainingOnJob,'3');
    assert.equal(e.result.layerChanges[0].receiptId,s.admission.recordId);assert.equal(e.result.layerChanges[0].quantity,'1');
    assert.equal((await f.command('return_unused_job_stock',{...d,quantity:'4',evidence:'Too many returns'})).statusCode,409);
  }finally{await f.close();}
});

test('P8AE a saved field scan replays under a different request key and concurrent devices cannot issue the last unit twice',async()=>{
  const f=await warehouse();
  try{
    const {warehouseJobStock,opPin}=await import('./helpers/warehouse-job-stock.js'),{randomUUID}=await import('node:crypto'),s=await warehouseJobStock(f),r=await s.reserve('2');
    const pick=await f.save('pick_reserved_stock',{reservation:opPin(r),quantity:'2',effectiveDate:s.day,evidence:'Field pick'});
    const d={pick:opPin(pick),quantity:'1',costCode:'ROOF-01',effectiveDate:s.day,evidence:'Sample scan 1',deviceId:randomUUID(),scanId:randomUUID(),scannedAt:new Date().toISOString()};
    const first=await f.command('replay_field_scan',d);assert.equal(first.statusCode,201,first.body);
    const replay=await f.command('replay_field_scan',d);assert.equal(replay.statusCode,200);assert.equal(replay.json().event.sha256,first.json().event.sha256);
    assert.equal((await f.command('replay_field_scan',{...d,quantity:'2'})).statusCode,409);
    const rs=await Promise.all(['A','B'].map(device=>f.command('replay_field_scan',{...d,deviceId:randomUUID(),scanId:randomUUID(),evidence:'Last unit '+device})));
    assert.deepEqual(rs.map(r=>r.statusCode).sort(),[201,409]);
    const success=rs.find(r=>r.statusCode===201)!;assert.equal(success.json().event.result.quantities.usable,'8');
    const returned=await f.save('return_unused_job_stock',{issue:opPin(success.json().event),quantity:'1',effectiveDate:s.day,evidence:'Returned after scan'});
    assert.equal(returned.result.remainingOnJob,'0');
  }finally{await f.close();}
});

test('P8AF a six-unit transfer request identifies the two distinct stock identities, required date and SKU without moving stock',async()=>{
  const f=await warehouse();
  try{
    const {transferFixture}=await import('./helpers/warehouse-transfer.js'),{opPin}=await import('./helpers/warehouse-job-stock.js'),s=await transferFixture(f);
    assert.equal(s.request.result.requestedQuantity,'6');assert.equal(s.request.result.source.location,'Main warehouse');assert.equal(s.request.result.destination.location,'Crew truck');
    assert.equal(s.request.result.requiredDate,'2026-01-21');assert.equal(s.request.result.effect,undefined);
    assert.equal((await f.command('request_stock_transfer',{...s.request.data,destination:opPin(s.origin),evidence:'Same bin'})).statusCode,409);
  }finally{await f.close();}
});

test('P8AG two independent transfer approvals cannot overcommit the same usable stock',async()=>{
  const f=await warehouse();
  try{
    const {transferFixture}=await import('./helpers/warehouse-transfer.js'),{opPin}=await import('./helpers/warehouse-job-stock.js'),s=await transferFixture(f,'8');
    const second=await f.save('request_stock_transfer',{...s.request.data,evidence:'Request B'});
    const data={request:opPin(s.request),quantity:'6',effectiveDate:s.day,reason:'Approve part of the request.'};
    assert.equal((await f.command('approve_stock_transfer',data)).statusCode,409);
    const rs=await Promise.all([f.command('approve_stock_transfer',data,'reviewer'),f.command('approve_stock_transfer',{...data,request:opPin(second)},'reviewer')]);
    assert.deepEqual(rs.map(r=>r.statusCode).sort(),[201,409]);const e=rs.find(r=>r.statusCode===201)!.json().event;
    assert.equal(e.result.available,'4');assert.equal(e.result.unapprovedQuantity,'2');
  }finally{await f.close();}
});

test('P8AH dispatching four of six debits origin stock, creates four in transit and retains two approved units',async()=>{
  const f=await warehouse();
  try{
    const {transferFixture}=await import('./helpers/warehouse-transfer.js'),{opPin}=await import('./helpers/warehouse-job-stock.js'),s=await transferFixture(f),a=await s.approve(),e=await s.ship(a,'4');
    assert.equal(e.result.quantities.usable,'6');assert.equal(e.result.transitChange,'4');assert.equal(e.result.remainingToDispatch,'2');
    assert.equal((await f.command('dispatch_stock_transfer',{approval:opPin(a),quantity:'3',effectiveDate:s.day,evidence:'Oversalued manifest'})).statusCode,409);
    const last=await s.ship(a,'2','Second dispatch');assert.equal(last.result.remainingToDispatch,'0');
  }finally{await f.close();}
});

test('P8AI four dispatched units remain visible in transit without counting them again at either location',async()=>{
  const f=await warehouse();
  try{
    const {transferFixture}=await import('./helpers/warehouse-transfer.js'),{position}=await import('../src/stock/operations/balance.js'),s=await transferFixture(f),a=await s.approve(),ship=await s.ship(a,'4');
    const e=await f.save('review_stock_in_transit',{cutoff:s.day,afterId:''}),row=e.result.rows[0];
    assert.equal(row.inTransit,'4');assert.equal(row.origin,'Main warehouse');assert.equal(row.destination,'Crew truck');assert.equal(row.events.at(-1).sha256,ship.sha256);
    const stocks=await withScope(f.pool,f.admin,async c=>Promise.all([s.from.stockId,s.to.stockId].map(id=>position({c,ctx:f.admin,branchId:branchAId},id,s.day))),true);
    assert.equal(stocks[0]!.quantities?.companyOwned,'6');assert.equal(stocks[1]!.quantities?.companyOwned,'0');
    assert.equal((await f.get(ops+'/in-transit?cutoff=2026-01-14')).json().rows.length,0);
  }finally{await f.close();}
});

test('P8AJ an independent receiver accepts three of four and leaves one company unit in transit',async()=>{
  const f=await warehouse();
  try{
    const {transferFixture}=await import('./helpers/warehouse-transfer.js'),{opPin}=await import('./helpers/warehouse-job-stock.js'),s=await transferFixture(f),a=await s.approve(),ship=await s.ship(a,'4');
    const data={shipment:opPin(ship),quantity:'3',effectiveDate:s.day,evidence:'Crew receipt 3'};
    assert.equal((await f.command('receive_stock_transfer',data)).statusCode,409);
    const e=await f.save('receive_stock_transfer',data,'reviewer');assert.equal(e.result.quantities.usable,'3');assert.equal(e.result.remainingInTransit,'1');
    assert.equal((await f.command('receive_stock_transfer',{...data,quantity:'2',evidence:'Too many.'},'reviewer')).statusCode,409);
    assert.equal((await f.get(ops+'/in-transit?cutoff='+s.day)).json().rows[0].received,'3');
  }finally{await f.close();}
});

test('transfer custody preserves the supplier receipt layer at destination even after unrelated stock replenishes the origin',async()=>{
  const f=await warehouse();
  try{
    const {stockReceiptFixture}=await import('./helpers/warehouse-receipt.js'),{opPin}=await import('./helpers/warehouse-job-stock.js');
    const s=await stockReceiptFixture(f,'6'),day='2026-10-18';
    const admission=await f.save('receive_purchase_stock',{opening:opPin(s.opening),receipt:s.receipt,quantity:'6',effectiveDate:day,evidence:'First lot of six'});
    const truck=await f.seedStock('roof',{location:'Crew truck',unit:'squares',usable:'0',damaged:'0',quarantined:'0',thirdParty:'0'});
    const dest=await f.save('establish_opening_stock',{stockId:truck.stockId,sourceRevision:truck.revision,sourceSha256:truck.sha256,reason:'Empty truck.'});
    const request=await f.save('request_stock_transfer',{source:opPin(s.opening),destination:opPin(dest),quantity:'6',effectiveDate:day,requiredDate:day,evidence:'Send six'});
    const a=await f.save('approve_stock_transfer',{request:opPin(request),quantity:'6',effectiveDate:day,reason:'Approved six'},'reviewer');
    const ship=await f.save('dispatch_stock_transfer',{approval:opPin(a),quantity:'6',effectiveDate:day,evidence:'First manifest'});
    await f.save('receive_stock_transfer',{shipment:opPin(ship),quantity:'6',effectiveDate:day,evidence:'All six received'},'reviewer');
    const native=s.receiptSource,extra=(await native.create({...native.data,packingSlipRef:'SECOND-DELIVERY',lines:[{...native.data.lines[0]!,received:'4',damaged:'0',rejected:'0'}]},'second-native-receipt')).result.record;
    await native.accept(extra.id,1,'second-native-approval');
    const row=(await f.get(ops+'/receipt-lines')).json().items.find((r:{id:string})=>r.id===extra.id);
    await f.save('receive_purchase_stock',{opening:opPin(s.opening),receipt:{recordId:row.id,revision:row.revision,sha256:row.sha256,lineKey:s.receipt.lineKey},
      quantity:'4',effectiveDate:day,evidence:'Second unrelated delivery'});
    const d={opening:opPin(s.opening),receipt:opPin(admission),quantity:'2',effectiveDate:day,evidence:'Original receipt return'};
    assert.equal((await f.command('return_supplier_stock',d)).statusCode,409);
    const returned=await f.save('return_supplier_stock',{...d,opening:opPin(dest)});
    assert.equal(returned.result.remainingReceiptQuantity,'4');assert.equal(returned.result.quantities.usable,'4');
  }finally{await f.close();}
});

test('P8AK an investigated shortage stays in transit until an independent outcome locates it',async()=>{
  const f=await warehouse();
  try{
    const {transferFixture}=await import('./helpers/warehouse-transfer.js'),{opPin}=await import('./helpers/warehouse-job-stock.js'),s=await transferFixture(f),a=await s.approve(),ship=await s.ship(a,'4');
    await f.save('receive_stock_transfer',{shipment:opPin(ship),quantity:'3',effectiveDate:s.day,evidence:'Three received'},'reviewer');
    const shortage=await f.save('report_transfer_shortage',{shipment:opPin(ship),quantity:'1',custodianId:f.counter.subject,effectiveDate:s.day,evidence:'Count observed one missing'});
    const row=(await f.get(ops+'/in-transit?cutoff='+s.day)).json().rows[0];assert.equal(row.shortage,'1');assert.equal(row.inTransit,'1');
    assert.equal((await f.command('receive_stock_transfer',{shipment:opPin(ship),quantity:'1',effectiveDate:s.day,evidence:'Bypass investigation'},'reviewer')).statusCode,409);
    const d={shortage:opPin(shortage),quantity:'1',outcome:'found_destination',effectiveDate:s.day,evidence:'Located behind load'};
    assert.equal((await f.command('resolve_transfer_shortage',d)).statusCode,409);
    const done=await f.save('resolve_transfer_shortage',d,'reviewer');assert.equal(done.result.quantities.physical,'4');assert.equal(done.result.remainingShortage,'0');
  }finally{await f.close();}
});

test('P8AL five received against four shipped records an unmatched unit and admits it only against another shipment',async()=>{
  const f=await warehouse();
  try{
    const {transferFixture}=await import('./helpers/warehouse-transfer.js'),{opPin}=await import('./helpers/warehouse-job-stock.js'),s=await transferFixture(f),a=await s.approve(),first=await s.ship(a,'4');
    await f.save('receive_stock_transfer',{shipment:opPin(first),quantity:'4',effectiveDate:s.day,evidence:'Four on ticket'},'reviewer');
    const excess=await f.save('report_transfer_overdelivery',{shipment:opPin(first),quantity:'1',effectiveDate:s.day,evidence:'Fifth bundle in delivery'},'reviewer');
    assert.equal(excess.result.admittedQuantity,'0');assert.equal(excess.result.effect,undefined);
    const d={overdelivery:opPin(excess),sourceShipment:opPin(first),quantity:'1',effectiveDate:s.day,evidence:'Second dispatch matches'};
    assert.equal((await f.command('match_transfer_overdelivery',d,'reviewer')).statusCode,409);
    const secondRequest=await f.save('request_stock_transfer',{...s.request.data,quantity:'2',evidence:'Separate transfer to the same receiving bin'});
    const secondApproval=await f.save('approve_stock_transfer',{request:opPin(secondRequest),quantity:'2',effectiveDate:s.day,reason:'Two units from another transfer.'},'reviewer');
    const second=await s.ship(secondApproval,'2','Second transfer manifest');
    const matched=await f.save('match_transfer_overdelivery',{...d,sourceShipment:opPin(second)},'reviewer');assert.equal(matched.result.unmatchedQuantity,'0');assert.equal(matched.result.quantities.usable,'5');
    assert.equal((await f.command('match_transfer_overdelivery',{...d,sourceShipment:opPin(second),evidence:'Another match'},'reviewer')).statusCode,409);
  }finally{await f.close();}
});

test('P8AM four dispatched units can arrive as three usable and one damaged with carrier evidence',async()=>{
  const f=await warehouse();
  try{
    const {transferFixture}=await import('./helpers/warehouse-transfer.js'),{opPin}=await import('./helpers/warehouse-job-stock.js'),s=await transferFixture(f),a=await s.approve(),ship=await s.ship(a,'4');
    const d={shipment:opPin(ship),usable:'3',damaged:'1',effectiveDate:s.day,evidence:'Carrier exception sheet 1'};
    assert.equal((await f.command('receive_transfer_damage',{...d,damaged:'2'},'reviewer')).statusCode,409);
    const e=await f.save('receive_transfer_damage',d,'reviewer');assert.equal(e.result.quantities.usable,'3');assert.equal(e.result.quantities.damaged,'1');
    assert.equal(e.result.remainingInTransit,'0');assert.equal(e.result.quantities.physical,'4');
  }finally{await f.close();}
});

test('P8AN two refused units remain in transit until independent origin receipt restores the physical stock',async()=>{
  const f=await warehouse();
  try{
    const {transferFixture}=await import('./helpers/warehouse-transfer.js'),{opPin}=await import('./helpers/warehouse-job-stock.js'),s=await transferFixture(f),a=await s.approve(),ship=await s.ship(a,'2');
    const refused=await f.save('refuse_stock_transfer',{shipment:opPin(ship),quantity:'2',effectiveDate:s.day,evidence:'Truck refused.'},'reviewer');
    let row=(await f.get(ops+'/in-transit?cutoff='+s.day)).json().rows[0];assert.equal(row.refused,'2');assert.equal(row.inTransit,'2');
    const d={refusal:opPin(refused),quantity:'2',effectiveDate:s.day,evidence:'Origin signed off.'};
    assert.equal((await f.command('receive_refused_transfer',d,'reviewer')).statusCode,409);
    const returned=await f.save('receive_refused_transfer',d);assert.equal(returned.result.quantities.usable,'10');assert.equal(returned.result.remainingInTransit,'0');
  }finally{await f.close();}
});

test('P8AO reconciles six dispatched as three delivered, two returned and one in transit at cutoff',async()=>{
  const f=await warehouse();
  try{
    const {transferFixture}=await import('./helpers/warehouse-transfer.js'),{opPin}=await import('./helpers/warehouse-job-stock.js'),s=await transferFixture(f),a=await s.approve(),ship=await s.ship(a,'6');
    await f.save('receive_stock_transfer',{shipment:opPin(ship),quantity:'3',effectiveDate:s.day,evidence:'Three delivered'},'reviewer');
    const r=await f.save('refuse_stock_transfer',{shipment:opPin(ship),quantity:'2',effectiveDate:s.day,evidence:'Two refused'},'reviewer');
    const proof=await f.save('receive_refused_transfer',{refusal:opPin(r),quantity:'2',effectiveDate:s.day,evidence:'Origin accepted'});
    const e=await f.save('reconcile_stock_transfer',{transfer:opPin(s.request),cutoff:s.day});
    assert.deepEqual([e.result.dispatched,e.result.received,e.result.returned,e.result.inTransit],['6','3','2','1']);
    assert.ok(e.result.snapshotSources.some((x:{sha256:string})=>x.sha256===proof.sha256));
    const report=(await f.get(ops+'/transfer-reconciliation?cutoff='+s.day)).json();
    assert.equal(report.financialEffect,'none');assert.equal(report.rows[0].transfer.sha256,s.request.sha256);
    assert.equal((await f.command('reconcile_stock_transfer',{transfer:opPin(s.request),cutoff:'2026-01-01'})).statusCode,409);
  }finally{await f.close();}
});

test('P8AP independent stocking policies keep the yard at ten through thirty and allow a different truck target',async()=>{
  const f=await warehouse();
  try{
    const {transferFixture}=await import('./helpers/warehouse-transfer.js'),{opPin}=await import('./helpers/warehouse-job-stock.js'),s=await transferFixture(f);
    const d={opening:opPin(s.origin),minimum:'10',maximum:'30',effectiveDate:s.day,evidence:'Yard usage history'};
    assert.equal((await f.command('propose_stocking_levels',{...d,maximum:'9'})).statusCode,409);
    const yard=await f.save('propose_stocking_levels',d),truck=await f.save('propose_stocking_levels',{...d,opening:opPin(s.dest),minimum:'2',maximum:'6'});
    const accept=(v:typeof yard)=>f.save('approve_stocking_levels',{proposal:opPin(v),reason:'Checked location volume.'},'reviewer');
    assert.equal((await accept(yard)).result.maximum,'30');assert.equal((await accept(truck)).result.maximum,'6');
  }finally{await f.close();}
});

test('P8AQ five supplier weekdays from Monday reproduces next Monday using the captured supplier terms',async()=>{
  const f=await warehouse();
  try{
    const {stockReceiptFixture}=await import('./helpers/warehouse-receipt.js'),{opPin}=await import('./helpers/warehouse-job-stock.js'),s=await stockReceiptFixture(f),v=s.receiptSource.vendor;
    const terms=await f.save('set_supplier_lead_time',{vendor:{id:v.id,revision:v.revision},days:5,calendar:'weekdays',evidence:'Supplier confirmation.'});
    const quote=await f.save('estimate_supplier_arrival',{terms:opPin(terms),orderDate:'2026-01-05'});assert.equal(quote.result.expectedArrival,'2026-01-12');
    const allDays=await f.save('set_supplier_lead_time',{vendor:{id:v.id,revision:v.revision},days:5,calendar:'calendar_days',evidence:'Seven-day delivery terms.'});
    assert.equal((await f.save('estimate_supplier_arrival',{terms:opPin(allDays),orderDate:'2026-01-05'})).result.expectedArrival,'2026-01-10');
    assert.equal((await f.command('set_supplier_lead_time',{vendor:{id:v.id,revision:100},days:5,calendar:'weekdays',evidence:'Obsolete supplier.'})).statusCode,409);
  }finally{await f.close();}
});

test('P8AR a six-unit seasonal hold on twenty protects fourteen uncommitted units through expiry',async()=>{
  const f=await warehouse();
  try{
    const {warehouseJobStock,opPin}=await import('./helpers/warehouse-job-stock.js'),{availability}=await import('../src/stock/operations/availability.js'),s=await warehouseJobStock(f);
    const st=await f.seedStock('SEASON',{usable:'20',damaged:'0',thirdParty:'0'}),o=await f.save('establish_opening_stock',{stockId:st.stockId,sourceRevision:st.revision,sourceSha256:st.sha256,reason:'Holiday stock.'});
    const d={opening:opPin(o),jobId:s.job,quantity:'6',effectiveDate:s.day,expiresOn:'2026-10-28',evidence:'Seasonal installation schedule'};
    const e=await f.save('reserve_seasonal_stock',d);assert.equal(e.result.available,'14');
    const read=(day:string)=>withScope(f.pool,f.admin,c=>availability({c,ctx:f.admin,branchId:branchAId},st.stockId,day),true);
    assert.equal((await read('2026-10-28')).available,'14');assert.equal((await read('2026-10-29')).available,'20');
    assert.equal((await f.command('reserve_seasonal_stock',{...d,quantity:'15',evidence:'Overlapping excess'})).statusCode,409);
  }finally{await f.close();}
});

test('P8AS forecasts two native scheduled jobs, covers their commitments once and rejects duplicate work-package lines',async()=>{
  const f=await warehouse();
  try{
    const {warehousePlanning}=await import('./helpers/warehouse-planning.js'),{opPin}=await import('./helpers/warehouse-job-stock.js'),s=await warehousePlanning(f);
    const first=s.need(s.plans[0]!,'5');await f.save('record_scheduled_material_need',first);await f.save('record_scheduled_material_need',s.need(s.plans[1]!,'4'));
    assert.equal((await f.command('record_scheduled_material_need',{...first,evidence:'Re-entered list'})).statusCode,409);
    await f.save('reserve_job_stock',{opening:opPin(s.opening),jobId:s.firstJob,quantity:'3',demandReference:'Scheduled job material',effectiveDate:s.day,dueDate:s.through});
    const r=await f.save('forecast_scheduled_demand',{opening:opPin(s.opening),cutoff:s.day,through:s.through});
    assert.equal(r.result.rows.length,2);assert.deepEqual([r.result.scheduled,r.result.covered,r.result.uncovered],['9','3','6']);
  }finally{await f.close();}
});

test('P8AT seven usable plus three confirmed inbound suggests ten against twenty while disputed inbound stays excluded',async()=>{
  const f=await warehouse();
  try{
    const {warehouseReplenishment}=await import('./helpers/warehouse-replenishment.js'),{opPin}=await import('./helpers/warehouse-job-stock.js'),s=await warehouseReplenishment(f);
    const first=await f.save('suggest_stock_replenishment',s.data);assert.deepEqual([first.result.available,first.result.confirmedInbound,first.result.requiredQuantity],['7','3','10']);
    await f.save('refuse_stock_transfer',{shipment:opPin(s.shipment),quantity:'2',effectiveDate:s.day,evidence:'Two refused at dock'},'reviewer');
    const changed=await f.save('suggest_stock_replenishment',s.data);assert.deepEqual([changed.result.confirmedInbound,changed.result.requiredQuantity],['1','12']);
  }finally{await f.close();}
});

test('P8AU preserves a ten-unit net requirement and proposes two six-unit supplier packs with two extra',async()=>{
  const f=await warehouse();
  try{
    const {warehouseReplenishment}=await import('./helpers/warehouse-replenishment.js'),{opPin}=await import('./helpers/warehouse-job-stock.js'),s=await warehouseReplenishment(f);
    const need=await f.save('suggest_stock_replenishment',s.data),proposed=await f.save('propose_unit_conversion',{stockId:s.to.stockId,sourceRevision:s.to.revision,sourceSha256:s.to.sha256,fromUnit:'pack',basePerUnit:'6',evidence:'Vendor pack label'});
    const approved=await f.save('approve_unit_conversion',{proposal:opPin(proposed),reason:'Checked supplier pack.'},'reviewer');
    const d={suggestion:opPin(need),conversion:opPin(approved),evidence:'Commercial pack listing'};
    const r=await f.save('size_supplier_pack_proposal',d);assert.deepEqual([r.result.requiredQuantity,r.result.packs,r.result.proposedQuantity,r.result.overage],['10','2','12','2']);
    assert.equal((await f.command('size_supplier_pack_proposal',{...d,conversion:opPin(proposed)})).statusCode,409);
  }finally{await f.close();}
});

test('P8AV an independent specification decision gates issue of a named substitute and fulfills the scheduled shortage once',async()=>{
  const f=await warehouse();
  try{
    const {warehousePlanning}=await import('./helpers/warehouse-planning.js'),{opPin}=await import('./helpers/warehouse-job-stock.js'),s=await warehousePlanning(f);
    const line=await f.save('record_scheduled_material_need',s.need(s.plans[0]!,'16')),alt=await f.seedStock('ALT',{usable:'8',damaged:'0',thirdParty:'0'});
    const o=await f.save('establish_opening_stock',{stockId:alt.stockId,sourceRevision:alt.revision,sourceSha256:alt.sha256,reason:'Equivalent stock held.'});
    const p=await f.save('propose_stock_substitute',{requirement:opPin(line),substitute:opPin(o),quantity:'4',effectiveDate:s.day,specification:'Roof detail A, edition 2',evidence:'Alternative listing E2'});
    const issue={approval:opPin(p),quantity:'3',effectiveDate:s.day,evidence:'Job ticket 3'};assert.equal((await f.command('issue_approved_substitute',issue)).statusCode,409);
    const d={proposal:opPin(p),decision:'approved',reason:'Checked current equivalence listing against roof detail.'};assert.equal((await f.command('review_stock_substitute',d)).statusCode,409);
    const a=await f.save('review_stock_substitute',d,'reviewer'),r=await f.save('issue_approved_substitute',{...issue,approval:opPin(a)});assert.equal(r.result.quantities.usable,'5');assert.equal(r.result.jobId,s.firstJob.id);
    assert.equal((await f.command('issue_approved_substitute',{...issue,approval:opPin(a),quantity:'2',evidence:'Additional issue'})).statusCode,409);
    const report=await f.save('forecast_scheduled_demand',{opening:opPin(s.opening),cutoff:s.day,through:s.through});assert.equal(report.result.covered,'3');
  }finally{await f.close();}
});

test('P8AW compares actual certified lots against native job demand, excludes a wrong color and shows the selected lot evidence',async()=>{
  const f=await warehouse();
  try{
    const {warehousePlanning}=await import('./helpers/warehouse-planning.js'),{opPin}=await import('./helpers/warehouse-job-stock.js'),s=await warehousePlanning(f);
    const need=await f.save('record_scheduled_material_need',s.need(s.plans[0]!,'3'));
    const cert=async(lot:string,color:string)=>{const l=await f.save('allocate_stock_lot',{opening:opPin(s.opening),lot,color,quantity:'5',evidence:lot+' label'}),c=await f.save('record_lot_warranty',{lot:opPin(l),warranty:'Roof 30',certificate:lot+' manufacturer listing',expiresOn:'2028-01-01'});
      return f.save('verify_lot_warranty',{certificate:opPin(c),reason:'Compared packaging and manufacturer listing.'},'reviewer');};
    const a=await cert('Lot A','Slate'),b=await cert('Lot B','Brown'),d={requirement:opPin(need),lot:'Lot A',color:'Slate',warranty:'Roof 30',specification:'Roof color schedule D',candidateA:opPin(a),candidateB:opPin(b),cutoff:s.day};
    const r=await f.save('compare_lot_compatibility',d);assert.equal(r.result.selected.recordId,a.data.lot.recordId);assert.match(r.result.rows[1].reason,/Color mismatch/);
    assert.equal((await f.save('compare_lot_compatibility',{...d,warranty:'Different program'})).result.selected,null);
  }finally{await f.close();}
});

test('P8AX a five-foot cut from an eight-foot identified offcut with zero kerf preserves its three-foot tagged balance',async()=>{
  const f=await warehouse();
  try{
    const {warehouseJobStock,opPin}=await import('./helpers/warehouse-job-stock.js'),s=await warehouseJobStock(f),stock=await f.seedStock('FLASH',{unit:'ft',usable:'8',damaged:'0',thirdParty:'0'});
    const o=await f.save('establish_opening_stock',{stockId:stock.stockId,sourceRevision:stock.revision,sourceSha256:stock.sha256,reason:'Measured flashing.'});
    const p=await f.save('propose_offcut_reuse_rule',{opening:opPin(o),use:'Edge flashing',minimumLength:'1',kerf:'0',specification:'Cutting rule Rev 1'}),a=await f.save('approve_offcut_reuse_rule',{rule:opPin(p),reason:'Approved straight cut.'},'reviewer');
    const piece=await f.save('register_measured_offcut',{opening:opPin(o),rule:opPin(a),tag:'F-08',length:'8',effectiveDate:s.day,evidence:'Measured by tape'});
    const d={piece:opPin(piece),jobId:s.job,use:'Edge flashing',length:'5',effectiveDate:s.day,evidence:'Job cut ticket 5'},r=await f.save('cut_offcut_for_job',d);
    assert.deepEqual([r.result.remainingLength,r.result.tag,r.result.quantities.usable],['3','F-08','3']);assert.equal((await f.command('cut_offcut_for_job',{...d,piece:opPin(r)})).statusCode,409);
    assert.equal((await f.command('cut_offcut_for_job',d)).statusCode,409);
  }finally{await f.close();}
});

test('P8AY approves obsolete lots and reduces open quantity only with a real scrap movement or an individually allocated supplier return',async()=>{
  const f=await warehouse();
  try{
    const {warehouseJobStock,opPin}=await import('./helpers/warehouse-job-stock.js'),s=await warehouseJobStock(f,'10');
    const lot=await f.save('allocate_stock_lot',{opening:opPin(s.opening),lot:'OLD',color:'Gray',quantity:'9',evidence:'Obsolete label'});
    const review=async(method:string,q:string)=>{const p=await f.save('propose_surplus_disposition',{lot:opPin(lot),method,quantity:q,effectiveDate:s.day,reason:'Superseded finish.'});
      return f.save('review_surplus_disposition',{proposal:opPin(p),decision:'approved',reason:'Checked obsolete lot and destination.'},'reviewer');};
    const a=await review('scrap','4'),d={disposition:opPin(a),quantity:'2',effectiveDate:s.day,evidence:'Waste ticket 23'};
    const r=await f.save('scrap_surplus_stock',d);assert.equal(r.result.openQuantity,'2');assert.equal(r.result.quantities.usable,'8');assert.equal((await f.command('scrap_surplus_stock',{...d,disposition:opPin(r)})).statusCode,409);
    const ret=await review('supplier_return','3'),extra=await review('supplier_return','2'),movement=await f.save('return_supplier_stock',{receipt:opPin(s.admission),opening:opPin(s.opening),quantity:'3',effectiveDate:s.day,evidence:'Supplier pickup confirmed'});
    const m={disposition:opPin(ret),movement:opPin(movement),quantity:'3',effectiveDate:s.day,evidence:'Lot OLD on supplier receipt'};
    const linked=await f.save('link_surplus_movement',m);assert.equal(linked.status,'completed');assert.equal(linked.result.effect,undefined);
    assert.equal((await f.command('link_surplus_movement',{...m,disposition:opPin(extra),quantity:'1'})).statusCode,409);
  }finally{await f.close();}
});

test('P8AZ requires a second controller, preserves dated cost policies and pins the assigned SKU class',async()=>{
  const f=await warehouse();
  try{
    const stock=await f.seedStock(),sp={stockId:stock.stockId,sourceRevision:stock.revision,sourceSha256:stock.sha256};
    const p=(e:Record<string,any>)=>({recordId:e.recordId,revision:e.revision,sha256:e.sha256});
    const draft={itemClass:'Laminated shingles',method:'moving_average',effectiveDate:'2026-01-01',evidence:'Controller policy IC-01'};
    const proposal=await f.save('propose_stock_cost_policy',draft),review={proposal:p(proposal),review:'Approved under the pilot policy.'};
    assert.equal((await f.command('approve_stock_cost_policy',review)).statusCode,409);
    const policy=await f.save('approve_stock_cost_policy',review,'reviewer');
    assert.equal(policy.result.method,'moving_average');
    const classification=await f.save('classify_stock_sku',{...sp,policy:p(policy),effectiveDate:'2026-01-02',evidence:'SKU card 425'});
    assert.equal(classification.result.itemClass,'Laminated shingles');
    assert.equal((await f.command('classify_stock_sku',{...sp,policy:p(policy),effectiveDate:'2025-12-31',evidence:'Invalid prior date'})).statusCode,409);
    assert.equal((await f.command('propose_stock_cost_policy',{...draft,method:'unapproved'})).statusCode,400);
    assert.equal((await f.get(ops+'/'+policy.recordId,'counter')).statusCode,403);
    const nextDraft=await f.save('propose_stock_cost_policy',{...draft,effectiveDate:'2026-02-01',evidence:'Controller policy IC-02'});
    const next=await f.save('approve_stock_cost_policy',{proposal:p(nextDraft),review:'Confirmed February effective date.'},'reviewer');
    assert.notEqual(next.result.identity,policy.result.identity);
    assert.equal((await f.get(ops+'/'+classification.recordId)).json().latest.data.policy.sha256,policy.sha256);
    const quantity=[];
    for(const s of [stock,await f.seedStock('AZ-PHYSICAL-2')]){
      quantity.push((await f.save('establish_opening_stock',{stockId:s.stockId,sourceRevision:s.revision,sourceSha256:s.sha256,reason:'Count verified in branch.'})).recordId);
    }
    const restrictedAction='propose_stock_cost_policy',key='az-verified-finance-replay',input={...draft,itemClass:'Private supplier class'},role='reviewer';
    const saved=await f.command(restrictedAction,input,role,key);assert.equal(saved.statusCode,201,saved.body);
    const privateId=saved.json().event.recordId,detail=ops+'/'+privateId;
    assert.equal((await f.get('/v1/finance-foundation',role)).statusCode,200);
    assert.equal((await f.get(detail,role)).statusCode,200);
    assert.equal((await f.command(restrictedAction,input,role,key)).statusCode,200);
    const full=await materialReceiptManifest(f.db.pool,f.reviewer);assert.ok(full.inventoryOperations?.some(e=>e.event.recordId===privateId));
    assert.ok(f.reviewer.branchIds.length>=2);
    // Keep the original session token while the real organization's roster narrows the user's branch scope.
    await withScope(f.db.owner,f.reviewer,c=>c.query('UPDATE roof_ops.identity_member SET branch_ids=$2 WHERE id=$1',[f.reviewer.subject,[branchAId]]));
    assert.equal((await f.get('/v1/finance-foundation',role)).statusCode,403);
    assert.equal((await f.get(detail,role)).statusCode,404);
    assert.equal((await f.command(restrictedAction,input,role,key)).statusCode,403);
    const forms=(await f.get(ops+'/forms',role)).json().forms.map((v:{action:string})=>v.action);
    assert.ok(!forms.includes(restrictedAction));assert.ok(forms.includes('establish_opening_stock'));
    assert.deepEqual((await f.get(ops+'?action='+restrictedAction,role)).json().items,[]);
    const listed=[];let cursor='';do{
      const page=(await f.get(ops+'?limit=1'+(cursor?'&afterId='+cursor:''),role)).json();
      listed.push(...page.items.map((e:{recordId:string})=>e.recordId));cursor=page.nextAfterId;
    }while(cursor);
    assert.deepEqual(listed.sort(),[...quantity].sort());assert.equal((await f.get(ops+'/'+quantity[0],role)).statusCode,200);
    const limited=await materialReceiptManifest(f.db.pool,f.reviewer);
    assert.deepEqual(limited.inventoryOperations?.map(e=>e.event.recordId).sort(),[...quantity].sort());
    assert.equal((await f.get(detail)).statusCode,200);
    // Warehouse access alone also keeps quantities visible when the branch roster covers the full entity.
    await withScope(f.db.owner,f.reviewer,c=>c.query("UPDATE roof_ops.identity_member SET branch_ids=$2,grants=array_remove(grants,'finance:read') WHERE id=$1",[f.reviewer.subject,f.reviewer.branchIds]));
    assert.equal((await f.get(detail,role)).statusCode,404);assert.equal((await f.get(ops+'/'+quantity[0],role)).statusCode,200);
  }finally{await f.close();}
});

test('P8BA values only the documented owned opening and prevents duplicate opening value',async()=>{
  const f=await warehouse();
  try{
    const stock=await f.seedStock('TEST-BA',{usable:'10',damaged:'0',thirdParty:'3'});
    const sp={stockId:stock.stockId,sourceRevision:stock.revision,sourceSha256:stock.sha256};
    const p=(e:typeof stock)=>({recordId:e.recordId,revision:e.revision,sha256:e.sha256});
    const base=await f.save('establish_opening_stock',{...sp,reason:'Fresh warehouse opening'});
    const draft=await f.save('propose_stock_cost_policy',{itemClass:'Roof materials',method:'moving_average',effectiveDate:'2026-01-01',evidence:'IC-1'});
    const policy=await f.save('approve_stock_cost_policy',{proposal:p(draft),review:'Controller approved.'},'reviewer');
    const classification=await f.save('classify_stock_sku',{...sp,policy:p(policy),effectiveDate:'2026-01-02',evidence:'Warehouse SKU card'});
    const data={opening:p(base),classification:p(classification),supportedQuantity:'10',amountCents:'100000',evidence:'Ten owned bundles at USD 100 each.'};
    assert.equal((await f.command('value_opening_stock',{...data,supportedQuantity:'13'})).statusCode,409);
    const valued=await f.save('value_opening_stock',data);
    assert.equal(valued.result.stockValueCents,'100000');assert.equal(valued.result.valueEffect.quantityChange,'10');
    assert.equal((await f.command('value_opening_stock',data)).statusCode,409);
  }finally{await f.close();}
});

test('P8BB values an admitted receipt at the sourced unit price exactly once',async()=>{
  const f=await warehouse();
  try{
    const {stockReceiptFixture}=await import('./helpers/warehouse-receipt.js');
    const {receipt,stock,opening}=await stockReceiptFixture(f);
    const pin=(e:typeof stock)=>({recordId:e.recordId,revision:e.revision,sha256:e.sha256});
    const sp={stockId:stock.stockId,sourceRevision:stock.revision,sourceSha256:stock.sha256};
    const proposed=await f.save('propose_stock_cost_policy',{itemClass:'Shingles',method:'moving_average',effectiveDate:'2026-01-01',evidence:'POL-ROOF'});
    const policy=await f.save('approve_stock_cost_policy',{proposal:pin(proposed),review:'Approved policy.'},'reviewer');
    const classified=await f.save('classify_stock_sku',{...sp,policy:pin(policy),effectiveDate:'2026-01-02',evidence:'Vendor SKU roof'});
    const intake=await f.save('receive_purchase_stock',{opening:pin(opening),receipt,quantity:'10',effectiveDate:'2026-10-18',evidence:'Receipt ticket 2'});
    const data={receipt:pin(intake),classification:pin(classified),unitCostCents:'10000',evidence:'Supplier acknowledgment PO-V-11'};
    const valued=await f.save('value_provisional_receipt',data);
    assert.equal(valued.result.provisionalCents,'100000');assert.equal(valued.result.baseQuantity,'10');
    assert.equal(valued.result.valueEffect.amountChangeCents,'100000');
    assert.equal((await f.command('value_provisional_receipt',data)).statusCode,409);
    const {movementBin,putValue,sendValue,carryValue}=await import('./helpers/warehouse-movement-value.js'),dest=await movementBin(f,opening);
    const move=await putValue(f,intake,dest,'2');assert.equal(move.valued.result.carriedCents,'20000');
    assert.equal((await f.command('carry_stock_movement_cost',{movement:pin(move.physical),evidence:'Repeated physical placement'})).statusCode,409);
    const day=intake.result.effectiveDate,{shipment,valued:sent}=await sendValue(f,opening,dest,'5',day);
    assert.equal(sent.result.valueEffects[shipment.recordId].quantityChange,'5');
    const arrived=await f.save('receive_stock_transfer',{shipment:pin(shipment),quantity:'2',effectiveDate:day,evidence:'Two arrived.'},'reviewer');
    assert.equal((await carryValue(f,arrived)).result.carriedCents,'20000');
    const refusal=await f.save('refuse_stock_transfer',{shipment:pin(shipment),quantity:'1',effectiveDate:day,evidence:'One refused.'},'reviewer');
    const returned=await f.save('receive_refused_transfer',{refusal:pin(refusal),quantity:'1',effectiveDate:day,evidence:'Driver returned one.'});
    assert.equal((await carryValue(f,returned)).result.toPoolId,opening.stockId);
    const missing=await f.save('report_transfer_shortage',{shipment:pin(shipment),quantity:'2',effectiveDate:day,custodianId:f.counter.subject,evidence:'Two initially missing.'});
    const resolve=(outcome:string)=>f.save('resolve_transfer_shortage',{shortage:pin(missing),quantity:'1',outcome,effectiveDate:day,evidence:outcome},'reviewer');
    assert.equal((await carryValue(f,await resolve('found_destination'))).result.toPoolId,dest.stockId);
    const loss=await carryValue(f,await resolve('confirmed_loss'));assert.equal(loss.result.toPoolId,null);assert.equal(loss.result.lossCents,'10000');
    assert.equal(loss.result.sourceQuantitiesByStock[shipment.recordId][intake.recordId],'-1000');
    const excess=await f.save('report_transfer_overdelivery',{shipment:pin(shipment),quantity:'1',effectiveDate:day,evidence:'One extra at receiving.'},'reviewer');
    const extra=await sendValue(f,opening,dest,'3',day,'Second verified consignment');
    const matched=await f.save('match_transfer_overdelivery',{overdelivery:pin(excess),sourceShipment:pin(extra.shipment),quantity:'1',effectiveDate:day,evidence:'Matched second manifest.'},'reviewer');
    assert.equal((await carryValue(f,matched)).result.fromPoolId,extra.shipment.recordId);
    const damaged=await f.save('receive_transfer_damage',{shipment:pin(extra.shipment),usable:'1',damaged:'1',effectiveDate:day,evidence:'Carrier inspected remaining two.'},'reviewer');
    const costed=await carryValue(f,damaged);assert.equal(costed.result.carriedCents,'20000');assert.equal(costed.result.sourceQuantitiesByStock[dest.stockId][intake.recordId],'2000');
  }finally{await f.close();}
});

test('P8BC reconciles the net material portion of a matching accepted supplier bill only once',async()=>{
  const f=await warehouse();
  try{
    const {supplierStockFixture}=await import('./helpers/warehouse-value-finance.js');
    const midnight=new Date();midnight.setUTCHours(0,1,0,0);
    const {texasAccountingDay}=await import('./helpers/cost-fixture.js');
    const a=await supplierStockFixture(f,false,undefined,midnight.toISOString()),v=a.provisional;
    assert.equal(a.document.data.accountingDate,texasAccountingDay(midnight.toISOString()));
    assert.notEqual(a.document.data.accountingDate,midnight.toISOString().slice(0,10));
    const data={provisional:{recordId:v.recordId,revision:v.revision,sha256:v.sha256},billLine:a.billLine,review:'Matched PO, item and supplier bill line.'};
    const gross=BigInt(a.line.baseCents)-BigInt(a.line.discountCents),difference=gross-BigInt(v.result.provisionalCents);
    assert.equal((await f.command('reconcile_stock_purchase_price',{...data,billLine:{...a.billLine,sha256:'a'.repeat(64)}})).statusCode,409);
    const {movementBin,putValue,sendValue}=await import('./helpers/warehouse-movement-value.js'),dest=await movementBin(f,a.opening);
    await putValue(f,a.intake,dest,'0.5');const {shipment}=await sendValue(f,a.opening,dest,'0.5',a.document.data.accountingDate);
    const accepted=await f.save('reconcile_stock_purchase_price',data,'reviewer');
    assert.equal(accepted.result.invoiceMaterialCents,String(gross));assert.equal(accepted.result.differenceCents,String(difference));
    assert.equal(accepted.result.inventoryChangeCents,String(difference));assert.equal(accepted.result.issuedCostChangeCents,'0');
    const pools=accepted.result.inventoryByPool;assert.equal(BigInt(pools[a.opening.stockId]),difference/2n);
    assert.ok(BigInt(pools[dest.stockId])>0n&&BigInt(pools[shipment.recordId])>0n);
    assert.equal(BigInt(pools[a.opening.stockId])+BigInt(pools[dest.stockId])+BigInt(pools[shipment.recordId]),difference);
    assert.equal((await f.command('reconcile_stock_purchase_price',data)).statusCode,409);
    const {assertPayableStockScope}=await import('./helpers/warehouse-source-scope.js');
    await assertPayableStockScope(f,accepted,a.document.id);
  }finally{await f.close();}
});

test('P8BD splits all supplier freight over two distinct receipts by their chosen weights and rejects reuse',async()=>{
  const f=await warehouse();
  try{
    const {supplierStockFixture}=await import('./helpers/warehouse-value-finance.js'),{opPin:p}=await import('./helpers/warehouse-job-stock.js');
    const s=await supplierStockFixture(f),second=await f.save('receive_purchase_stock',{opening:p(s.opening),receipt:s.intake.data.receipt,
      quantity:'1',effectiveDate:s.document.data.accountingDate,evidence:'Second warehouse delivery'});
    const v=await f.save('value_provisional_receipt',{receipt:p(second),classification:p(s.classification),unitCostCents:'1000',evidence:'Supplier rate for second delivery'});
    const data={billLine:s.billLine,lines:[{receipt:p(s.provisional),weight:'1'},{receipt:p(v),weight:'2'}],evidence:'Unit weights on freight schedule'};
    assert.ok(BigInt(s.line.freightCents)>0n);
    const duplicate={...data,lines:[data.lines[0],data.lines[0]]};
    assert.ok((await f.command('allocate_stock_freight',duplicate)).statusCode>=400);
    const {movementBin,putValue}=await import('./helpers/warehouse-movement-value.js'),dest=await movementBin(f,s.opening);
    await putValue(f,s.intake,dest,'1');
    const result=(await f.save('allocate_stock_freight',data,'reviewer')).result,charge=BigInt(s.line.freightCents);
    assert.equal(BigInt(result.allocations[0].allocatedCents),(charge+1n)/3n);
    assert.equal(BigInt(result.allocations[1].allocatedCents),charge-(charge+1n)/3n);
    assert.equal(result.inventoryChangeCents,String(charge));assert.equal(result.issuedCostChangeCents,'0');
    assert.ok(BigInt(result.valueEffects[dest.stockId].amountChangeCents)>0n);
    assert.equal(BigInt(result.valueEffects[dest.stockId].amountChangeCents)+BigInt(result.valueEffects[s.opening.stockId].amountChangeCents),charge);
    assert.equal((await f.command('allocate_stock_freight',data)).statusCode,409);
  }finally{await f.close();}
});

test('P8BE five units issued from ten at ten dollars and ten at fourteen cost sixty dollars once',async()=>{
  const f=await warehouse();
  try{
    const {valuedWarehouse}=await import('./helpers/warehouse-value-flow.js'),s=await valuedWarehouse(f),v=await s.issue('5');
    assert.equal(v.cost.result.issueCostCents,'6000');assert.equal(v.cost.result.remainingValueCents,'18000');
    assert.equal(v.issued.result.quantities.companyOwned,'15');assert.equal(v.cost.result.jobId,s.source.job.id);
    assert.equal((await f.command('value_moving_average_issue',v.data)).statusCode,409);
    const {movementBin,putValue}=await import('./helpers/warehouse-movement-value.js'),{opPin:p}=await import('./helpers/warehouse-job-stock.js');
    const bin=await movementBin(f,s.opening),move=await putValue(f,s.received,bin,'2');assert.equal(move.valued.result.carriedCents,'2400');
    const reserve=await f.save('reserve_job_stock',{opening:p(bin),jobId:s.source.job,quantity:'1',demandReference:'Second rack issue',effectiveDate:s.day,dueDate:s.day});
    const pick=await f.save('pick_reserved_stock',{reservation:p(reserve),quantity:'1',effectiveDate:s.day,evidence:'Rack ticket.'});
    const issue=await f.save('issue_picked_stock',{pick:p(pick),quantity:'1',costCode:'roof',effectiveDate:s.day,evidence:'Rack dispatch.'});
    const cost=await f.save('value_moving_average_issue',{issue:p(issue),classification:p(s.classification),evidence:'Rack moving average.'});
    assert.equal(cost.result.issueCostCents,'1200');assert.equal(cost.result.sourceQuantities[s.received.recordId],'-1000');
  }finally{await f.close();}
});

test('P8BF an unused unit restores the twelve dollar original issue rate after the pool average rises to fourteen',async()=>{
  const f=await warehouse();
  try{
    const {valuedWarehouse}=await import('./helpers/warehouse-value-flow.js'),{opPin:p}=await import('./helpers/warehouse-job-stock.js');
    const s=await valuedWarehouse(f,'8','8'),v=await s.issue('4');
    assert.equal(v.cost.result.issueCostCents,'4800');
    await s.admit('2','2600','Additional expensive stock');
    const returned=await f.save('return_unused_job_stock',{issue:p(v.issued),quantity:'1',effectiveDate:s.day,evidence:'Crew unused stock return'});
    const data={returned:p(returned),cost:p(v.cost),evidence:'Original job issue and return tag'};
    const r=await f.save('value_unused_job_return',data);
    assert.equal(r.result.returnCostCents,'1200');assert.equal(r.result.remainingValueCents,'20800');
    assert.equal((await f.command('value_unused_job_return',data)).statusCode,409);
  }finally{await f.close();}
  const mixed=await warehouse();try{
    const {valuedWarehouse}=await import('./helpers/warehouse-value-flow.js'),{opPin:p}=await import('./helpers/warehouse-job-stock.js');
    const s=await valuedWarehouse(mixed,'1','1',1000n,'1000'),second=await s.admit('1','1601','Second accepted pallet');
    const issued=await s.issue('3'),returns=[];
    for(const reference of ['Crew truck A','Crew truck B','Opening stock from trailer']){
      returns.push(await mixed.save('return_unused_job_stock',{issue:p(issued.issued),quantity:'1',effectiveDate:s.day,evidence:reference}));
    }
    const sources=[s.received.recordId,second.received.recordId,s.opening.recordId],expected=['1200','1201','1200'];let total=0n;
    for(const i of [2,1,0]){
      const valued=await mixed.save('value_unused_job_return',{returned:p(returns[i]!),cost:p(issued.cost),evidence:'Matched individual crew ticket'});
      assert.deepEqual(valued.result.sourceQuantities,{[sources[i]!]:'1000'});
      assert.equal(valued.result.returnCostCents,expected[i]);total+=BigInt(valued.result.returnCostCents);
    }
    assert.equal(String(total),issued.cost.result.issueCostCents);
  }finally{await mixed.close();}
});

test('P8BG returning two of ten units at one hundred dollars leaves eight and eight hundred dollars',async()=>{
  const f=await warehouse();
  try{
    const {valuedWarehouse}=await import('./helpers/warehouse-value-flow.js'),{opPin:p}=await import('./helpers/warehouse-job-stock.js');
    const s=await valuedWarehouse(f,'0','10',0n,'10000');
    const {movementBin,putValue}=await import('./helpers/warehouse-movement-value.js'),dest=await movementBin(f,s.opening);
    await putValue(f,s.received,dest,'10');
    const returned=await f.save('return_supplier_stock',{receipt:p(s.received),opening:p(dest),quantity:'2',effectiveDate:s.day,evidence:'Supplier return docket'});
    const data={receipt:p(s.provisional),returned:p(returned)};
    const r=await f.save('value_supplier_stock_return',data,'reviewer');
    assert.equal(returned.result.quantities.companyOwned,'8');assert.equal(r.result.returnCostCents,'20000');assert.equal(r.result.remainingValueCents,'80000');
    assert.equal(r.stockId,dest.stockId);assert.equal(r.result.sourceQuantities[s.received.recordId],'-2000');
    assert.equal((await f.command('value_supplier_stock_return',data)).statusCode,409);
  }finally{await f.close();}
  const mixed=await warehouse();try{
    const {valuedWarehouse}=await import('./helpers/warehouse-value-flow.js'),{opPin:p}=await import('./helpers/warehouse-job-stock.js');
    const s=await valuedWarehouse(mixed,'10','10',1000n,'1400');
    const {movementBin,putValue}=await import('./helpers/warehouse-movement-value.js'),dest=await movementBin(mixed,s.opening);
    const moved=await putValue(mixed,s.received,dest,'10');assert.equal(moved.valued.result.carriedCents,'12000');
    const returned=await mixed.save('return_supplier_stock',{receipt:p(s.received),opening:p(dest),quantity:'10',effectiveDate:s.day,evidence:'Returning entire identified receipt.'});
    const v=await mixed.save('value_supplier_stock_return',{returned:p(returned),receipt:p(s.provisional)},'reviewer');
    assert.equal(v.result.returnCostCents,'14000');assert.equal(v.result.stockCarryingReliefCents,'12000');assert.equal(v.result.carryingVarianceCents,'-2000');assert.equal(v.result.remainingValueCents,'0');
  }finally{await mixed.close();}
});

test('P8BH accepts partial supplier credit, limits it on both sides and preserves the unallocated balance',async()=>{
  const {supplierPriceCreditRelief}=await import('../src/stock/operations/price-credit-relief.js');
  const credit=(amount:string,eligible:string,before:string)=>({priceCreditCents:amount,eligibleQuantity:eligible,priorSupplierReturnQuantity:before});
  const split=[credit('1','3','0'),credit('1','3','0')];
  let used=0n;
  for(const [index,expected] of [1n,0n,1n].entries()){
    const share=supplierPriceCreditRelief(split,3000n,BigInt(index)*1000n,1000n,2n,used);
    assert.equal(share.relief,expected);used+=share.relief;
  }
  assert.equal(used,2n);
  const first=credit('3','3','0'),later=credit('1','2','1');
  assert.equal(supplierPriceCreditRelief([first],3000n,0n,1000n,5n,0n).relief,1n);
  assert.equal(supplierPriceCreditRelief([first,later],3000n,1000n,1000n,5n,1n).relief,1n);
  assert.equal(supplierPriceCreditRelief([first,later],3000n,2000n,1000n,5n,2n).relief,2n);
  const f=await warehouse();
  try{
    const {supplierStockFixture}=await import('./helpers/warehouse-value-finance.js'),{opPin:p}=await import('./helpers/warehouse-job-stock.js');
    const s=await supplierStockFixture(f,true);
    const returned=await f.save('return_supplier_stock',{receipt:p(s.intake),opening:p(s.opening),quantity:s.line.quantity,effectiveDate:s.document.data.accountingDate,evidence:'Returned goods on invoice'});
    const cost=await f.save('value_supplier_stock_return',{returned:p(returned),receipt:p(s.provisional)},'reviewer');
    const d={credit:s.billLine,claim:p(cost),amountCents:'1500',reference:'Apply first piece'};
    const saved=await f.save('allocate_inventory_supplier_credit',d,'reviewer');
    assert.equal(saved.result.outstandingClaimCents,'500');
    assert.equal((await f.command('allocate_inventory_supplier_credit',{...d,amountCents:'501',reference:'Excess application'})).statusCode,409);
    const end=await f.save('allocate_inventory_supplier_credit',{...d,amountCents:'500',reference:'Final application'},'reviewer');
    assert.equal(end.result.outstandingClaimCents,'0');assert.equal(BigInt(saved.result.remainingCreditCents)-500n,BigInt(end.result.remainingCreditCents));
    assert.equal((await f.command('allocate_inventory_supplier_credit',d)).statusCode,409);
  }finally{await f.close();}
  const mixed=await warehouse();try{
    const {supplierStockFixture}=await import('./helpers/warehouse-value-finance.js'),{opPin:p}=await import('./helpers/warehouse-job-stock.js');
    const {sendValue,movementBin,carryValue}=await import('./helpers/warehouse-movement-value.js');
    const {acceptedInventoryCredit}=await import('./helpers/warehouse-credit.js');
    const s=await supplierStockFixture(mixed),day=s.document.data.accountingDate,from=s.opening,to=await movementBin(mixed,from);
    const {shipment}=await sendValue(mixed,from,to,'0.5',day);
    const price=await mixed.save('reconcile_stock_purchase_price',{provisional:p(s.provisional),billLine:s.billLine,review:'Matched invoice and price claim'},'reviewer');
    const creditPin=await acceptedInventoryCredit(mixed,s);
    async function supplierReturn(bin:typeof from,quantity:string,evidence:string){
      const shipped=await mixed.save('return_supplier_stock',{receipt:p(s.intake),opening:p(bin),quantity,effectiveDate:day,evidence});
      return mixed.save('value_supplier_stock_return',{returned:p(shipped),receipt:p(s.provisional)},'reviewer');
    }
    const grossReturn=await supplierReturn(from,'0.5','Returned before price credit'),apply={credit:creditPin,claim:p(price),reference:'Supplier overcharge'};
    assert.equal(grossReturn.result.returnCostCents,'1238');assert.equal(grossReturn.result.embeddedPricePremiumCents,'738');
    assert.equal((await mixed.command('allocate_inventory_supplier_credit',{...apply,amountCents:'2213'},'reviewer')).statusCode,409);
    const net=await mixed.save('allocate_inventory_supplier_credit',{...apply,amountCents:'2212'},'reviewer');
    assert.equal(net.result.eligibleQuantity,'1.5');assert.equal(net.result.outstandingClaimCents,'0');assert.equal(net.result.inventoryChangeCents,'-2212');
    assert.equal(net.result.valueEffects[shipment.recordId].amountChangeCents,'-737');assert.equal(net.result.issuedCostChangeCents,'0');
    const remainder=await supplierReturn(from,'1','Return from remaining yard stock');assert.equal(remainder.result.returnCostCents,'1000');
    const received=await mixed.save('receive_stock_transfer',{shipment:p(shipment),quantity:'0.5',effectiveDate:day,evidence:'Second warehouse receiving ticket'},'reviewer');
    await carryValue(mixed,received);const last=await supplierReturn(to,'0.5','Return from second warehouse');assert.equal(last.result.returnCostCents,'500');
    assert.equal(BigInt(net.result.priceCreditCents)+BigInt(last.result.returnCostCents)+BigInt(remainder.result.returnCostCents)+BigInt(grossReturn.result.returnCostCents),BigInt(price.result.invoiceMaterialCents));
    const settlement=await mixed.save('allocate_inventory_supplier_credit',{credit:creditPin,claim:p(grossReturn),amountCents:'1238',reference:'Settle existing return claim'},'reviewer');
    assert.equal(settlement.result.priceCreditCents,'0');assert.equal(settlement.result.valueEffects,undefined);
    // A second purchase order can reuse the same job, vendor and line key. Its warehouse return needs its own supplier credit.
    const {purchasingCommand,purchasingRead}=await import('../src/purchasing/service.js'),{issuanceCommand,runIssue}=await import('../src/purchasing/issuance.js');
    const {materialReceiptCommand,materialReceiptRead}=await import('../src/material-receipts/service.js'),n=s.native,db=mixed.db.pool;
    const otherOrder=(await purchasingCommand(db,n.ctx,'order','create',{...n.input,terms:{...n.input.terms,title:'Second delivery to the same job'}},'bh-second-order')).result.record;
    await purchasingCommand(db,n.ctx,'order','submit',{reason:'Review a second delivery'},'bh-order-submit',otherOrder.id,1);
    const submitted:any=await purchasingRead(db,n.ctx,'order','get',{id:otherOrder.id});
    await purchasingCommand(db,mixed.reviewer,'order','prepare',{reason:'Independent second delivery check',sha256:submitted.sha256},'bh-order-prepare',otherOrder.id,2);
    const prepared:any=await purchasingRead(db,n.ctx,'order','get',{id:otherOrder.id});
    const authorization=(await issuanceCommand(db,n.authorizer,n.options,'authorize',otherOrder.id,3,{...n.authInput,sha256:prepared.sha256},'bh-order-authorize')).result.issue;
    await issuanceCommand(db,n.authorizer,n.options,'enqueue',authorization.id,1,{reason:'Second synthetic supplier order'},'bh-order-enqueue');
    const ack=(await runIssue(db,n.worker,n.options,authorization.id)).issue!,physical:any=await materialReceiptRead(db,n.writer,'get',{id:n.physical.id});
    const rec=(await materialReceiptCommand(db,n.writer,'create',{issueId:ack.id,sourceRevision:ack.revision,data:{...physical.data,
      packingSlipRef:'BH-OTHER-SLIP',lines:[{...physical.data.lines[0],received:'1',damaged:'0',rejected:'0'}]}},'bh-other-receipt')).result.record;
    await materialReceiptCommand(db,n.writer,'submit',{reason:'Independent shipment checked'},'bh-receipt-submit',rec.id,1);
    const review:any=await materialReceiptRead(db,n.writer,'get',{id:rec.id});
    await materialReceiptCommand(db,mixed.reviewer,'accept',{reason:'Second receipt checked',sha256:review.sha256,acknowledgeDiscrepancies:true},'bh-receipt-accept',rec.id,2);
    const item=(await mixed.get(ops+'/receipt-lines')).json().items.find((r:{id:string})=>r.id===rec.id);
    const intake=await mixed.save('receive_purchase_stock',{opening:p(from),receipt:{recordId:item.id,revision:item.revision,sha256:item.sha256,lineKey:'roof'},quantity:'1',effectiveDate:day,evidence:'Second order intake'});
    const prov=await mixed.save('value_provisional_receipt',{receipt:p(intake),classification:p(s.classification),unitCostCents:'1000',evidence:'Second order receipt cost'});
    const shipped=await mixed.save('return_supplier_stock',{receipt:p(intake),opening:p(from),quantity:'1',effectiveDate:day,evidence:'Second order supplier return'});
    const secondClaim=await mixed.save('value_supplier_stock_return',{returned:p(shipped),receipt:p(prov)},'reviewer');
    const unmatched=await mixed.command('allocate_inventory_supplier_credit',{credit:creditPin,claim:p(secondClaim),amountCents:'100',reference:'Wrong purchase order'},'reviewer');
    assert.equal(unmatched.statusCode,409,unmatched.body);assert.match(unmatched.body,/original purchase order/);
  }finally{await mixed.close();}
});

test('P8BI traces three fifths of late supplier freight to the issuing job without valuing the stock twice',async()=>{
  const f=await warehouse();
  try{
    const {supplierStockFixture}=await import('./helpers/warehouse-value-finance.js'),{opPin:p}=await import('./helpers/warehouse-job-stock.js');
    const s=await supplierStockFixture(f),date=s.document.data.accountingDate;
    const {createRecord}=await import('../src/commands/receipt.js'),other=(await createRecord(f.db.pool,s.native.writer,{kind:'jobs',key:'freight-second-job',
      payload:{branchId:s.native.job.branchId,customerId:s.native.job.customerId,propertyId:s.native.job.propertyId,number:'FRT-2',name:'Second roof freight job'}})).result.record;
    const {movementBin,putValue}=await import('./helpers/warehouse-movement-value.js'),dest=await movementBin(f,s.opening);
    await putValue(f,s.intake,dest,'0.8');
    async function charge(bin:typeof dest,job:typeof other,quantity:string){
      const jobId={id:job.id,revision:job.revision};
      const reservation=await f.save('reserve_job_stock',{opening:p(bin),jobId,quantity,demandReference:'BI crew '+job.number,effectiveDate:date,dueDate:date});
      const pick=await f.save('pick_reserved_stock',{reservation:p(reservation),quantity,effectiveDate:date,evidence:'BI pick'});
      const issue=await f.save('issue_picked_stock',{pick:p(pick),quantity,effectiveDate:date,costCode:'roof',evidence:'BI job issue'});
      return f.save('value_moving_average_issue',{issue:p(issue),classification:p(s.classification),evidence:'BI original job cost'});
    }
    const cost=await charge(dest,s.native.job,'0.8'),second=await charge(s.opening,other,'0.4');
    const freight=await f.save('allocate_stock_freight',{billLine:s.billLine,lines:[{receipt:p(s.provisional),weight:'1'}],evidence:'Entire freight charge relates to this delivery'},'reviewer');
    const data={freight:p(freight),receipt:p(s.provisional),review:'Trace late charge against original issue'};
    const result=(await f.save('attribute_late_landed_cost',data,'reviewer')).result;
    assert.equal(result.heldQuantity,'0.8');assert.equal(result.issuedQuantity,'1.2');assert.equal(result.inventoryCents,'40');
    assert.equal(result.issuedCents,'60');assert.equal(result.jobAllocations[0].sources[0].sha256,cost.sha256);
    assert.equal(result.jobAllocations[0].jobId,s.native.job.id);assert.equal(result.jobAllocations[0].amountCents,'40');
    assert.equal(result.jobAllocations[1].sources[0].sha256,second.sha256);assert.equal(result.jobAllocations[1].jobId,other.id);assert.equal(result.jobAllocations[1].amountCents,'20');assert.equal(result.valueEffect,undefined);
    assert.equal((await f.command('attribute_late_landed_cost',data)).statusCode,409);
  }finally{await f.close();}
});

test('P8BJ the authorized shortage of two units at twelve dollars reduces inventory carrying value by twenty-four dollars once',async()=>{
  const f=await warehouse();
  try{
    const {opPin:p}=await import('./helpers/warehouse-job-stock.js');
    const stock=await f.seedStock('COUNT-COST',{usable:'12',damaged:'0',thirdParty:'0'}),sp={stockId:stock.stockId,sourceRevision:stock.revision,sourceSha256:stock.sha256};
    const opening=await f.save('establish_opening_stock',{...sp,reason:'Opening stock card'});
    const prop=await f.save('propose_stock_cost_policy',{itemClass:'Counted stock',method:'moving_average',effectiveDate:'2026-01-01',evidence:'Stock policy'});
    const policy=await f.save('approve_stock_cost_policy',{proposal:p(prop),review:'Reviewed policy'},'reviewer');
    const cls=await f.save('classify_stock_sku',{...sp,policy:p(policy),effectiveDate:'2026-01-02',evidence:'Verified classification'});
    await f.save('value_opening_stock',{opening:p(opening),classification:p(cls),supportedQuantity:'12',amountCents:'14400',evidence:'Opening rates'},'reviewer');
    const a=await f.recount(stock,'counter','10'),b=await f.recount(stock,'counter2','10');
    const settled=await f.save('adjudicate_recounts',{first:p(a),second:p(b),decision:'first',reason:'Both independent counters found ten.'});
    const proposal=await f.save('propose_quantity_adjustment',{adjudication:p(settled),bookQuantity:'12',bookReference:'Opening stock card',reason:'Two units missing.'});
    const adjustment=await f.save('approve_quantity_adjustment',{proposal:p(proposal),reason:'Independent shortage review'},'reviewer');
    const data={adjustment:p(adjustment),classification:p(cls),review:'Approved moving-average shortage basis'};
    const cost=await f.save('value_stock_count_adjustment',data,'reviewer');
    assert.equal(cost.result.adjustmentCents,'-2400');assert.equal(cost.result.remainingValueCents,'12000');
    assert.equal((await f.command('value_stock_count_adjustment',data)).statusCode,409);
  }finally{await f.close();}
});

test('P8BK hands the sixty-dollar issue to its native job once and holds overlapping supplier cost out of the combined total',async()=>{
  const f=await warehouse();
  try{
    const {opPin:p}=await import('./helpers/warehouse-job-stock.js'),{valuedWarehouse}=await import('./helpers/warehouse-value-flow.js');
    const {applyStockIntake}=await import('../src/job-costs/inventory-intake-math.js');
    const s=await valuedWarehouse(f),v=await s.issue('5'),data={source:p(v.cost),evidence:'Issue reconciled and delivered to job control.'};
    const handoff=await f.save('handoff_inventory_job_cost',data,'reviewer');
    const path='/v1/jobs/'+s.source.job.id+'/inventory-cost-intake';
    const response=await f.get(path);assert.equal(response.statusCode,200,response.body);
    const r=response.json().items[0];assert.equal(r.jobId,s.source.job.id);assert.equal(r.amountCents,'6000');assert.equal(r.sha256,handoff.sha256);
    const code={reviewedCandidateCents:'0'},rows=applyStockIntake([r],[],()=>code);assert.equal(rows[0]!.status,'included');assert.equal(code.reviewedCandidateCents,'6000');
    const overlapping={id:'existing',revision:1,packet:{source:{effective:{snapshot:{data:{operationalRefs:[{kind:'receipt',id:s.source.receipt.recordId}],lines:[{key:'materials',purchaseLineKey:s.source.receipt.lineKey}]}}}},
      calculation:{lines:[{costCode:'roof',sourceLineKey:'materials'}]}}};
    const matched=applyStockIntake([r],[overlapping],()=>code);assert.equal(matched[0]!.countedCents,'0');assert.equal(code.reviewedCandidateCents,'6000');
    assert.equal((await f.command('handoff_inventory_job_cost',data)).statusCode,409);
    assert.notEqual((await f.get(path,'counter')).statusCode,200);
  }finally{await f.close();}
});

test('P8BL preserves the previous closed stock packet and records a late supplier price in the accepted open period exactly once',async()=>{
  const f=await warehouse();
  try{
    const {closedStockFixture}=await import('./helpers/warehouse-closed-period.js'),{opPin:p}=await import('./helpers/warehouse-job-stock.js');
    const s=await closedStockFixture(f);
    const closed=await f.save('seal_stock_valuation_cutoff',{opening:p(s.opening),cutoff:s.end,evidence:'Prior close reviewed'},'reviewer');
    const d={cutoff:p(closed),provisional:p(s.provisional),billLine:s.billLine,effectiveDate:s.day,review:'Late bill reconciled in open financial period.'};
    assert.equal((await f.command('correct_closed_inventory_cost',{...d,effectiveDate:s.end})).statusCode,409);
    const r=await f.save('correct_closed_inventory_cost',d,'reviewer');
    assert.equal(r.result.sealedValueCents,s.provisional.result.provisionalCents);assert.equal(r.result.valueEffect.day,s.day);
    assert.equal(r.result.differenceCents,String(BigInt(s.line.baseCents)-BigInt(s.line.discountCents)-BigInt(s.provisional.result.provisionalCents)));
    const retained=(await f.get(ops+'/'+closed.recordId)).json().latest;assert.equal(retained.sha256,closed.sha256);
    assert.equal((await f.command('correct_closed_inventory_cost',d)).statusCode,409);
    assert.equal((await f.command('reconcile_stock_purchase_price',{provisional:p(s.provisional),billLine:s.billLine,review:'Duplicate price request'})).statusCode,409);
    const {acceptedInventoryCredit}=await import('./helpers/warehouse-credit.js'),credit=await acceptedInventoryCredit(f,s);
    const recovery=await f.save('allocate_inventory_supplier_credit',{credit,claim:p(r),amountCents:'200',reference:'Open-period price credit for closed receipt'},'reviewer');
    assert.equal(recovery.result.effectiveDate,s.day);assert.equal(recovery.result.inventoryChangeCents,'-200');
    assert.equal((await f.get(ops+'/'+closed.recordId)).json().latest.sha256,closed.sha256);
  }finally{await f.close();}
});

test('P8BM compares the branch USD eight-hundred-dollar stock value to an independent 805-dollar control at the same cutoff',async()=>{
  const f=await warehouse();
  const {financialCutoff}=await import('../src/stock/operations/stock-value-math.js'),{texasAccountingDay}=await import('./helpers/cost-fixture.js');
  assert.throws(()=>financialCutoff('2026-05-01','2026-04-30T23:59:59.999Z'));
  assert.equal(financialCutoff('2026-05-01','2026-05-01T00:00:00.000Z'),'2026-05-01');assert.equal(texasAccountingDay('2026-05-01T00:00:00.000Z'),'2026-04-30');
  try{
    const {stockControlFixture}=await import('./helpers/warehouse-control.js'),s=await stockControlFixture(f);
    assert.equal((await f.command('reconcile_stock_gl_control',s.data)).statusCode,409);
    const {movementBin,sendValue}=await import('./helpers/warehouse-movement-value.js'),dest=await movementBin(f,s.opening);
    const {shipment}=await sendValue(f,s.opening,dest,'3',s.day);
    const r=await f.save('reconcile_stock_gl_control',s.data,'reviewer');
    assert.equal(r.result.stockValueCents,'80000');assert.equal(r.result.differenceCents,'500');assert.equal(r.result.unvaluedPositions,0);
    assert.ok(r.result.rows.some((row:{stockId:string;quantity:string})=>row.stockId===s.stock.stockId&&row.quantity==='5'));
    const transit=r.result.rows.find((row:any)=>row.stockId===shipment.recordId);assert.equal(transit.poolKind,'in_transit');assert.equal(transit.valueCents,'30000');assert.equal(transit.ownedQuantity,'3');
    assert.equal(r.result.disposition,'needs_review');assert.equal((await f.command('reconcile_stock_gl_control',s.data,'reviewer')).statusCode,409);
  }finally{await f.close();}
});

test('P8BN traces five dollars to the original stock movement and external control and rejects over-explaining',async()=>{
  const f=await warehouse();
  try{
    const {stockControlFixture}=await import('./helpers/warehouse-control.js'),{opPin:p}=await import('./helpers/warehouse-job-stock.js'),s=await stockControlFixture(f);
    const report=await f.save('reconcile_stock_gl_control',s.data,'reviewer');
    const data={report:p(report),stockId:s.stock.stockId,cause:'timing',amountCents:'300',evidence:'Journal timing reference 1'};
    const first=await f.save('explain_stock_control_difference',data);
    assert.equal(first.result.remainingCents,'200');assert.equal(first.result.movement.sha256,s.adjustment.sha256);assert.equal(first.result.control.sha256,s.control.sha256);
    assert.equal((await f.command('explain_stock_control_difference',{...data,evidence:'Excess'})).statusCode,409);
    const last=await f.save('explain_stock_control_difference',{...data,amountCents:'200',evidence:'Second adjustment reference'});
    assert.equal(last.result.remainingCents,'0');
  }finally{await f.close();}
});

test('P8BO opening plus period movements ties to closing cost and keeps distinct units separate',async()=>{
  const f=await warehouse();
  try{
    const {valuedWarehouse}=await import('./helpers/warehouse-value-flow.js'),{opPin:p}=await import('./helpers/warehouse-job-stock.js');
    const s=await valuedWarehouse(f,'10','5',1000n,'1200');
    // Return to the original supplier basis so this reduction is $24 on two units.
    const returned=await f.save('return_supplier_stock',{receipt:p(s.received),opening:p(s.opening),quantity:'2',effectiveDate:s.day,evidence:'Return to original invoice basis'});
    await f.save('value_supplier_stock_return',{returned:p(returned),receipt:p(s.provisional)},'reviewer');
    const packages=await f.seedStock('FASTENER',{unit:'box',usable:'2',damaged:'0',thirdParty:'0'});
    await f.save('establish_opening_stock',{stockId:packages.stockId,sourceRevision:packages.revision,sourceSha256:packages.sha256,reason:'Separate boxes'});
    const {movementBin,sendValue}=await import('./helpers/warehouse-movement-value.js'),dest=await movementBin(f,s.opening);
    const {valued}=await sendValue(f,s.opening,dest,'1',s.day);
    const d={start:s.day,end:s.day,review:'Review every stock movement and external unit.'};
    const r=await f.save('review_stock_value_rollforward',d,'reviewer');
    assert.equal(r.result.openingCents,'10000');assert.equal(r.result.increaseCents,'6000');assert.equal(r.result.decreaseCents,'2400');assert.equal(r.result.closingCents,'13600');
    assert.equal(r.result.internalTransferCents,valued.result.carriedCents);
    const squares=r.result.quantityByUnit.find((v:{unit:string})=>v.unit==='squares');assert.equal(squares.closing,'13');
    assert.deepEqual(r.result.quantityByUnit.map((v:{unit:string})=>v.unit).sort(),['box','squares']);
    const cutoff=new Date().toISOString().slice(0,10);
    const statement=await f.save('review_stock_value_rollforward',{...d,end:cutoff},'reviewer');
    assert.equal(statement.result.end,cutoff);assert.equal(statement.result.closingCents,r.result.closingCents);
    assert.equal((await f.command('review_stock_value_rollforward',{...d,start:'2026-10-19'})).statusCode,409);
  }finally{await f.close();}
});

type EquipmentFixture=Awaited<ReturnType<typeof warehouse>>;
const equipmentPath='/v1/branches/'+branchAId+'/equipment';
function equipmentPin(e:Record<string,any>){return {recordId:e.recordId,revision:e.revision,sha256:e.sha256};}
function assetInput(f:EquipmentFixture,tag='LIFT-A',serial='S101',ownership='owned'){
  return {tag,serial,name:'Tracked '+tag,ownership,ownerReference:'Source '+serial,custodianId:f.reviewer.subject,
    location:'Fort Worth yard',at:'2026-01-02T08:00:00-06:00'};
}
test('P8BP separate owned and rented serials have searchable branch-scoped custody',async()=>{
  const f=await warehouse();
  try{
    const a=await f.save('register_equipment',assetInput(f)),b=await f.save('register_equipment',assetInput(f,'LIFT-B','S102','rented'));
    assert.notEqual(a.recordId,b.recordId);assert.equal(a.result.asset.holderId,f.reviewer.subject);assert.equal(b.result.asset.ownership,'rented');
    const page=(await f.get(equipmentPath+'?search=s102&limit=1')).json();assert.equal(page.items.length,1);assert.deepEqual(page.items[0].equipment,equipmentPin(b));
    assert.equal((await f.command('register_equipment',assetInput(f,'LIFT-C','s101'))).statusCode,409);
    assert.equal((await f.command('register_equipment',assetInput(f,'lift-a','S103'))).statusCode,409);
    assert.equal((await f.get(equipmentPath,'counter')).statusCode,403);assert.equal((await f.get(equipmentPath.replace(branchAId,branchBId),'other')).json().items.length,0);
  }finally{await f.close();}
});

async function equipmentCheckout(f:EquipmentFixture,asset:Record<string,any>,at='2026-01-03T08:00:00-06:00'){
  return f.save('transfer_equipment_custody',{equipment:equipmentPin(asset),holderId:f.counter.subject,location:'Truck 21',at,sourceReference:'Custody C-21'});
}
test('P8BQ competing custody assignments serialize and preserve the original custodian',async()=>{
  const f=await warehouse();try{
    const a=await f.save('register_equipment',assetInput(f)),d={equipment:equipmentPin(a),holderId:f.counter.subject,location:'Truck 21',at:'2026-01-03T08:00:00-06:00',sourceReference:'C-21'};
    assert.equal((await f.command('transfer_equipment_custody',{...d,at:'2026-01-01T08:00:00Z'})).statusCode,409);
    const attempts=await Promise.all([f.command('transfer_equipment_custody',d),f.command('transfer_equipment_custody',{...d,holderId:f.counter2.subject})]);
    assert.deepEqual(attempts.map(r=>r.statusCode).sort(),[201,409]);
    const winner=attempts.find(r=>r.statusCode===201)!.json().event;
    const record=(await f.get(ops+'/'+a.recordId)).json();assert.equal(record.items.length,2);
    assert.equal(record.items[0].result.asset.location,'Fort Worth yard');assert.equal(record.latest.result.asset.holderId,winner.result.asset.holderId);
    assert.equal(record.latest.result.asset.custody,'checked_out');
  }finally{await f.close();}
});

async function equipmentReturn(f:EquipmentFixture,event:Record<string,any>,condition='defective',at='2026-01-03T12:00:00-06:00'){
  return f.save('inspect_equipment_return',{equipment:equipmentPin(event),holderId:f.reviewer.subject,location:'Tool room',at,
    condition,report:'Signed inspection 34',notes:'Inspected frame, controls and wheels.'},'reviewer');
}
test('P8BR a signed defective return closes the custody interval and prevents a new checkout',async()=>{
  const f=await warehouse();try{
    const a=await f.save('register_equipment',assetInput(f)),out=await equipmentCheckout(f,a),returned=await equipmentReturn(f,out);
    assert.equal(returned.result.asset.condition,'defective');assert.equal(returned.result.asset.custody,'yard');assert.equal(returned.result.inspectionReport,'Signed inspection 34');
    assert.deepEqual(returned.result.checkout,equipmentPin(out));assert.equal(returned.result.departedAt,'2026-01-03T14:00:00.000Z');
    assert.equal((await f.command('transfer_equipment_custody',{equipment:equipmentPin(returned),holderId:f.counter2.subject,
      location:'Truck 22',at:'2026-01-04T08:00:00Z',sourceReference:'Failed reassignment'})).statusCode,409);
    const history=(await f.get(ops+'/'+a.recordId)).json();assert.equal(history.items.length,3);
  }finally{await f.close();}
});

test('P8BS loss resolution preserves the checkout, verifies the source asset and records a separate reviewer',async()=>{
  const f=await warehouse();try{
    const a=await f.save('register_equipment',assetInput(f)),b=await f.save('register_equipment',assetInput(f,'DRILL-B','S202'));
    const out=await equipmentCheckout(f,a);
    const loss=await f.save('report_equipment_missing',{equipment:equipmentPin(out),at:'2026-01-04T10:00:00Z',report:'Tool could not be located after shift'});
    const data={equipment:equipmentPin(loss),at:'2026-01-05T10:00:00Z',decision:'recovered',holderId:f.reviewer.subject,location:'Tool room',evidence:'Recovery R1',notes:'Tagged drill returned.'};
    assert.equal((await f.command('resolve_equipment_loss',data)).statusCode,409);
    assert.equal((await f.command('resolve_equipment_loss',{...data,equipment:equipmentPin(b)},'reviewer')).statusCode,409);
    const recovered=await f.save('resolve_equipment_loss',data,'reviewer');assert.equal(recovered.result.lastHolderId,f.counter.subject);
    assert.equal(recovered.result.asset.condition,'inspection_required');assert.deepEqual(recovered.result.loss,equipmentPin(loss));
    assert.equal((await f.get(ops+'/'+a.recordId)).json().items[1].sha256,out.sha256);
  }finally{await f.close();}
});

async function equipmentPlan(f:EquipmentFixture){
  const {productionFixture}=await import('./helpers/production-fixture.js');
  const p=await productionFixture(f.db),r=await p.createPlan();await p.approvePlan(r.result.record.id);
  const page=(await f.get(equipmentPath+'/plans')).json();
  const v=page.items.find((i:Record<string,any>)=>i.id===r.result.record.id);assert.ok(v);
  return {p,id:v.id,pin:{id:v.id,revision:v.revision,sha256:v.sha256}};
}
async function equipmentBooking(f:EquipmentFixture,asset:Record<string,any>,plan:Record<string,any>,start='2026-10-20T13:00:00Z',end='2026-10-20T17:00:00Z'){
  return f.save('request_equipment_booking',{equipment:equipmentPin(asset),plan,start,end,sourceReference:'Requested on schedule 18'});
}
test('P8BT dated equipment availability identifies the scheduled job, crew and tentative reservation independently of physical custody',async()=>{
  const f=await warehouse();try{
    const {pin:plan}=await equipmentPlan(f),a=await f.save('register_equipment',assetInput(f)),b=await equipmentBooking(f,a,plan);
    const at=(day:string)=>f.get(equipmentPath+'/'+a.recordId+'/availability?at='+encodeURIComponent(day));
    assert.equal((await at('2026-10-19T14:30:00Z')).json().state,'available');
    const reserved=(await at('2026-10-20T14:30:00Z')).json();
    assert.equal(reserved.state,'requested');assert.deepEqual(reserved.bookings[0].booking,equipmentPin(b));assert.deepEqual(reserved.bookings[0].plan,plan);
    await equipmentCheckout(f,a,'2026-10-19T13:00:00Z');assert.equal((await at('2026-10-20T14:30:00Z')).json().state,'checked_out');
    assert.equal((await at('2026-10-20T17:00:00Z')).json().bookings.length,0);
  }finally{await f.close();}
});

async function approveEquipmentBooking(f:EquipmentFixture,b:Record<string,any>){
  return f.save('approve_equipment_booking',{booking:equipmentPin(b),reason:'Reviewed the approved crew schedule.'},'reviewer');
}
test('P8BU overlapping simultaneous equipment reservations conflict and adjacent intervals remain usable',async()=>{
  const f=await warehouse();try{
    const {pin:plan}=await equipmentPlan(f),a=await f.save('register_equipment',assetInput(f));
    const b=await equipmentBooking(f,a,plan),c=await equipmentBooking(f,a,plan,'2026-10-20T14:00:00Z','2026-10-20T16:00:00Z');
    const cmd=(target:Record<string,any>)=>f.command('approve_equipment_booking',{booking:equipmentPin(target),reason:'Independent review.'},'reviewer');
    const tries=await Promise.all([cmd(b),cmd(c)]);assert.deepEqual(tries.map(v=>v.statusCode).sort(),[201,409]);
    const winner=tries.find(x=>x.statusCode===201)!.json().event;assert.ok(tries.find(x=>x.statusCode===409)!.body.includes(winner.recordId));
    const edge=await equipmentBooking(f,a,plan,'2026-10-20T17:00:00Z','2026-10-20T18:00:00Z');assert.equal((await cmd(edge)).statusCode,201);
    const open=(await f.get(equipmentPath+'/'+a.recordId+'/availability?at=2026-10-20T15:00:00Z')).json();
    assert.equal(open.state,'reserved');assert.ok(open.bookings.some((v:Record<string,any>)=>v.booking.recordId===winner.recordId));
    const cancelled=await f.save('cancel_equipment_booking',{booking:equipmentPin(winner),reason:'Recorded cancellation.'},'reviewer');assert.equal(cancelled.status,'cancelled');
  }finally{await f.close();}
});

async function dispatchEquipment(f:EquipmentFixture,a:Record<string,any>,b:Record<string,any>){
  return f.save('checkout_booked_equipment',{equipment:equipmentPin(a),booking:equipmentPin(b),jobId:b.result.job,
    holderId:f.counter.subject,location:'Booked job site',at:'2026-10-20T13:20:00Z',evidence:'Truck 21 dispatch log'});
}
test('P8BV actual equipment dispatch and return preserve the approved job, planned window and actual custody interval',async()=>{
  const f=await warehouse();try{
    const {pin:plan}=await equipmentPlan(f),a=await f.save('register_equipment',assetInput(f)),b=await approveEquipmentBooking(f,await equipmentBooking(f,a,plan));
    const wrong={equipment:equipmentPin(a),booking:equipmentPin(b),jobId:{id:a.recordId,revision:1},holderId:f.counter.subject,location:'Unrelated site',at:'2026-10-20T13:20:00Z',evidence:'Dispatch log'};
    assert.equal((await f.command('checkout_booked_equipment',wrong)).statusCode,409);
    assert.equal((await f.command('checkout_booked_equipment',{...wrong,jobId:{...b.result.job,revision:b.result.job.revision+1}})).statusCode,409);
    const checkout=await dispatchEquipment(f,a,b);assert.equal(checkout.result.plannedStart,'2026-10-20T13:00:00.000Z');assert.equal(checkout.result.asset.holderId,f.counter.subject);
    const r=await equipmentReturn(f,checkout,'ready','2026-10-20T16:40:00Z');
    assert.deepEqual(r.result.booking,equipmentPin(b));assert.equal(r.result.departedAt,'2026-10-20T13:20:00.000Z');assert.equal(r.result.returnedAt,'2026-10-20T16:40:00.000Z');
    assert.equal((await f.command('cancel_equipment_booking',{booking:equipmentPin(b),reason:'Already used'},'reviewer')).statusCode,409);
  }finally{await f.close();}
});

async function equipmentUsage(f:EquipmentFixture,a:Record<string,any>,opening='50',closing='57'){
  const out=await equipmentCheckout(f,a),returned=await equipmentReturn(f,out,'ready');
  return f.save('record_equipment_meter_usage',{equipment:equipmentPin(returned),returned:equipmentPin(returned),opening,closing,evidence:'Meter photographs M-9'});
}
test('P8BW meter readings produce seven hours with a retained, independently corrected opening observation',async()=>{
  const f=await warehouse();try{
    const a=await f.save('register_equipment',assetInput(f)),usage=await equipmentUsage(f,a),u=usage.result;
    assert.equal(u.usageHours,'7');assert.equal(u.opening,'50');assert.equal(u.closing,'57');
    const returns=(await f.get(equipmentPath+'/'+a.recordId+'/returns?limit=1')).json();assert.equal(returns.items[0].sha256,u.returned.sha256);
    const d={usage:equipmentPin(usage),opening:'58',evidence:'Photo M-9A',reason:'Rechecked register.'};
    assert.equal((await f.command('correct_equipment_meter',d,'reviewer')).statusCode,409);
    const corrected=await f.save('correct_equipment_meter',{...d,opening:'49.5'},'reviewer');assert.equal(corrected.result.usageHours,'7.5');assert.deepEqual(corrected.result.corrects,equipmentPin(usage));
    assert.equal((await f.get(ops+'/'+usage.recordId)).json().items[0].result.usageHours,'7');
  }finally{await f.close();}
});

test('P8BX a 101-hour meter places only its own 100-hour rule on the due list and a completed service advances it',async()=>{
  const f=await warehouse();try{
    const a=await f.save('register_equipment',assetInput(f)),b=await f.save('register_equipment',assetInput(f,'DRILL','SER-2'));
    const rule=(asset:Record<string,any>)=>f.save('schedule_equipment_maintenance',{equipment:equipmentPin(asset),service:'Service drive mechanism',dueHours:'100',repeatHours:'50',at:'2026-01-02T16:00:00Z',evidence:'Manufacturer schedule 3'});
    const r=await rule(a);await rule(b);const meter=await equipmentUsage(f,a,'90','101');
    const queue=()=>f.get(equipmentPath+'/maintenance?at=2026-01-06T19:00:00Z&limit=5');
    const due=(await queue()).json();assert.equal(due.items.length,1);assert.equal(due.items[0].equipmentId,a.recordId);assert.equal(due.items[0].currentHours,'101');assert.deepEqual(due.items[0].meter,equipmentPin(meter));
    const serviced=await f.save('record_equipment_service',{rule:equipmentPin(r),at:'2026-01-05T10:00:00Z',evidence:'Mechanic work ticket 65'});assert.equal(serviced.result.dueHours,'151');
    assert.equal((await queue()).json().items.length,0);
    assert.equal((await f.get(equipmentPath+'/maintenance?at=2026-01-04T12:00:00Z')).json().items.length,1);
  }finally{await f.close();}
});

async function equipmentDefect(f:EquipmentFixture,a:Record<string,any>,description='Hydraulic leak',severity='blocks_use'){
  return f.save('report_equipment_defect',{equipment:equipmentPin(a),severity,at:'2026-10-19T14:00:00Z',description,evidence:'Inspection '+description});
}
test('P8BY a safety defect prevents production approval for a plan relying on a booked lift and blocks warehouse dispatch',async()=>{
  const f=await warehouse();try{
    const {p,id:planId,pin:plan}=await equipmentPlan(f),a=await f.save('register_equipment',assetInput(f)),b=await approveEquipmentBooking(f,await equipmentBooking(f,a,plan));
    const {productionCommand}=await import('../src/production/service.js');
    const approved=await p.getProduction(planId);
    await productionCommand(f.db.pool,p.writer,'revise',{reason:'Verify scope after permit check'},'equip-plan-revise',planId,approved.revision);
    const pending=await p.getProduction(planId);
    await productionCommand(f.db.pool,p.writer,'submit',{reason:'Review planned crew and lift'},'equip-plan-submit',planId,pending.revision);
    const submitted=await p.getProduction(planId),block=await equipmentDefect(f,a);
    await assert.rejects(productionCommand(f.db.pool,p.receiptReviewer,'approve',{sha256:submitted.sha256,reason:'Review crew release'},'equip-plan-approve',planId,submitted.revision),
      (err:Error)=>err.message.includes(block.recordId));
    const at=(await f.get(equipmentPath+'/'+a.recordId+'/availability?at=2026-10-20T15:00:00Z')).json();assert.equal(at.state,'held');
    const dispatch={equipment:equipmentPin(a),booking:equipmentPin(b),jobId:b.result.job,holderId:f.counter.subject,location:'Job',at:'2026-10-20T13:20:00Z',evidence:'Attempt blocked'};
    const denied=await f.command('checkout_booked_equipment',dispatch);assert.equal(denied.statusCode,409);assert.ok(denied.body.includes(block.recordId));
  }finally{await f.close();}
});

async function equipmentRepair(f:EquipmentFixture,block:Record<string,any>,order='WO-35'){
  const r=await f.save('open_equipment_repair',{defect:equipmentPin(block),order,technicianId:f.counter.subject,at:'2026-10-20T08:00:00Z',scope:'Repair named defect and document work.'});
  return f.save('complete_equipment_repair',{order:equipmentPin(r),at:'2026-10-20T11:00:00Z',partsCents:'3500',laborCents:'0',evidence:'Supplier invoice '+order,work:'Replaced defective part.'});
}
test('P8BZ supported repair cost is retained in cents and repair completion leaves the equipment defect active for inspection',async()=>{
  const f=await warehouse();try{
    const a=await f.save('register_equipment',assetInput(f)),block=await equipmentDefect(f,a),r=await equipmentRepair(f,block);
    assert.equal(r.result.partsCents,'3500');assert.equal(r.result.totalCents,'3500');assert.equal(r.financialEffect,'none');assert.deepEqual(r.result.defect,equipmentPin(block));
    assert.equal((await f.get(ops+'/'+block.recordId)).json().latest.status,'active');
    assert.equal((await f.get(equipmentPath+'?search=S101')).json().items[0].condition,'defective');
  }finally{await f.close();}
});

test('P8CA independently clearing one repaired defect leaves the second block active until its own repair is inspected',async()=>{
  const f=await warehouse();try{
    const a=await f.save('register_equipment',assetInput(f)),x=await equipmentDefect(f,a),y=await equipmentDefect(f,a,'Damaged outrigger');
    const rx=await equipmentRepair(f,x,'WO-X'),ry=await equipmentRepair(f,y,'WO-Y');
    const d=(block:Record<string,any>,repair:Record<string,any>)=>({defect:equipmentPin(block),repair:equipmentPin(repair),at:'2026-10-20T12:00:00Z',finding:'Verified repair and function.',evidence:'Signed inspection '+block.recordId});
    assert.equal((await f.command('clear_repaired_equipment_defect',d(x,ry),'reviewer')).statusCode,409);
    assert.equal((await f.command('clear_repaired_equipment_defect',d(x,rx))).statusCode,409);
    await f.save('clear_repaired_equipment_defect',d(x,rx),'reviewer');
    const unit=async()=>(await f.get(equipmentPath+'?search=S101')).json().items[0];
    assert.equal((await unit()).condition,'defective');await f.save('clear_repaired_equipment_defect',d(y,ry),'reviewer');assert.equal((await unit()).condition,'ready');
    assert.equal((await f.get(equipmentPath+'/'+a.recordId+'/availability?at=2026-10-20T10:00:00Z')).json().state,'held');
    assert.equal((await equipmentCheckout(f,a,'2026-10-21T15:00:00Z')).result.asset.custody,'checked_out');
  }finally{await f.close();}
});

async function rentalVendor(f:EquipmentFixture){
  const {purchasingCommand}=await import('../src/purchasing/service.js');
  const r=await purchasingCommand(f.db.pool,f.admin,'vendor','create',{branchId:branchAId,vendor:{name:'Equipment Rental South',contact:'Rental coordinator',email:'',phone:'',address:'Fort Worth',terms:'Signed hire',state:'active'}},'rental-vendor');
  return {id:r.result.record.id,revision:r.result.record.revision};
}
function rentalInput(a:Record<string,any>,supplier:Record<string,any>){
  return {equipment:equipmentPin(a),supplier,onHire:'2026-01-05',expectedOffHire:'2026-01-08',calendar:'weekdays',minimumDays:2,dailyCents:'10000',agreement:'Rental RENT-1'};
}
test('P8CB the native supplier and inclusive rental calendar support a two-day minimum and dated on-hire',async()=>{
  const f=await warehouse();try{
    const a=await f.save('register_equipment',assetInput(f,'RENT-LIFT','RS-1','rented')),vendor=await rentalVendor(f),data=rentalInput(a,vendor);
    assert.equal((await f.command('start_equipment_rental',{...data,expectedOffHire:'2026-01-04'})).statusCode,409);
    assert.equal((await f.command('start_equipment_rental',{...data,supplier:{...vendor,revision:9}})).statusCode,409);
    const r=await f.save('start_equipment_rental',data);assert.equal(r.result.minimumCents,'20000');assert.equal(r.result.expectedTermCents,'40000');
    assert.equal(r.result.supplier.id,vendor.id);assert.ok(r.result.supplier.sha256);assert.equal(r.financialEffect,'none');
    assert.equal((await f.command('start_equipment_rental',data)).statusCode,409);
  }finally{await f.close();}
});

test('P8CC off-hire request leaves Friday exposure at 100 dollars until independently supported termination',async()=>{
  const f=await warehouse();try{
    const a=await f.save('register_equipment',assetInput(f,'RENT-LIFT','RS-1','rented')),r=await f.save('start_equipment_rental',rentalInput(a,await rentalVendor(f)));
    const req=await f.save('request_equipment_off_hire',{rental:equipmentPin(r),day:'2026-01-08',evidence:'Off-hire call T-8'});
    const view=async(day:string)=>(await f.get(equipmentPath+'/rental-exposure?cutoff='+day)).json().items[0];
    assert.equal((await view('2026-01-09')).overdueCents,'10000');assert.equal((await view('2026-01-11')).overdueCents,'10000');
    const d={rental:equipmentPin(req),lastBillableDay:'2026-01-08',confirmedOn:'2026-01-09',evidence:'Supplier collection ticket'};
    assert.equal((await f.command('confirm_equipment_off_hire',d)).statusCode,409);
    await f.save('confirm_equipment_off_hire',d,'reviewer');const done=await view('2026-01-09');assert.equal(done.overdueCents,'0');assert.equal(done.accruedCents,'40000');assert.equal(done.confirmation,d.evidence);
    assert.equal((await view('2026-01-08')).status,'off_hire_requested');
    await withScope(f.db.owner,f.reviewer,c=>c.query('UPDATE roof_ops.identity_member SET branch_ids=$2 WHERE id=$1',[f.reviewer.subject,[branchAId]]));
    const restricted=await f.get(equipmentPath+'/rental-exposure?cutoff=2026-01-09','reviewer');
    assert.equal(restricted.statusCode,403);assert.equal(restricted.json().items,undefined);
  }finally{await f.close();}
});

test('P8CD reconciles three contractual days against an accepted supplier bill and identifies the $50 difference',async()=>{
  const f=await warehouse();try{
    const {equipmentPayables}=await import('./helpers/equipment-payable-fixture.js'),p=await equipmentPayables(f);
    const a=await f.save('register_equipment',assetInput(f,'LIFT-REN','SER-REN','rented')),r=await f.save('start_equipment_rental',rentalInput(a,p.vendor));
    const billLine=await p.bill('35000','RENT-350'),d={rental:equipmentPin(r),billLine,from:'2026-01-05',through:'2026-01-07',evidence:'Verified actual charge RENT-350'};
    assert.equal((await f.command('reconcile_equipment_rental_charge',{...d,billLine:{...billLine,revision:1}})).statusCode,409);
    const event=await f.save('reconcile_equipment_rental_charge',d,'reviewer');
    assert.equal(event.result.actualCents,'35000');assert.equal(event.result.expectedCents,'30000');assert.equal(event.result.varianceCents,'5000');
    assert.equal(event.result.jobId,p.job.id);assert.deepEqual(event.data.billLine,billLine);assert.equal(event.financialEffect,'none');
    assert.equal((await f.command('reconcile_equipment_rental_charge',d)).statusCode,409);
    const second=await p.bill('10000','RENT-100');assert.equal((await f.command('reconcile_equipment_rental_charge',{...d,billLine:second,from:d.through})).statusCode,409);
  }finally{await f.close();}
});

test('P8CE allocates one $120 native bill across two real jobs and keeps its original total intact',async()=>{
  const f=await warehouse();try{
    const {equipmentPayables}=await import('./helpers/equipment-payable-fixture.js'),p=await equipmentPayables(f);
    const a=await f.save('register_equipment',assetInput(f)),billLine=await p.bill('12000','FUEL-120');
    const d={equipment:equipmentPin(a),billLine,jobId:p.job,expenseType:'fuel',amountCents:'8000',evidence:'Fuel allocation A'};
    const first=await f.save('allocate_equipment_expense',d);assert.equal(first.result.remainingCents,'4000');
    assert.equal((await f.command('allocate_equipment_expense',{...d,amountCents:'1'})).statusCode,409);
    assert.equal((await f.command('allocate_equipment_expense',{...d,jobId:p.otherJob,amountCents:'4001',evidence:'B'})).statusCode,409);
    const second=await f.save('allocate_equipment_expense',{...d,jobId:p.otherJob,amountCents:'4000',evidence:'Fuel allocation B'});
    assert.equal(second.result.remainingCents,'0');assert.equal(second.result.sourceCents,'12000');assert.equal(second.result.jobId,p.otherJob.id);
    assert.equal(second.result.sourceJobId,p.job.id);assert.equal(second.financialEffect,'none');
  }finally{await f.close();}
});

async function equipmentRate(f:EquipmentFixture,a:Record<string,any>,cents:string){
  const proposal=await f.save('propose_equipment_hourly_rate',{equipment:equipmentPin(a),hourlyCents:cents,from:'2026-01-01',through:'2026-12-31',timeZone:'America/Chicago',evidence:'Controller equipment policy'});
  const d={proposal:equipmentPin(proposal),review:'Independent rental rate review'};
  assert.equal((await f.command('approve_equipment_hourly_rate',d)).statusCode,409);return f.save('approve_equipment_hourly_rate',d,'reviewer');
}
async function internalEquipmentJob(f:EquipmentFixture){
  const {createRecord}=await import('../src/commands/receipt.js');
  const customer=(await createRecord(f.db.pool,f.admin,{kind:'customers',key:'equip-customer',payload:{displayName:'Internal equipment job customer'}})).result.record;
  const property=(await createRecord(f.db.pool,f.admin,{kind:'properties',key:'equip-site',payload:{customerId:customer.id,addressLine1:'21 Crane Lane',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
  const job=(await createRecord(f.db.pool,f.admin,{kind:'jobs',key:'equip-job',payload:{branchId:branchAId,customerId:customer.id,propertyId:property.id,number:'INT-EQUIP',name:'Equipment job control'}})).result.record;
  return {id:job.id,revision:job.revision};
}
async function equipmentInternal(f:EquipmentFixture,job:Record<string,any>,cents='2500',hours='4'){
  const a=await f.save('register_equipment',assetInput(f,'INTERNAL-LIFT','S-INTER')),rate=await equipmentRate(f,a,cents);
  const usage=await equipmentUsage(f,a,'0',hours),d={rate:equipmentPin(rate),usage:equipmentPin(usage),hours,jobId:job,evidence:'Verified usage charge'};
  const charge=await f.save('apply_equipment_hourly_rate',d);return {a,rate,usage,d,charge};
}
test('P8CF independently approved $25 rate applies four measured hours to a real job and prevents duplicate use',async()=>{
  const f=await warehouse();try{
    const {charge,d,usage}=await equipmentInternal(f,await internalEquipmentJob(f));assert.equal(charge.result.internalCents,'10000');assert.equal(charge.result.externalCents,'0');
    assert.equal(charge.result.remainingHours,'0');assert.equal((await f.command('apply_equipment_hourly_rate',{...d,evidence:'Repeated hours'})).statusCode,409);
    assert.equal((await f.command('correct_equipment_meter',{usage:equipmentPin(usage),opening:'1',evidence:'Correction',reason:'Earlier observation'},'reviewer')).statusCode,409);
  }finally{await f.close();}
});

test('P8CG retains the $100 receiving job charge and pairs exactly one negative $100 company recovery',async()=>{
  const f=await warehouse();try{
    const {charge}=await equipmentInternal(f,await internalEquipmentJob(f));
    const {withScope}=await import('../src/db/scope.js'),url=equipmentPath+'/company-costs?cutoff=2026-01-03';
    const branches=(await withScope(f.db.owner,f.admin,c=>c.query('SELECT id FROM roof_ops.branch WHERE disabled_at IS NULL'))).rows.map(r=>r.id);
    await withScope(f.db.owner,f.admin,c=>c.query('UPDATE roof_ops.identity_member SET branch_ids=$2 WHERE id=$1',[f.admin.subject,branches]));
    Object.assign(f.admin,{branchIds:branches});
    const before=(await f.get(url)).json();assert.equal(before.unpairedInternalCents,'10000');assert.equal(before.companyNetCents,'10000');
    const d={charge:equipmentPin(charge),evidence:'Internal company recovery review'},r=await f.save('pair_equipment_cost_recovery',d,'reviewer');
    assert.equal(r.result.jobChargeCents,'10000');assert.equal(r.result.internalRecoveryCents,'-10000');assert.equal(r.result.companyNetCents,'0');
    assert.equal((await f.get(ops+'/'+charge.recordId)).json().latest.result.internalCents,'10000');assert.equal((await f.command('pair_equipment_cost_recovery',d)).statusCode,409);
    const combined=(await f.get(url)).json();assert.equal(combined.jobChargesCents,'10000');assert.equal(combined.companyNetCents,'0');assert.equal(combined.counts.recovery,1);
    assert.equal((await f.get(url,'counter')).statusCode,403);assert.equal((await f.get(url.replace('01-03','01-02'))).json().counts.charge,0);
  }finally{await f.close();}
});

test('P8CH independently delivers one reviewed rental, actual fuel and paired internal equipment cost to the native job control view',async()=>{
  const f=await warehouse();try{
    const {equipmentPayables}=await import('./helpers/equipment-payable-fixture.js'),p=await equipmentPayables(f);
    const a=await f.save('register_equipment',assetInput(f,'RENTED-HOIST','S-REN2','rented'));
    const r=await f.save('start_equipment_rental',{...rentalInput(a,p.vendor),minimumDays:1,dailyCents:'5000'});
    const rental=await f.save('reconcile_equipment_rental_charge',{rental:equipmentPin(r),billLine:await p.bill('5000','RENT-50'),
      from:'2026-01-05',through:'2026-01-05',evidence:'Contract and supplier statement'});
    const sharedBill=await p.bill('3000','FUEL-30');
    const fuel=await f.save('allocate_equipment_expense',{equipment:equipmentPin(a),billLine:sharedBill,jobId:p.job,
      expenseType:'fuel',amountCents:'2000',evidence:'One fuel receipt'});
    const {charge}=await equipmentInternal(f,p.job,'1000','3'),d={jobId:p.job,cutoff:p.native.sourceData.accountingDate,evidence:'Controller source review.'};
    assert.equal((await f.command('prepare_equipment_job_handoff',d)).statusCode,409);
    const paired=await f.save('pair_equipment_cost_recovery',{charge:equipmentPin(charge),evidence:'Paired internal recovery'});
    const original=await f.save('prepare_equipment_job_handoff',d);
    await f.save('return_equipment_job_handoff',{proposal:equipmentPin(original),reason:'Attach the signed allocation worksheet first.'},'reviewer');
    const proposed=await f.save('prepare_equipment_job_handoff',d);assert.equal(proposed.result.externalCents,'7000');assert.equal(proposed.result.internalCents,'3000');
    const accept={proposal:equipmentPin(proposed),review:'Independently checked all three contribution amounts.'},path=equipmentPath+'/job-cost-handoffs?jobId='+p.job.id;
    assert.equal((await f.get(path)).json().items.length,0);assert.equal((await f.command('accept_equipment_job_handoff',accept)).statusCode,409);
    await f.save('accept_equipment_job_handoff',accept,'reviewer');const view=(await f.get(path)).json().items[0];
    assert.equal(view.companyNetCents,'7000');assert.equal(view.totalJobCents,'10000');
    assert.deepEqual(view.lines.map((l:any)=>l.source.sha256).sort(),[rental.sha256,fuel.sha256,charge.sha256].sort());
    assert.equal(view.lines.find((l:any)=>l.kind==='internal').recovery.sha256,paired.sha256);assert.equal((await f.get(path,'counter')).statusCode,403);
    const variance=(await p.native.createCost('variance',p.native.varianceData,'actual-equipment-job-variance')).result.record.packet.calculation;
    assert.equal(variance.equipmentIntake.find((l:any)=>l.kind==='internal').countedCents,'3000');
    assert.deepEqual(variance.equipmentIntake.filter((l:any)=>l.kind!=='internal').map((l:any)=>l.status),['already_in_native_cost','already_in_native_cost']);
    const cross=await f.save('allocate_equipment_expense',{equipment:equipmentPin(a),billLine:sharedBill,jobId:p.otherJob,
      expenseType:'fuel',amountCents:'1000',evidence:'Fuel consumed for secondary job'});
    const second=await f.save('prepare_equipment_job_handoff',{...d,jobId:p.otherJob});
    await f.save('accept_equipment_job_handoff',{...accept,proposal:equipmentPin(second)},'reviewer');
    const {withScope}=await import('../src/db/scope.js'),{costPacket}=await import('../src/job-costs/packet.js');
    const refreshed=(await withScope(f.pool,p.native.writer,c=>costPacket(c,p.native.writer,'variance',p.job.id,p.native.varianceData),'repeatable-read')).calculation;
    assert.equal(refreshed.equipmentIntake.find((l:any)=>l.source.recordId===cross.recordId).countedCents,'-1000');
    assert.equal((await f.command('prepare_equipment_job_handoff',d)).statusCode,409);
    await withScope(f.db.owner,f.reviewer,c=>c.query('UPDATE roof_ops.identity_member SET branch_ids=$2 WHERE id=$1',[f.reviewer.subject,[branchAId]]));
    const restricted=await f.get(equipmentPath+'/job-cost-handoffs?jobId='+p.job.id,'reviewer');
    assert.equal(restricted.statusCode,403);assert.equal(restricted.json().items,undefined);
  }finally{await f.close();}
});

test('P8CI assembles an owned lift and separately invoiced eligible delivery and prevents reuse of accepted supplier costs',async()=>{
  const f=await warehouse();try{
    const {fixedAssetFixture}=await import('./helpers/warehouse-fixed-assets.js'),s=await fixedAssetFixture(f,'1190000','10000');
    assert.equal(s.component!.result.costCents,'1200000');assert.deepEqual(s.component!.result.rows.map((r:any)=>r.type),['purchase','delivery']);
    assert.equal(s.component!.result.vendorId,s.acquisition.result.vendorId);assert.equal(s.acquisition.result.invoiceDate,s.native.native.sourceData.accountingDate);
    assert.equal((await f.command('add_asset_acquisition_cost',{...s.component!.data,billLine:s.principal})).statusCode,409);
    const charge={equipment:equipmentPin(s.equipment),billLine:s.principal,jobId:s.native.job,expenseType:'fuel',amountCents:'10',evidence:'Different financial purpose'};
    assert.equal((await f.command('allocate_equipment_expense',charge,'reviewer')).statusCode,409);
    assert.equal((await f.get(ops+'/'+s.acquisition.recordId,'counter')).statusCode,403);
  }finally{await f.close();}
});

test('P8CJ the named controller policy expenses an inexpensive tool and capitalizes a qualifying lift using actual source amounts',async()=>{
  const f=await warehouse();try{
    const {fixedAssetFixture}=await import('./helpers/warehouse-fixed-assets.js'),s=await fixedAssetFixture(f),p=await s.capitalPolicy();
    const d={acquisition:equipmentPin(s.acquisition),policy:equipmentPin(p),decision:'capitalize',reason:'Above documented capitalization threshold.'};
    assert.equal((await f.command('decide_asset_classification',d)).statusCode,409);
    const high=await f.save('decide_asset_classification',d,'reviewer');assert.equal(high.status,'capitalized');assert.equal(high.result.policyVersion,'1');
    const tool=await f.save('register_equipment',assetInput(f,'DRILL-1','DR-1')),billLine=await s.native.bill('20000','DRILL-1');
    const low=await f.save('record_asset_acquisition',{...s.acquisition.data,equipment:equipmentPin(tool),billLine,description:'Cordless drill'});
    assert.equal((await f.command('decide_asset_classification',{...d,acquisition:equipmentPin(low)},'reviewer')).statusCode,409);
    assert.equal((await f.save('decide_asset_classification',{...d,acquisition:equipmentPin(low),decision:'expense'},'reviewer')).status,'expensed');
    assert.equal((await f.command('add_asset_acquisition_cost',{acquisition:equipmentPin(s.acquisition),componentType:'installation',billLine,description:'Late cost',taxTreatment:'exclude_tax',evidence:'Late'})).statusCode,409);
  }finally{await f.close();}
});

test('P8CK straight-line depreciation starts at the chosen in-service convention and a $12000 asset charges $1000 in one eligible month',async()=>{
  const f=await warehouse();try{
    const {fixedAssetFixture}=await import('./helpers/warehouse-fixed-assets.js'),s=await fixedAssetFixture(f),c=await s.classify();
    const d={classification:equipmentPin(c),inService:'2025-01-12',residualCents:'0',months:12,convention:'following_month',evidence:'Commissioned with following-month convention.'};
    assert.equal((await f.command('create_asset_book_schedule',{...d,residualCents:'1200001'},'reviewer')).statusCode,409);
    const b=await f.save('create_asset_book_schedule',d,'reviewer');assert.equal(b.result.firstEligiblePeriod,'2025-02-28');assert.equal(b.result.firstChargeCents,'100000');
    const go=(cutoff:string)=>f.save('inspect_asset_book_schedule',{book:equipmentPin(b),cutoff},'reviewer');
    assert.equal((await go('2025-02-27')).result.accumulatedCents,'0');assert.equal((await go('2025-02-28')).result.carryingCents,'1100000');
    const final=await go('2026-02-28');assert.equal(final.result.rows.length,12);assert.equal(final.result.carryingCents,'0');
  }finally{await f.close();}
});

async function fixedAssetEvidence(f:EquipmentFixture,source:any,label:string){
  const {receiptPng,receiptScanner}=await import('./helpers/material-receipt-fixture.js'),{uploadDocument}=await import('../src/documents/service.js');
  const result=(await uploadDocument(f.pool,f.admin,{jobId:source.native.job.id,key:'asset-'+label,filename:label+'.png',mediaType:'image/png',bytes:receiptPng},{scanner:receiptScanner})).result;
  return {documentId:result.document.id,versionId:result.version.id,sha256:result.version.sha256};
}
test('P8CL keeps the externally supplied tax basis and deductions separate from book charges and pins the supporting document',async()=>{
  const f=await warehouse();try{
    const {fixedAssetFixture}=await import('./helpers/warehouse-fixed-assets.js'),s=await fixedAssetFixture(f),b=await s.book(),doc=await fixedAssetEvidence(f,s,'tax');
    const d={book:equipmentPin(b),reference:'Tax workpaper WP-1',version:'2',asOf:'2025-03-31',basisCents:'1200000',deductionsCents:'400000',preparedBy:'Outside preparer',document:doc};
    assert.equal((await f.command('link_asset_tax_schedule',{...d,document:{...doc,sha256:'9'.repeat(64)}},'reviewer')).statusCode,409);
    const t=await f.save('link_asset_tax_schedule',d,'reviewer'),r=await f.save('compare_asset_books',{book:equipmentPin(b),taxSchedule:equipmentPin(t)},'reviewer');
    assert.equal(r.result.bookCarryingCents,'900000');assert.equal(r.result.taxCarryingCents,'800000');assert.equal(r.result.differenceCents,'100000');assert.equal(t.data.document.sha256,doc.sha256);
  }finally{await f.close();}
});

test('P8CM impairment enters the book only after an independent decision and prospectively recalculates remaining monthly charges',async()=>{
  const f=await warehouse();try{
    const {fixedAssetFixture}=await import('./helpers/warehouse-fixed-assets.js'),s=await fixedAssetFixture(f),b=await s.book(),doc=await fixedAssetEvidence(f,s,'appraisal');
    const d={book:equipmentPin(b),effectiveDate:'2025-03-31',supportedCents:'720000',document:doc,reason:'Third-party appraisal.'};
    const p=await f.save('propose_asset_impairment',d);assert.deepEqual([p.result.priorCarryingCents,p.result.reductionCents],['900000','180000']);
    const view=(cutoff:string)=>f.save('inspect_asset_book_schedule',{book:equipmentPin(b),cutoff},'reviewer');
    assert.equal((await view(d.effectiveDate)).result.carryingCents,'900000');const approval={proposal:equipmentPin(p),reason:'Verified condition and appraised value.'};
    assert.equal((await f.command('approve_asset_impairment',approval)).statusCode,409);await f.save('approve_asset_impairment',approval,'reviewer');
    const april=await view('2025-04-30');assert.equal(april.result.rows.at(-1).chargeCents,'80000');assert.equal(april.result.carryingCents,'640000');assert.equal((await view('2025-12-31')).result.carryingCents,'0');
  }finally{await f.close();}
});

test('P8CN a supported asset sale stops subsequent monthly book depreciation and closes equipment availability without a financial posting',async()=>{
  const f=await warehouse();try{
    const {fixedAssetFixture}=await import('./helpers/warehouse-fixed-assets.js'),s=await fixedAssetFixture(f),b=await s.book(),doc=await fixedAssetEvidence(f,s,'sale');
    const d={book:equipmentPin(b),equipment:equipmentPin(s.equipment),method:'sale',disposalDate:'2025-10-10',proceedsCents:'200000',document:doc,reason:'Signed sale and release of equipment.'};
    assert.equal((await f.command('record_asset_disposal',{...d,method:'retirement'},'reviewer')).statusCode,409);
    const sale=await f.save('record_asset_disposal',d,'reviewer');assert.deepEqual([sale.result.accumulatedCents,sale.result.carryingCents,sale.result.proceedsCents],['900000','300000','200000']);
    const view=await f.save('inspect_asset_book_schedule',{book:equipmentPin(b),cutoff:'2026-06-01'},'reviewer');assert.equal(view.result.rows.length,9);assert.equal(view.result.disposal.sha256,sale.sha256);
    assert.equal(view.result.carryingCents,'0');assert.equal(view.result.derecognizedCents,'300000');
    const equip=(await f.get(equipmentPath+'?search=LIFT-01')).json();assert.equal(equip.items[0].custody,'disposed');
    assert.equal((await f.command('transfer_equipment_custody',{equipment:equipmentPin(s.equipment),holderId:f.counter.subject,location:'Truck 21',at:'2026-01-03T08:00:00-06:00',sourceReference:'After recorded sale'})).statusCode,409);
    assert.equal((await f.command('record_asset_disposal',d,'reviewer')).statusCode,409);
  }finally{await f.close();}
});

test('P8CO verifies the controller document and reconciles $12000 cost, $9000 depreciation and $2000 proceeds to a $1000 loss',async()=>{
  const f=await warehouse();try{
    const {fixedAssetFixture}=await import('./helpers/warehouse-fixed-assets.js'),s=await fixedAssetFixture(f),b=await s.book(),saleDoc=await fixedAssetEvidence(f,s,'bill-of-sale');
    const a=await f.save('record_asset_disposal',{book:equipmentPin(b),equipment:equipmentPin(s.equipment),method:'sale',disposalDate:'2025-10-10',proceedsCents:'200000',document:saleDoc,reason:'Signed asset sale.'},'reviewer');
    const d={disposal:equipmentPin(a),reference:'Controller register R-6',sourceCostCents:'1200000',sourceDepreciationCents:'900000',sourceImpairmentCents:'0',sourceProceedsCents:'200000',document:await fixedAssetEvidence(f,s,'disposal-control')};
    assert.equal((await f.command('reconcile_asset_disposal',d,'reviewer')).statusCode,409);
    const diff=await f.save('reconcile_asset_disposal',{...d,sourceProceedsCents:'199999'});assert.equal(diff.status,'variance_identified');assert.equal(diff.result.differenceCents,'1');
    const closed=await f.save('reconcile_asset_disposal',{...d,document:await fixedAssetEvidence(f,s,'final-control')});
    assert.equal(closed.status,'matched');assert.equal(closed.result.outcome,'loss');assert.equal(closed.result.gainLossCents,'-100000');assert.equal(closed.result.rows.every((row:any)=>row.differenceCents==='0'),true);
    assert.equal((await f.command('reconcile_asset_disposal',d)).statusCode,409);
  }finally{await f.close();}
});

test('P8CP an accepted twelve-thousand-dollar bill opens an annual prepaid balance only within the unassigned source amount',async()=>{
  const f=await warehouse();
  try{
    const {prepaidFixture}=await import('./helpers/warehouse-prepaid.js'),s=await prepaidFixture(f);
    assert.equal(s.source.result.principalCents,'1200000');assert.equal(s.source.result.balanceCents,'1200000');assert.equal(s.source.result.billRemainingCents,'0');
    assert.equal((await f.command('declare_prepaid_expense',{...s.data,service:'Second coverage',principalCents:'1'})).statusCode,409);
    assert.equal((await f.command('declare_prepaid_expense',s.data)).statusCode,409);
    const {assertPayableStockScope}=await import('./helpers/warehouse-source-scope.js');
    await assertPayableStockScope(f,s.source,s.data.billLine.recordId);
  }finally{await f.close();}
});

test('P8CQ one covered month recognizes one thousand from a twelve-thousand-dollar bill and leaves eleven thousand',async()=>{
  const f=await warehouse();
  try{
    const {prepaidFixture}=await import('./helpers/warehouse-prepaid.js'),s=await prepaidFixture(f);
    assert.equal((await f.command('allocate_prepaid_period',s.expense(2))).statusCode,409);
    const requests=await Promise.all([f.command('allocate_prepaid_period',s.expense(1),'reviewer','prepaid-first'),f.command('allocate_prepaid_period',s.expense(1),'reviewer','prepaid-first')]);
    assert.deepEqual(requests.map(r=>r.statusCode).sort(),[200,201]);const result=requests[0]!.json().event.result;
    assert.equal(result.expenseCents,'100000');assert.equal(result.balanceCents,'1100000');assert.equal(result.periods,12);
    assert.equal((await f.command('allocate_prepaid_period',s.expense(1))).statusCode,409);
  }finally{await f.close();}
});

test('P8CR applies a supported refund after three monthly expenses and leaves the unused supplier credit available for a stock return',async()=>{
  const f=await warehouse();
  try{
    const {prepaidFixture}=await import('./helpers/warehouse-prepaid.js'),{opPin:p}=await import('./helpers/warehouse-job-stock.js');
    const s=await prepaidFixture(f),one=await s.release(1);await s.release(2);await s.release(3);
    const credit=await s.payables.bill('950000','PREPAID-CANCELLATION','credit');
    const d={schedule:p(s.source),credit,amountCents:'900000',effectiveDate:s.day,evidence:'Executed cancellation for unused coverage, supported by the accepted credit.'};
    assert.equal((await f.command('terminate_prepaid_expense',{...d,amountCents:'900001'})).statusCode,409);
    const closed=await f.save('terminate_prepaid_expense',d,'reviewer');assert.equal(closed.result.balanceCents,'0');assert.equal(closed.result.terminationExpenseCents,'0');
    assert.equal(closed.result.recognizedBeforeCents,'300000');assert.equal(closed.result.refundCents,'900000');
    assert.equal(closed.result.creditRemainingCents,'50000');
    const {stockForSupplierDocument}=await import('./helpers/warehouse-value-finance.js');
    const doc=(await s.payables.native.getPayable(credit.recordId)).effectiveRecord;
    const stock=await stockForSupplierDocument(f,s.payables.native,doc);
    const returned=await f.save('return_supplier_stock',{receipt:p(stock.intake),opening:p(stock.opening),quantity:'1',effectiveDate:s.day,evidence:'Physical return on the same supplier line'});
    const claim=await f.save('value_supplier_stock_return',{returned:p(returned),receipt:p(stock.provisional)},'reviewer');
    const applied=await f.save('allocate_inventory_supplier_credit',{claim:p(claim),credit,amountCents:'1000',reference:'Apply remaining credit to returned unit'},'reviewer');
    assert.equal(applied.result.remainingCreditCents,'49000');assert.equal(applied.result.outstandingClaimCents,'0');
    assert.equal((await f.get(ops+'/'+one.recordId)).json().latest.sha256,one.sha256);
    assert.equal((await f.command('allocate_prepaid_period',s.expense(4))).statusCode,409);
  }finally{await f.close();}
});

test('P8CS compares eleven thousand of prepaid schedules to 11050 of external control with independent same-cutoff review',async()=>{
  const f=await warehouse();
  try{
    const {prepaidFixture}=await import('./helpers/warehouse-prepaid.js'),{opPin:p}=await import('./helpers/warehouse-job-stock.js');
    const s=await prepaidFixture(f),expense=await s.release(1),observation=await f.save('observe_prepaid_control',{cutoff:s.day,account:'1300 Prepaid',
      controlCents:'1105000',reference:'Branch prepaid trial balance',scope:'All prepaid schedules in this branch in USD.'});
    const d={control:p(observation),review:'Fifty dollars pending investigation.'};
    assert.equal((await f.command('reconcile_prepaid_control',d)).statusCode,409);
    const r=await f.save('reconcile_prepaid_control',d,'reviewer');assert.equal(r.result.scheduleCents,'1100000');assert.equal(r.result.differenceCents,'5000');
    assert.equal(r.result.rows[0].movements[0].sha256,expense.sha256);
    await s.release(2);assert.equal((await f.get(ops+'/'+r.recordId)).json().latest.sha256,r.sha256);
  }finally{await f.close();}
});

test('P8CT recognizes a covered month only against funded customer coverage and its completed visit',async()=>{
  const f=await warehouse();
  try{
    const {agreementFundingFixture,manyAgreementSources}=await import('./helpers/warehouse-agreement-funding.js'),{opPin:p}=await import('./helpers/warehouse-job-stock.js');
    const s=await agreementFundingFixture(f);
    const d={agreement:s.agreement,funding:s.funding,amountCents:'120000',policy:'equal_months_with_completed_visit',evidence:'Signed annual service scope and receipt allocation.'};
    const excess=await f.command('record_funded_service_coverage',{...d,amountCents:'120001'});
    assert.equal(excess.statusCode,409,excess.body);
    const funded=await f.save('record_funded_service_coverage',d,'reviewer'),earned={coverage:p(funded),delivery:s.delivery,cutoff:s.end,review:'Matched the completed month and service ticket.'};
    assert.equal((await f.command('recognize_delivered_coverage',{...earned,cutoff:s.start})).statusCode,409);
    const r=await f.save('recognize_delivered_coverage',earned,'reviewer');assert.equal(r.result.earnedCents,'10000');assert.equal(r.result.unearnedCents,'110000');
    assert.equal((await f.command('recognize_delivered_coverage',earned,'reviewer')).statusCode,409);
    const page=await f.get(ops+'/agreement-sources?kind=delivery&limit=1');assert.equal(page.statusCode,200,page.body);assert.equal(page.json().items[0].sha256,s.delivery.sha256);
    const next=await s.renewal(),advance={...d,agreement:next.agreement,amountCents:'1000'};
    assert.equal((await f.command('record_funded_service_coverage',advance)).statusCode,409);
    const renewed=await f.save('record_funded_service_coverage',{...advance,funding:next.funding},'reviewer');
    assert.equal(renewed.result.prepaidCents,'1000');assert.ok(renewed.result.from>funded.result.through);
    const [boundary,lastButOne,last]=await manyAgreementSources(f,s.agreement.sectionId);
    const after=(cursor:string)=>f.get(ops+'/agreement-sources?kind=agreement&limit=1&afterId='+cursor);
    const expectedTail=[lastButOne!,last!,s.agreement.eventId,next.agreement.eventId].filter(id=>id>boundary!).sort();
    let cursor=boundary!;
    for(const [i,id] of expectedTail.entries()){
      const late=await after(cursor);assert.equal(late.statusCode,200,late.body);
      assert.equal(late.json().items[0].eventId,id);assert.equal(late.json().nextAfterId,i===expectedTail.length-1?null:id);cursor=id;
    }
    const {withScope}=await import('../src/db/scope.js');
    await withScope(f.db.owner,f.admin,c=>c.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'properties:read') WHERE id=$1",[f.admin.subject]));
    assert.equal((await f.get(ops+'/agreement-sources?kind=delivery&limit=1')).statusCode,403);
  }finally{await f.close();}
});

test('P8CU links warranty work and two controlled cost sources to the original roof without counting accepted service fuel, AP or installation twice',async()=>{
  const f=await warehouse();try{
    const {recordedThrough}=await import('../src/stock/operations/p8cu.js'),boundary=new Date('2026-11-22T00:15:00Z');
    assert.equal(recordedThrough('2026-11-22',boundary),'2026-11-22');assert.throws(()=>recordedThrough('2026-11-23',boundary));
    const {warehouseServiceProfit}=await import('./helpers/warehouse-service-profit.js'),s=await warehouseServiceProfit(f),header={jobId:s.job,ticket:s.ticket},snapshot={...header,cutoff:s.cutoff,review:'Controller service profit review.'};
    const before=await f.save('review_service_profitability',snapshot,'reviewer');assert.equal(before.result.observedRevenueCents,'7000');assert.equal(before.result.actualCents,'9650');
    const inv={...header,handoff:equipmentPin(s.inventory),serviceCost:null,evidence:'Two flashing pieces for the callback.'};
    await f.save('attribute_service_inventory_cost',inv,'reviewer');assert.equal((await f.command('attribute_service_inventory_cost',inv,'reviewer')).statusCode,409);
    const eq={...header,handoff:equipmentPin(s.equipment),equipmentLine:s.equipmentLine,serviceCost:s.serviceCost,evidence:'Same fleet card line as the service observation.'};
    assert.equal((await f.command('attribute_service_equipment_cost',{...eq,equipmentLine:{...s.equipmentLine,sha256:'0'.repeat(64)}},'reviewer')).statusCode,409);
    const allocation=await f.save('attribute_service_equipment_cost',eq,'reviewer');const after=await f.save('review_service_profitability',snapshot,'reviewer');
    assert.deepEqual([after.result.countedServiceCents,after.result.inventoryCents,after.result.equipmentCents,after.result.actualCents,after.result.marginCents],['6650','2400','3000','12050','-5050']);
    assert.equal(after.result.callbackCostCents,'12050');assert.equal(after.result.roofSections[0].originJobId,s.originalJob.id);
    assert.equal(after.result.roofSections[0].installationControl.installationCostCents,s.originalCostCents);assert.deepEqual(after.result.roofSections,before.result.roofSections);
    assert.equal((await f.get(ops+'/'+before.recordId)).json().latest.result.actualCents,'9650');
    assert.equal((await f.command('review_service_profitability',{...snapshot,ticket:{...s.ticket,positionSha256:'0'.repeat(64)}},'reviewer')).statusCode,409);
    await f.save('withdraw_service_attribution',{attribution:equipmentPin(allocation),reason:'Correct the supporting ticket assignment.'});
    const corrected=await f.save('review_service_profitability',snapshot,'reviewer');assert.equal(corrected.result.equipmentCents,'0');assert.equal(corrected.result.actualCents,'12050');
    assert.equal((await f.get(ops+'/'+after.recordId)).json().latest.result.equipmentCents,'3000');
  }finally{await f.close();}
});

test('P8CV independently reconciles four dated source workflows and reproduces the initial packet after a same-cutoff correction',async()=>{
  const f=await warehouse();try{
    const {crossClose}=await import('./helpers/warehouse-cross-close.js'),{opPin:p}=await import('./helpers/warehouse-job-stock.js'),s=await crossClose(f);
    const d={cutoff:s.cutoff,stock:p(s.stock),prepaid:p(s.prepaid),evidence:'Source log for branch close.'};
    const wrongDate=new Date(Date.parse(s.cutoff+'T00:00:00Z')-86400000).toISOString().slice(0,10);
    assert.equal((await f.command('prepare_cross_workflow_reconciliation',{...d,cutoff:wrongDate})).statusCode,409);
    const prep=await f.save('prepare_cross_workflow_reconciliation',d),r=prep.result,parts=r.sections;
    assert.equal(parts.stock.differenceCents,'500');assert.equal(parts.prepaid.differenceCents,'1000');assert.equal(parts.equipment.externalCents,'3000');
    assert.equal(parts.service.reviewedTickets,1);assert.equal(parts.service.actualCents,'12050');assert.equal(parts.service.observedRevenueCents,'7000');assert.equal(parts.service.staleTickets,0);
    const decision={packet:p(prep),decision:'acknowledge_differences',review:'Stock and prepaid differences recorded for follow-up.'};
    assert.equal((await f.command('review_cross_workflow_reconciliation',decision)).statusCode,409);
    assert.equal((await f.command('review_cross_workflow_reconciliation',{...decision,decision:'confirm_matched'},'reviewer')).statusCode,409);
    const reviewed=await f.save('review_cross_workflow_reconciliation',decision,'reviewer'),newStock=await s.correction();
    await f.save('withdraw_service_attribution',{attribution:p(s.attributed),reason:'Independent reassessment of service cost ownership.'});
    assert.equal((await f.command('prepare_cross_workflow_reconciliation',d)).statusCode,409);
    const current=await f.save('prepare_cross_workflow_reconciliation',{...d,stock:p(newStock)});
    assert.equal(current.result.sections.stock.differenceCents,'0');assert.equal(current.result.sections.service.staleTickets,1);assert.notEqual(current.result.packetSha256,r.packetSha256);
    const proved=await f.save('reproduce_cross_workflow_reconciliation',{packet:p(reviewed)},'reviewer');assert.equal(proved.result.packetSha256,r.packetSha256);
    const url=ops+'/reconciliations/'+prep.recordId+'/reproduce?revision='+prep.revision+'&sha256='+prep.sha256;
    const old=await f.get(url);assert.equal(old.statusCode,200,old.body);assert.deepEqual(old.json().sections,parts);assert.equal(old.json().reproduced,true);
    assert.equal((await f.get(url,'counter')).statusCode,403);assert.equal((await f.get(url.replace(prep.sha256,'0'.repeat(64)))).statusCode,409);
    const observed=await f.save('observe_prepaid_control',{cutoff:s.cutoff,account:'1300 Prepaid',controlCents:'110000',reference:'Corrected prepaid control B',scope:'All branch prepaid schedules in USD.'});
    const balanced=await f.save('reconcile_prepaid_control',{control:p(observed),review:'Confirmed corrected independent trial balance.'},'reviewer');
    await s.serviceReview();
    const corrected={...d,stock:p(newStock),prepaid:p(balanced)},matched=await f.save('prepare_cross_workflow_reconciliation',corrected);
    assert.equal(matched.result.disposition,'matched');
    await f.save('review_cross_workflow_reconciliation',{...decision,packet:p(matched),decision:'confirm_matched'},'reviewer');
    const {openingValues}=await import('./helpers/service-ticket-fixture.js');
    const freshTicket=await f.post('/v1/jobs/'+s.header.jobId.id+'/service-tickets',{jobRevision:s.header.jobId.revision,values:openingValues});assert.equal(freshTicket.statusCode,201,freshTicket.body);
    const incomplete=await f.save('prepare_cross_workflow_reconciliation',corrected);
    assert.equal(incomplete.result.sections.service.missingTickets,1);assert.equal(incomplete.result.disposition,'needs_review');
    assert.equal((await f.get(url)).json().packetSha256,r.packetSha256);
    const {withScope}=await import('../src/db/scope.js');
    await withScope(f.db.owner,f.reviewer,c=>c.query('UPDATE roof_ops.identity_member SET branch_ids=$2 WHERE id=$1',[f.reviewer.subject,[f.reviewer.branchIds[0]]]));
    assert.equal((await f.get(url,'reviewer')).statusCode,403);assert.equal((await f.get(ops+'/'+prep.recordId,'reviewer')).statusCode,404);
    const hidden=(await f.get(ops+'?action=prepare_cross_workflow_reconciliation','reviewer')).json();assert.deepEqual(hidden.items,[]);
    await withScope(f.db.owner,f.reviewer,c=>c.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'payables:read') WHERE id=$1",[f.reviewer.subject]));
    assert.equal((await f.get(url,'reviewer')).statusCode,403);assert.equal((await f.get(ops+'/'+prep.recordId,'reviewer')).statusCode,404);
  }finally{await f.close();}
});
