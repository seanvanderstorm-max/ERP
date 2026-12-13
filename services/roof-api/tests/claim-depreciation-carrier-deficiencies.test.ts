import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {collectionObservationsManifest} from '../src/claim-collections/manifest.js';
import {createApp} from '../src/http/app.js';
import {deficiencyFixture} from './helpers/depreciation-deficiency.js';
import {fileHead} from './helpers/depreciation-file.js';

test('distinct requests from one carrier letter retain independent amounts, due dates and the filed edition when a sibling request is withdrawn',async()=>{
  const f=await deficiencyFixture();
  try{
    const initial=(await f.get(f.F)).json();assert.deepEqual(initial.voidableFilingIds,[f.filed.id]);assert.equal(initial.deficiencies.openCount,0);
    const key=randomUUID(),r=await f.post(f.F,f.request,key);assert.equal(r.statusCode,201,r.body);const a=r.json().event;
    assert.equal(a.data.filing.sha256,f.filed.sha256);assert.equal(a.data.packetVersion,1);assert.equal(a.data.amountCents,null);
    assert.equal((await f.post(f.F,{...f.request,...fileHead(a),itemName:' NORTH    roof slope '})).statusCode,409);
    const other={...f.request,...fileHead(a),itemName:'Final paid invoice',requestText:'Provide paid invoice',dueDate:'2020-01-01',amountCents:'0'};
    const z=await f.post(f.F,other);assert.equal(z.statusCode,201,z.body);const b=z.json().event;
    let dto=(await f.get(f.F)).json();assert.equal(dto.deficiencies.openCount,2);assert.deepEqual(dto.voidableFilingIds,[]);
    const cancel={action:'void_filing_receipt',...fileHead(b),filingId:f.filed.id,filingSha256:f.filed.sha256,reason:'Clerical check',sourceReference:'Office'};
    assert.equal((await f.post(f.F,cancel)).statusCode,409);
    const withdraw={action:'withdraw_deficiency',...fileHead(b),deficiencyId:a.id,deficiencySha256:a.sha256,withdrawnDate:f.filing.filedDate,
      reason:'Carrier accepted existing photograph',evidence:{kind:'external_reference',reference:'Carrier withdrawal 227',sha256:null}};
    const closed=await f.post(f.F,withdraw);assert.equal(closed.statusCode,201,closed.body);const c=closed.json().event;
    dto=(await f.get(f.F)).json();assert.deepEqual([dto.deficiencies.openCount,dto.deficiencies.withdrawnCount,dto.deficiencies.voidedCount],[1,1,0]);
    assert.equal(dto.deficiencies.items[0].closure.event.sha256,c.sha256);assert.equal(dto.deficiencies.items[0].closure.evidence.reference,withdraw.evidence.reference);
    assert.deepEqual([dto.deficiencies.items[1].status,dto.deficiencies.items[1].amountCents,dto.deficiencies.items[1].dueDate],['open','0','2020-01-01']);
    assert.equal(dto.filings.current.totalRequestedCents,'25000');assert.equal(dto.canVoidFiling,false);
    assert.deepEqual((await f.get('/handoff')).json().report.depreciationFile.file.deficiencies,dto.deficiencies);
    assert.deepEqual((await f.post(f.F,f.request,key)).json().event,a);assert.deepEqual((await collectionObservationsManifest(f.db.pool,f.writer)).depreciationFileEvents?.slice(-3).map(v=>v.event.id),[a.id,b.id,c.id]);
  }finally{await f.close();}
});
test('deficiency capture checks private document authority, arbitrary inferred values and exact receipt identity; a sourced correction releases an erroneously attached filing',async()=>{
  const f=await deficiencyFixture(),limited=createApp({pool:f.db.pool,authenticate:async()=>({...f.writer,grants:f.writer.grants.filter(g=>g!=='documents:read')})});
  try{
    for(const bad of [{amountCents:'-1'},{amountCents:'0.5'},{noticeDate:'9999-01-01'},{noticeDate:'2010-01-01'},{dueDate:'2026-02-30'},{requestText:''},{carrierReference:''}])
      assert.equal((await f.post(f.F,{...f.request,...bad})).statusCode,400);
    assert.equal((await f.post(f.F,{...f.request,filingSha256:f.accepted.sha256})).statusCode,409);
    const proof=await f.file(f.job.id,'carrier-notice.pdf'),cmd={...f.request,amountCents:'999999',evidence:proof};
    assert.equal((await limited.inject({method:'POST',url:f.url+f.F,headers:{authorization:'staff','idempotency-key':randomUUID()},payload:cmd})).statusCode,403);
    assert.equal((await f.post(f.F,cmd,randomUUID(),'reader')).statusCode,403);
    const race=await Promise.all([f.post(f.F,cmd),f.post(f.F,cmd)]);assert.deepEqual(race.map(r=>r.statusCode).sort(),[201,409]);const a=race.find(r=>r.statusCode===201)!.json().event;
    assert.deepEqual(a.data.evidence,proof);assert.equal(a.data.amountCents,'999999');
    const fixed={action:'void_deficiency',...fileHead(a),deficiencyId:a.id,deficiencySha256:a.sha256,reason:'This letter identifies another claim',sourceReference:'Source clarification'};
    const v=await f.post(f.F,fixed);assert.equal(v.statusCode,201,v.body);const dto=(await f.get(f.F)).json();
    assert.equal(dto.deficiencies.voidedCount,1);assert.deepEqual(dto.voidableFilingIds,[f.filed.id]);assert.equal(dto.canVoidFiling,true);
    assert.equal((await f.post(f.F,{...f.request,...fileHead(v.json().event)})).statusCode,201);
  }finally{await limited.close();await f.close();}
});
