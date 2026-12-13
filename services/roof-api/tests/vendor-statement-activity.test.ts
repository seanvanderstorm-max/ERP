import {test} from 'node:test';
import assert from 'node:assert/strict';
import {vendorActivity,sourceStatus,apStatementJournals,paymentStatementJournals} from '../src/vendor-statements/packet.js';
import {vendorStatementOpening} from '../src/vendor-statements/opening.js';
import {proposalHash} from '../src/proposals/presentation.js';
import {disbursementShadowLines} from '../src/disbursement-shadow/packet.js';

const V='11111111-1111-4111-8111-111111111111';
let serial=0;
const id=()=>`00000000-0000-4000-8000-${String(++serial).padStart(12,'0')}`;
const base=(kind:string,day:string,extra:Record<string,unknown>)=>({id:id(),kind,target_id:null,source_version_id:id(),sha256:'0'.repeat(64),created_at:new Date(day+'T12:00:00Z'),...extra});
function payable(day:string,cents:string,kind='bill',source=id()):any{return base('entry',day,{source_id:source,sourceSnapshot:{kind,data:{reference:kind+'-reference',dueDate:'2026-10-31'},packet:{source:{effective:{snapshot:{data:{vendorId:V}}}}}},payload:{accountingDate:day,rows:[{vendorId:V,component:'ap_control',debitCents:kind==='bill'?'0':cents,creditCents:kind==='bill'?cents:'0'},{vendorId:V,component:'expense',debitCents:kind==='bill'?cents:'0',creditCents:kind==='bill'?'0':cents}]}});}
function payment(day:string,cents:string):any{return base('entry',day,{source_id:id(),payload:{sourceKind:'payment',vendor:{id:V},accountingDate:day,debitCents:cents,funding:null,rows:[{component:'bank',debitCents:'0',creditCents:cents},{component:'unapplied',debitCents:cents,creditCents:'0'}]}});}
function application(day:string,cents:string,bill:any,funding:any,fundingKind='payment'):any{return base('entry',day,{source_id:id(),payload:{sourceKind:'application',fundingKind,vendor:{id:V},accountingDate:day,debitCents:cents,funding:{id:funding.source_id,journal:{id:funding.id}},paymentPosting:fundingKind==='payment'?{id:funding.id}:null,rows:[{component:'bill_ap',debitCents:cents,creditCents:'0',billId:bill.source_id,apJournalId:bill.id},{component:fundingKind==='payment'?'unapplied':'credit_ap',debitCents:'0',creditCents:cents,apJournalId:bill.id}]}});}
function reverse(target:any,day:string):any{return base('reversal',day,{source_id:target.source_id,source_version_id:target.source_version_id,target_id:target.id,sourceSnapshot:target.sourceSnapshot,payload:{...target.payload,accountingDate:day,rows:target.payload.rows.map((r:any)=>({...r,debitCents:r.creditCents,creditCents:r.debitCents}))}});}
const run=(cutoff:string,ap:any[],payments:any[])=>vendorActivity(V,cutoff,{rows:ap},{rows:payments});

test('supplier statement counts vendor credit recognition once and separates unapplied payments',()=>{
 const bill=payable('2026-10-01','10000'),credit=payable('2026-10-02','2000','credit'),pay=payment('2026-10-03','6000'),pa=application('2026-10-04','5000',bill,pay),ca=application('2026-10-05','1500',bill,credit,'credit');
 const r=run('2026-10-10',[bill,credit],[pay,pa,ca]);
 assert.deepEqual(r.balances,{billRecognizedCents:'10000',vendorCreditRecognizedCents:'2000',paymentRecognizedCents:'6000',paymentAppliedCents:'5000',vendorCreditAppliedCents:'1500',unappliedPaymentsCents:'1000',unallocatedVendorCreditsCents:'500',billRemainingCents:'3500',apMovementCents:'3000'});
 assert.equal(r.control.matched,true);assert.equal(r.credits[0]!.allocatedCents,'1500');assert.equal(r.activity.some((x:any)=>x.invalidDependency),false);
});

