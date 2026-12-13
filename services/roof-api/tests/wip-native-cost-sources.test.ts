import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {withScope} from '../src/db/scope.js';
import {createApp} from '../src/http/app.js';
import {costCommand} from '../src/job-costs/service.js';
import {historicalNativeWipCostProof,nativeCostEconomicKey,nativeWipCosts,nativeWipCostsAfter} from '../src/wip/native-cost-sources.js';
import {costFixture} from './helpers/cost-fixture.js';
import {setupDatabase} from './helpers/database.js';

test('one original cost line survives allocations, issued commitments and corrections with exact amounts and protected proof',async()=>{
  const db=await setupDatabase();
  try{
    const f=await costFixture(db),invoice=await f.prepareCostSource();
    const list=(day=f.sourceData.accountingDate,now=f.writer)=>withScope(db.pool,now,c=>nativeWipCosts(c,now,f.job,day),true);
    assert.deepEqual((await list('2000-01-01')).items,[]);
    const [before]=(await list()).items;assert.ok(before);
    assert.equal(before.amountCents,'10900');assert.equal(before.disputedCents,'900');assert.equal(before.bookStatus,'unconfirmed');
    assert.equal(before.deliveryDate,f.physical.data.deliveredOn);assert.equal(before.serviceDate,null);assert.equal(before.revision,3);
    const a=(await f.createCost('allocation',f.allocationData(invoice))).result.record;await f.acceptCost(a.id);
    assert.deepEqual((await list()).items,[before]);
    assert.equal(before.economicKey,nativeCostEconomicKey('  '+before.vendorName.toUpperCase()+'  ',before.reference.toLowerCase(),before.lineKey,before.evidenceKind));
    assert.notEqual(before.economicKey,nativeCostEconomicKey(before.vendorName,before.reference,before.lineKey,'credit'));
    const credit=(await f.createCost('source',{...f.sourceData,reference:'CREDIT-19',evidenceKind:'credit'},'credit-19')).result.record;
    await f.acceptCost(credit.id);
    assert.equal((await list()).items.find(v=>v.sourceId===credit.id)!.amountCents,'-10900');
    await costCommand(db.pool,f.writer,'revise',{reason:'Supplier corrected the total'},randomUUID(),invoice.id,3);
    assert.ok((await list()).items.some(s=>s.sha256===before.sha256));
    await costCommand(db.pool,f.writer,'update',{data:{...f.sourceData,lines:[{...f.sourceData.lines[0],baseCents:'11000'}]}},randomUUID(),invoice.id,4);
    await f.acceptCost(invoice.id,5,'corrected-supplier-total');
    const revised=(await list()).items.find(v=>v.sourceId===invoice.id)!;
    assert.equal(revised.amountCents,'11900');assert.notEqual(revised.sha256,before.sha256);
    assert.equal(revised.economicKey,before.economicKey);
    assert.deepEqual(await withScope(db.pool,f.writer,c=>historicalNativeWipCostProof(c,f.job,before),true),{source:before,privateProof:true});
    const limited={...f.writer,grants:f.writer.grants.filter(g=>g!=='documents:read')};
    assert.deepEqual(await list(f.sourceData.accountingDate,limited),{scope:'restricted',items:[]});
    const app=createApp({pool:db.pool,authenticate:async token=>token==='limited'?limited:f.writer});
    try{
      const get=(url:string,actor='full')=>app.inject({url,headers:{authorization:actor}});
      const exact=await get(before.apiPath);assert.equal(exact.statusCode,200,exact.body);
      assert.deepEqual(exact.json().source,before);assert.equal(exact.json().evidence.documents[0].versionId,f.evidence.versionId);
      assert.equal((await get(before.apiPath,'limited')).statusCode,403);
      assert.equal((await get(before.apiPath.replace(f.job.id,randomUUID()))).statusCode,404);
    }finally{await app.close();}
  }finally{await db.close();}
});

test('a later accounting window retains an evidenced service date, a delivery-only invoice and later work for cross-report reconciliation',async()=>{
  const db=await setupDatabase();
  try{
    const f=await costFixture(db),bookDate=f.sourceData.accountingDate,fieldDate=f.fieldData.fieldDate;
    assert.ok(fieldDate<bookDate);
    const fieldVersion=await withScope(db.pool,f.writer,async c=>(await c.query(
      "SELECT id FROM roof_ops.field_version WHERE record_id=$1 AND action='accept'",[f.field.id])).rows[0].id,true);
    const deliveryOnly=await f.prepareCostSource(),observed=(await f.createCost('source',{...f.sourceData,reference:'WORK-EVIDENCE-14',
      operationalRefs:[...f.sourceData.operationalRefs,{kind:'field',id:f.field.id,versionId:fieldVersion}]},'field-supported-cost')).result.record;
    await f.acceptCost(observed.id);
    const later=(cutoff:string,through:string,now=f.writer)=>withScope(db.pool,now,c=>nativeWipCostsAfter(c,now,f.job,cutoff,through),true);
    const lines=(await later(fieldDate,bookDate)).items;
    assert.equal(lines.length,2);
    const field=lines.find(v=>v.sourceId===observed.id)!,delivery=lines.find(v=>v.sourceId===deliveryOnly.id)!;
    assert.deepEqual([field.serviceDate,field.accountingDate,field.bookStatus],[fieldDate,bookDate,'unconfirmed']);
    assert.equal(delivery.serviceDate,null);assert.equal(delivery.deliveryDate,f.physical.data.deliveredOn);
    const beforeField=new Date(Date.parse(fieldDate+'T12:00:00Z')-86400000).toISOString().slice(0,10);
    assert.deepEqual((await later(beforeField,bookDate)).items,lines);
    assert.deepEqual((await later(beforeField,fieldDate)).items,[]);assert.deepEqual((await later(bookDate,bookDate)).items,[]);
    assert.deepEqual((await withScope(db.pool,f.writer,c=>historicalNativeWipCostProof(c,f.job,field),true)).source,field);
    assert.deepEqual(await later(fieldDate,bookDate,{...f.writer,grants:f.writer.grants.filter(g=>g!=='cost:read')}),{scope:'restricted',items:[]});
  }finally{await db.close();}
});
