import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {collectionObservationsManifest} from '../src/claim-collections/manifest.js';
import {statedInstant} from '../src/claim-collections/mortgage-custody.js';
import {mortgageCheckFixture} from './helpers/mortgage-case.js';

const head=(p:Record<string,any>)=>({expectedRevision:p.revision,expectedSha256:p.sha256});
test('custody follows the actual instant and named receiving party for this check, independent of its original holder or financial releases',async()=>{
  const f=await mortgageCheckFixture();
  try{
    const open=(await f.post(f.C,f.command(f.check))).json().event,before=(await f.get(f.C)).json();
    assert.deepEqual(before.custody,{items:[],currentCustodian:null,latestHandoff:null});assert.equal(before.canManageCustody,true);
    assert.equal((await f.get(f.C,'reader')).json().canManageCustody,false);
    const now=Date.now(),firstUtc=new Date(Math.max(Date.parse(f.day+'T00:00:00Z'),now-30_000)).toISOString(),localText=firstUtc.replace('Z','+00:00');
    const one={action:'transfer_custody',...head(open),releasedBy:'Homeowner',receivedBy:'Front office',transferredAt:localText,sourceReference:'Check receipt register A1'};
    for(const invalid of [{receivedBy:'HOMEOWNER'},{transferredAt:'2026-02-30T11:00:00Z'},{transferredAt:f.day+'T12:00:00'},{transferredAt:'9999-11-20T11:00:00Z'},
      {transferredAt:f.day+'T24:00:00Z'},{sourceReference:''}])assert.equal((await f.post(f.C,{...one,...invalid})).statusCode,400);
    assert.equal((await f.post(f.C,one,randomUUID(),'reader')).statusCode,403);
    const key=randomUUID(),race=await Promise.all([f.post(f.C,one,key),f.post(f.C,one,key)]);assert.deepEqual(race.map(r=>r.statusCode).sort(),[200,201]);
    const first=race[0]!.json().event;assert.equal(first.data.transferredAt,localText);assert.equal(first.data.transferredAtUtc,firstUtc);assert.equal(first.data.previousHandoff,null);
    const next={...one,...head(first),releasedBy:' FRONT   OFFICE ',receivedBy:'Lender loss-draft desk',transferredAt:new Date(now).toISOString(),sourceReference:'Courier handoff A2'};
    assert.equal((await f.post(f.C,{...next,releasedBy:'Unrecorded custodian'})).statusCode,409);
    assert.equal((await f.post(f.C,{...next,transferredAt:new Date(Date.parse(firstUtc)-1).toISOString()})).statusCode,400);
    const second=await f.post(f.C,next);assert.equal(second.statusCode,201,second.body);const b=second.json().event;
    const moved=(await f.get(f.C)).json();assert.equal(moved.custody.currentCustodian,next.receivedBy);assert.equal(moved.custody.latestHandoff.sha256,b.sha256);
    assert.equal(moved.custody.items[1].previousHandoff.sha256,first.sha256);assert.deepEqual(moved.currentCheck,before.currentCheck);assert.equal(moved.currentCheck.holder,f.register.holder);
    assert.equal(moved.case.payerName,f.command(f.check).payerName);assert.deepEqual(moved.case.custody,moved.custody);
    const wrong={action:'void_custody_handoff',...head(b),handoffId:first.id,handoffSha256:first.sha256,reason:'Mistaken transfer',sourceReference:'Correction C1'};
    assert.equal((await f.post(f.C,wrong)).statusCode,409);const corrected=await f.post(f.C,{...wrong,handoffId:b.id,handoffSha256:b.sha256});
    assert.equal(corrected.statusCode,201,corrected.body);const c=corrected.json().event,v=(await f.get(f.C)).json().custody;
    assert.equal(v.currentCustodian,one.receivedBy);assert.equal(v.latestHandoff.sha256,first.sha256);assert.equal(v.items[1].status,'voided');assert.equal(v.items[1].voided.event.sha256,c.sha256);
    const actual=await f.post(f.C,{...next,...head(c),receivedBy:'Verified overnight courier'});assert.equal(actual.statusCode,201,actual.body);
    const end=(await f.get('/handoff')).json().report.mortgageCases[0];assert.equal(end.case.custody.currentCustodian,'Verified overnight courier');assert.equal(end.currentCheck.releasedCents,'0');
    assert.deepEqual((await f.post(f.C,one,key)).json().event,first);assert.deepEqual((await collectionObservationsManifest(f.db.pool,f.writer)).mortgageCaseEvents?.slice(-4).map(r=>r.event.id),
      [first.id,b.id,c.id,actual.json().event.id]);
  }finally{await f.close();}
});
test('offsets disambiguate the repeated local hour and invalid civil instants cannot be silently normalized',()=>{
  const summerEnd=statedInstant('2026-11-01T01:30:00-05:00'),winterStart=statedInstant('2026-11-01T01:15:00-06:00');
  assert.ok(Date.parse(summerEnd)<Date.parse(winterStart));assert.equal(new Date(winterStart).toISOString(),'2026-11-01T07:15:00.000Z');
  for(const v of ['2025-02-29T12:00:00Z','2026-11-01T01:30:00','2026-11-01T01:30:00-00:00','2026-11-01T01:30:00+14:01','2026-11-01T01:30:60Z'])assert.throws(()=>statedInstant(v));
});