test('a payment reversed after cutoff remains unapplied at the earlier cutoff',()=>{
 const pay=payment('2026-10-02','6000'),rev=reverse(pay,'2026-10-20');
 const early=run('2026-10-10',[],[pay,rev]);assert.equal(early.balances.unappliedPaymentsCents,'6000');assert.equal(early.excluded.length,1);assert.equal(early.activity[0]!.reversedAfterCutoff,true);
 assert.equal(run('2026-10-25',[],[pay,rev]).balances.unappliedPaymentsCents,'0');
});

test('a bill reversed after cutoff remains on the earlier bill table',()=>{
 const bill=payable('2026-10-01','10000'),rev=reverse(bill,'2026-10-20');
 const early=run('2026-10-10',[bill,rev],[]);assert.equal(early.bills.length,1);assert.equal(early.balances.apMovementCents,'10000');assert.equal(early.control.matched,true);
 const late=run('2026-10-25',[bill,rev],[]);assert.equal(late.bills.length,0);assert.equal(late.balances.apMovementCents,'0');assert.equal(late.control.matched,true);
});

test('an application reversal restores the bill and unapplied payment only from its accounting date',()=>{
 const bill=payable('2026-10-01','10000'),pay=payment('2026-10-02','6000'),app=application('2026-10-03','6000',bill,pay),rev=reverse(app,'2026-10-20');
 const early=run('2026-10-10',[bill],[pay,app,rev]);assert.equal(early.bills[0]!.remainingCents,'4000');assert.equal(early.balances.unappliedPaymentsCents,'0');assert.equal(early.control.matched,true);
 const late=run('2026-10-25',[bill],[pay,app,rev]);assert.equal(late.bills[0]!.remainingCents,'10000');assert.equal(late.balances.unappliedPaymentsCents,'6000');assert.equal(late.control.matched,true);
});

test('credit allocation reversal restores credit availability without changing AP movement',()=>{
 const bill=payable('2026-10-01','10000'),credit=payable('2026-10-02','2000','credit'),app=application('2026-10-03','1500',bill,credit,'credit'),rev=reverse(app,'2026-10-20');
 const early=run('2026-10-10',[bill,credit],[app,rev]),late=run('2026-10-25',[bill,credit],[app,rev]);assert.equal(early.balances.apMovementCents,'8000');assert.equal(late.balances.apMovementCents,'8000');assert.equal(late.balances.unallocatedVendorCreditsCents,'2000');assert.equal(late.bills[0]!.remainingCents,'10000');assert.equal(late.control.matched,true);
});

test('a corrected bill retains distinct original and replacement journal identities',()=>{
 const original=payable('2026-10-01','10000'),rev=reverse(original,'2026-10-15'),replacement={...payable('2026-10-01','9000','bill',original.source_id),kind:'replacement',target_id:original.id,created_at:new Date('2026-10-16T12:00:00Z')};
 const late=run('2026-10-31',[original,rev,replacement],[]);assert.equal(late.bills.length,1);assert.equal(late.bills[0]!.journalId,replacement.id);assert.equal(late.balances.apMovementCents,'9000');assert.equal(late.control.matched,true);
});

test('invalid and future-cutoff dependencies are disclosed using the funding credit journal',()=>{
 const bill=payable('2026-10-01','10000'),credit=payable('2026-10-20','2000','credit'),app=application('2026-10-03','1500',bill,credit,'credit');
 const early=run('2026-10-10',[bill,credit],[app]);assert.equal(early.activity.find((x:any)=>x.kind==='credit_application')!.dependencyAfterCutoff,true);
 const missing=run('2026-10-25',[bill],[app]);assert.equal(missing.activity.find((x:any)=>x.kind==='credit_application')!.invalidDependency,true);
});

