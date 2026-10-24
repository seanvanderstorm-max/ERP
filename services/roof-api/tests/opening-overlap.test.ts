import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openingOverlap,openingFigures} from '../src/openings/packet.js';
const A='aaaaaaaa-0000-4000-8000-000000000001',B='bbbbbbbb-0000-4000-8000-000000000002',C='cccccccc-0000-4000-8000-000000000003';
const j=(id:string,customer:string,day:string,kind='posting')=>({id,kind,sha256:id.repeat(8).slice(0,64),payload:{customer:{id:customer},accountingDate:day}});
test('overlap lists only declared customers with activity on or before the as-of date',()=>{
 const ar={rows:[j('a1',A,'2026-01-31'),j('a2',A,'2026-02-01'),j('b1',B,'2026-01-01'),j('c1',C,'2026-01-01')]},cash={rows:[j('a3',A,'2026-01-15','reversal'),j('a4',A,'2026-03-01')]};
 const o=openingOverlap(new Set([A,B]),'2026-01-31',ar,cash);
 assert.deepEqual(o.map(x=>x.ledger+':'+x.id),['ar:a1','ar:b1','cash:a3']);assert.ok(o.every(x=>x.accountingDate<='2026-01-31'&&x.customerId!==C));
 assert.deepEqual(openingOverlap(new Set([A]),'2025-12-31',ar,cash),[]);assert.equal(openingOverlap(new Set([A]),'2026-02-01',ar,cash).length,3);});
test('later activity (after the as-of date) is never an overlap, and journals without a customer are ignored',()=>{
 assert.deepEqual(openingOverlap(new Set([A]),'2026-01-01',{rows:[j('a2',A,'2026-01-02'),{id:'x',kind:'p',sha256:'0',payload:{accountingDate:'2025-01-01'}}]},{rows:[]}),[]);});
test('AR opening is invoices minus unapplied credits, receipts stay separate, difference is not adjusted',()=>{
 const names=new Map([[A,{name:'A',revision:1}]]),f=openingFigures([{customerId:A,kind:'invoice_open',cents:'900000000000'},{customerId:A,kind:'unapplied_credit',cents:'1'},{customerId:A,kind:'unapplied_receipt',cents:'50'}],'1',names);
 assert.equal(f.customers[0]!.arOpeningCents,'899999999999');assert.equal(f.customers[0]!.unappliedReceiptsCents,'50');assert.equal(f.totals.arOpeningCents,'899999999999');assert.equal(f.control.differenceCents,'899999999998');assert.equal(f.control.matched,false);
 assert.equal(openingFigures([{customerId:A,kind:'unapplied_credit',cents:'7'}],'-7',names).control.matched,true);});
