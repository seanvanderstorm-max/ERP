import {test} from 'node:test';
import assert from 'node:assert/strict';
import {customerActivity} from '../src/statements/packet.js';
// Pure-function cases with made-up journals: a reversal dated after the cutoff must not retroactively
// remove the original from an earlier statement. Hashes are placeholders; the function does not verify them.
const C='11111111-1111-4111-8111-111111111111';
let n=0;const id=()=>`00000000-0000-4000-8000-${String(++n).padStart(12,'0')}`;
const base=(kind:string,day:string,extra:Record<string,unknown>)=>({id:id(),kind,target_id:null,source_version_id:id(),sha256:'0'.repeat(64),created_at:new Date('2026-10-'+day.slice(-2)+'T12:00:00Z'),...extra});
function invoice(day:string,cents:string,source=id()){const j=base('entry',day,{source_id:source,payload:{sourceKind:'invoice',customer:{id:C,name:'C'},accountingDate:day,rows:[{component:'ar_control',debitCents:cents,creditCents:'0'},{component:'earned_revenue',debitCents:'0',creditCents:cents}]}});return j as any;}
function reverseAr(target:any,day:string){return base('reversal',day,{source_id:target.source_id,target_id:target.id,payload:{...target.payload,accountingDate:day,rows:target.payload.rows.map((r:any)=>({...r,debitCents:r.creditCents,creditCents:r.debitCents}))}}) as any;}
function receipt(day:string,cents:string,source=id()){return base('entry',day,{source_id:source,payload:{sourceKind:'receipt',fundingKind:null,customer:{id:C,name:'C'},accountingDate:day,debitCents:cents,funding:null,rows:[{component:'bank',debitCents:cents,creditCents:'0'},{component:'unapplied',debitCents:'0',creditCents:cents}]}}) as any;}
function application(day:string,cents:string,inv:any,rec:any){return base('entry',day,{source_id:id(),payload:{sourceKind:'application',fundingKind:'receipt',customer:{id:C,name:'C'},accountingDate:day,debitCents:cents,funding:{id:rec.source_id,journal:{id:rec.id}},rows:[{component:'unapplied',debitCents:cents,creditCents:'0'},{component:'invoice_ar',debitCents:'0',creditCents:cents,invoiceId:inv.source_id,arJournalId:inv.id}]}}) as any;}
function reverseCash(target:any,day:string){return base('reversal',day,{source_id:target.source_id,target_id:target.id,payload:{...target.payload,accountingDate:day,rows:target.payload.rows.map((r:any)=>({...r,debitCents:r.creditCents,creditCents:r.debitCents}))}}) as any;}
const run=(cutoff:string,ar:any[],cash:any[])=>customerActivity(C,cutoff,{rows:ar},{rows:cash});

test('a receipt reversed after the cutoff is still unapplied at that cutoff',()=>{const r=receipt('2026-10-02','6000'),rev=reverseCash(r,'2026-10-20');
 const early=run('2026-10-10',[],[r,rev]);assert.equal(early.balances.unappliedReceiptsCents,'6000');assert.equal(early.excluded.length,1);assert.equal(early.activity[0]!.reversedAfterCutoff,true);
 const late=run('2026-10-25',[],[r,rev]);assert.equal(late.balances.unappliedReceiptsCents,'0');assert.equal(late.control.matched,true);});

test('an invoice reversed after the cutoff stays on the invoice table with a matched control',()=>{const inv=invoice('2026-10-01','10000'),rev=reverseAr(inv,'2026-10-20');
 const early=run('2026-10-10',[inv,rev],[]);assert.equal(early.invoices.length,1);assert.equal(early.balances.arMovementCents,'10000');assert.equal(early.balances.invoiceRemainingCents,'10000');assert.equal(early.control.matched,true);
 const late=run('2026-10-25',[inv,rev],[]);assert.equal(late.invoices.length,0);assert.equal(late.balances.arMovementCents,'0');assert.equal(late.control.matched,true);});

test('a receipt application reversed after the cutoff still reduces the invoice at that cutoff',()=>{const inv=invoice('2026-10-01','10000'),r=receipt('2026-10-02','6000'),app=application('2026-10-03','6000',inv,r),rev=reverseCash(app,'2026-10-20');
 const early=run('2026-10-10',[inv],[r,app,rev]);assert.equal(early.invoices[0]!.remainingCents,'4000');assert.equal(early.balances.unappliedReceiptsCents,'0');assert.equal(early.balances.arMovementCents,'4000');assert.equal(early.control.matched,true);
 const late=run('2026-10-25',[inv],[r,app,rev]);assert.equal(late.invoices[0]!.remainingCents,'10000');assert.equal(late.balances.unappliedReceiptsCents,'6000');assert.equal(late.control.matched,true);});

test('an invoice correction keeps the replacement distinct from the reversed original',()=>{const source=id(),v1=invoice('2026-10-01','10000',source),rev=reverseAr(v1,'2026-10-15'),v2={...invoice('2026-10-01','9000',source),kind:'replacement',target_id:v1.id};v2.created_at=new Date('2026-10-16T12:00:00Z');
 const late=run('2026-10-31',[v1,rev,v2],[]);assert.equal(late.invoices.length,1);assert.equal(late.invoices[0]!.journalId,v2.id);assert.equal(late.balances.arMovementCents,'9000');assert.equal(late.control.matched,true);
 const mid=run('2026-10-10',[v1,rev,v2],[]);assert.equal(mid.invoices.length,2);assert.equal(mid.balances.arMovementCents,'19000');assert.equal(mid.control.matched,true);});