test('payment application without an active funding payment discloses its invalid dependency',()=>{
 const bill=payable('2026-10-01','10000'),pay=payment('2026-10-02','5000'),app=application('2026-10-03','5000',bill,pay);
 const r=run('2026-10-10',[bill],[app]);assert.equal(r.activity[1]!.invalidDependency,true);assert.equal(r.balances.unappliedPaymentsCents,'-5000');
});

test('supplier activity keeps cents exact beyond JavaScript safe integers and filters other vendors',()=>{
 const bill=payable('2026-10-01','9007199254740993'),other=payable('2026-10-01','7');other.payload.rows.forEach((l:any)=>{l.vendorId='other';});other.sourceSnapshot.packet.source.effective.snapshot.data.vendorId='other';
 const r=run('2026-10-10',[bill,other],[]);assert.equal(r.balances.apMovementCents,'9007199254740993');assert.equal(r.bills.length,1);assert.equal(r.control.matched,true);
});

const declaration=()=>({versionId:'declaration',sha256:'h',packet:{asOf:'2026-09-30',basisSha256:'basis',vendors:[{vendorId:V,billsOpenCents:'10000',vendorCreditsCents:'1000',prepaymentsCents:'500',apOpeningCents:'9000'}],lines:[{vendorId:V,kind:'bill_open',cents:'10000'}]}});
test('declared supplier opening stays separate from movement and bill allocation',()=>{
 const bill=payable('2026-10-01','3000'),pay=payment('2026-10-02','700'),r=run('2026-10-10',[bill],[pay]),o=vendorStatementOpening(declaration(),V,'2026-10-10',r.balances,{rows:[bill]},{rows:[pay]});
 assert.equal(o.closingApCents,'12000');assert.equal(o.closingUnappliedPaymentsCents,'1200');assert.equal(r.bills.length,1);assert.equal(r.bills[0]!.billedCents,'3000');assert.equal(o.applied,true);
});

test('supplier opening is unapplied for AP or supplier payment overlap including reversed historical movement',()=>{
 const decl=declaration(),balances=run('2026-10-10',[],[]).balances;
 const bill=payable('2026-09-30','100'),pay=payment('2026-09-29','500'),rev=reverse(pay,'2026-09-30');
 assert.equal(vendorStatementOpening(decl,V,'2026-10-10',balances,{rows:[bill]},{rows:[]}).applied,false);
 const o=vendorStatementOpening(decl,V,'2026-10-10',balances,{rows:[]},{rows:[pay,rev]});assert.equal(o.applied,false);assert.equal(o.overlapCount,2);
});

test('supplier opening stays unknown when absent, undeclared or after cutoff',()=>{
 const balances=run('2026-10-10',[],[]).balances,empty={rows:[]};assert.equal(vendorStatementOpening(null,V,'2026-10-10',balances,empty,empty).reason,'no_accepted_declaration');assert.equal(vendorStatementOpening(declaration(),'other','2026-10-10',balances,empty,empty).reason,'vendor_not_declared');assert.equal(vendorStatementOpening(declaration(),V,'2026-09-29',balances,empty,empty).reason,'declaration_after_cutoff');
});

test('a later current replacement is disclosed as after cutoff even when its original was inside cutoff',async()=>{
 const original=payable('2026-10-01','10000'),rev=reverse(original,'2026-10-20'),replacement={...payable('2026-10-21','9000','bill',original.source_id),kind:'replacement',target_id:original.id},view=run('2026-10-10',[original,rev,replacement],[]);
 const query={query:async()=>({rows:[{id:original.source_id,kind:'bill',state:'accepted',version_id:replacement.source_version_id}]})};
 const status=await sourceStatus(query as any,'2026-10-10',view.activity,view.excluded);
 assert.equal(status.sources[0]!.journalId,replacement.id);assert.equal(status.sources[0]!.status,'posted_after_cutoff');assert.equal(status.postedAfterCutoffCount,1);assert.equal(view.balances.apMovementCents,'10000');assert.equal(view.bills[0]!.journalId,original.id);
});

