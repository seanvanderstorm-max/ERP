import assert from 'node:assert/strict';
import {test} from 'node:test';
import {billingFixture,billingSetup} from './helpers/service-billing-cases.js';

test('external document lines have one allocation per accounting system and credit totals stop at the exact remaining cent',async()=>{
  const fixture=await billingFixture();
  try{
    const before=await fixture.f.effects(),first=await billingSetup(fixture,'P7FJ'),second=await billingSetup(fixture,'P7FJ',{P7EL:{technician:'Tech 15'}});
    const invoice=async(s:typeof first,changes:object)=>{
      const r=await s.post('invoice_observed',await s.command({...s.values,...changes}));
      return r;
    };
    const a=await invoice(first,{});assert.equal(a.statusCode,201,a.body);
    const duplicate=await invoice(second,{invoiceRef:'  INVOICE  381  LINE  3 '});
    assert.equal(duplicate.statusCode,400,duplicate.body);
    const b=await invoice(second,{invoiceRef:'Invoice 382 line 3'});assert.equal(b.statusCode,201,b.body);
    async function memo(s:typeof first,id:string,creditRef:string,creditCents:number){
      return s.post('credit_observed',await s.command({invoice:id,creditRef,creditCents,creditedOn:'2025-05-08',reason:'Adjustment per customer correspondence'}));
    }
    const id=a.json().event.id;
    const part=await memo(first,id,'CM 1 line 1',2500);assert.equal(part.statusCode,201,part.body);
    assert.equal((await memo(second,b.json().event.id,'cm  1 LINE 1',2500)).statusCode,400);
    assert.equal((await memo(first,id,'CM 2 line 1',7001)).statusCode,400);
    const rest=await memo(first,id,'CM 2 line 1',7000);assert.equal(rest.statusCode,201,rest.body);
    assert.equal((await memo(first,id,'CM 3 line 1',1)).statusCode,400);
    const receipt=await first.post('invoice_reconcile',await first.command({invoice:id,comparedOn:'2025-05-09',externalNetCents:0,
      result:'Matched',source:'Invoice balance after both credits'}),'reviewer');
    assert.equal(receipt.statusCode,201,receipt.body);assert.equal(receipt.json().event.amountCents,'0');
    const reversed=await first.post('bill_line_void',await first.command({line:first.events.get('P7EY')!.id,source:'Correction request',reason:'Rate discrepancy'}),'reviewer');
    assert.equal(reversed.statusCode,400,reversed.body);
    assert.deepEqual(await fixture.f.effects(),before);
  }finally{await fixture.close();}
});