function retainedSourceFixture(ledger:'ap'|'payment'){
 const sourceId=id(),versionId=id(),documentId=id(),jobId=id(),branchId=id(),day='2026-10-02';
 const source:any={id:sourceId,kind:ledger==='ap'?'bill':'payment',state:'accepted',effectiveRevision:1,data:ledger==='ap'?{sourceId:documentId,accountingDate:day}:{vendorId:V,amountCents:'100'},packet:ledger==='ap'?{vendor:{id:V},source:{effective:{snapshot:{jobId,branchId,data:{vendorId:V}}}},calculation:{rows:[{component:'ap_control',accountCode:'AP',debitCents:'0',creditCents:'100'},{component:'expense',accountCode:'E',debitCents:'100',creditCents:'0'}]}}:{vendor:{id:V}}};
 const version:any={id:versionId,record_id:sourceId,number:1,action:'accept',snapshot:source,snapshot_sha256:proposalHash(source),created_at:new Date('2026-10-01T00:00:00Z')},pin={id:sourceId,versionId,sha256:version.snapshot_sha256},policyData={bankAccountCode:'B',apAccountCode:'AP',unappliedAccountCode:'U'};
 const rows=ledger==='ap'?source.packet.calculation.rows.map((l:any)=>({...l,jobId,branchId,vendorId:V,sourceId:documentId})):disbursementShadowLines(source,policyData);
 const payload=ledger==='ap'?{source:pin,sourceDocumentId:documentId,accountingDate:day,rows}:{source:pin,sourceKind:'payment',vendor:{id:V},accountingDate:day,policyData,rows};
 const journal:any={id:id(),kind:'entry',source_id:sourceId,source_version_id:versionId,target_id:null,payload,sha256:proposalHash(payload),created_at:new Date(day+'T12:00:00Z')},journals=[journal];
 const client={query:async(sql:string)=>{if(sql.includes('shadow_journal'))return {rows:journals};if(sql.includes('_version'))return {rows:[version]};throw Error('Unexpected source verification query');}};
 const reversal=()=>{const p={...payload,accountingDate:'2026-10-04',rows:rows.map((l:any)=>({...l,debitCents:l.creditCents,creditCents:l.debitCents}))};return {...journal,id:id(),kind:'reversal',target_id:journal.id,payload:p,sha256:proposalHash(p),created_at:new Date('2026-10-01T12:00:00Z')};};
 return {client,version,journal,journals,reversal};
}

test('AP verification rejects journals before source acceptance and reversals before their targets',async()=>{
 const f=retainedSourceFixture('ap');f.version.created_at=new Date('2026-10-03T00:00:00Z');
 await assert.rejects(apStatementJournals(f.client as any),{code:'VENDOR_STATEMENT_INTEGRITY'});
 f.version.created_at=new Date('2026-10-01T00:00:00Z');const valid=await apStatementJournals(f.client as any);assert.equal(valid.rows[0]!.sourceSnapshot,f.version.snapshot);assert.equal(Object.hasOwn(f.journal,'sourceSnapshot'),false);
 f.journals.push(f.reversal());await assert.rejects(apStatementJournals(f.client as any),{code:'VENDOR_STATEMENT_INTEGRITY'});
});

test('supplier payment verification rejects journals before acceptance and reversals before their targets',async()=>{
 const f=retainedSourceFixture('payment');f.version.created_at=new Date('2026-10-03T00:00:00Z');
 await assert.rejects(paymentStatementJournals(f.client as any),{code:'VENDOR_STATEMENT_INTEGRITY'});
 f.version.created_at=new Date('2026-10-01T00:00:00Z');assert.equal((await paymentStatementJournals(f.client as any)).rows.length,1);
 f.journals.push(f.reversal());await assert.rejects(paymentStatementJournals(f.client as any),{code:'VENDOR_STATEMENT_INTEGRITY'});
});
