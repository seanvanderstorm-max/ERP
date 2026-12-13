import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {claimsManifest} from '../src/claims/manifest.js';
import {manualClaimFixture} from './helpers/manual-claim-fixture.js';

test('fresh manual carrier and contractor scopes compare by source revision with signed exact cents',async()=>{
  const f=await manualClaimFixture();
  try {
    const contractor='/contractor-scope',carrier='/carrier-estimate',report='/scope-comparison';
    async function view() {
      const response=await f.get(report,'reader');
      assert.equal(response.statusCode,200,response.body);
      return response.json();
    }
    const empty=await view();
    assert.deepEqual([empty.carrier,empty.contractor,empty.carrierSubtotalCents,empty.contractorSubtotalCents,empty.differenceCents,empty.lines],
      [null,null,null,null,null,[]]);

    const line=(code:string,amountCents:string)=>({code,description:'Scope for '+code,amountCents});
    const common=Array.from({length:10},(_,i)=>line('ROOF-'+i,'999999999999999'));
    const base={expectedRevision:0,expectedSha256:null,claimSha256:empty.claimSha256,estimateDate:f.day};
    const roofer={...base,sourceReference:'Contractor takeoff 1',lines:[...common,line('ridge','100'),line('VENT','0'),line('ICE','75')]};
    assert.equal((await f.post(contractor,roofer,randomUUID(),'reader')).statusCode,403);
    const hidden=await f.get(report,'offsite');assert.ok([403,404].includes(hidden.statusCode),hidden.body);
    const initial=await claimsManifest(f.db.pool,f.writer),key=randomUUID();
    const save=await f.post(contractor,roofer,key);
    assert.equal(save.statusCode,201,save.body);
    const first=save.json().event;
    assert.equal(first.sourceKind,'contractor_scope');
    assert.equal(first.subtotalCents,'10000000000000165');
    assert.notEqual((await claimsManifest(f.db.pool,f.writer)).sha256,initial.sha256);
    const retry=await f.post(contractor,roofer,key);
    assert.equal(retry.statusCode,200,retry.body);assert.equal(retry.json().event.sha256,first.sha256);assert.equal(retry.json().replayed,true);
    assert.equal((await f.post(contractor,{...roofer,sourceReference:'Different request'},key)).statusCode,409);
    const one=await view();
    assert.equal(one.contractor.sha256,first.sha256);assert.equal(one.contractorSubtotalCents,first.subtotalCents);
    assert.deepEqual([one.carrier,one.carrierSubtotalCents,one.differenceCents,one.lines],[null,null,null,[]]);

    const carrierBody={...base,sourceReference:'Carrier worksheet A',lines:[line('WALL','201'),line('RIDGE','151'),...common]};
    const cs=await f.post(carrier,carrierBody);
    assert.equal(cs.statusCode,201,cs.body);const carrierEvent=cs.json().event;
    const comparison=await view();
    assert.deepEqual([comparison.jobId,comparison.claimId,comparison.carrier.sha256,comparison.contractor.sha256,comparison.financialEffect],
      [f.job.id,f.claim.id,carrierEvent.sha256,first.sha256,'none']);
    assert.equal(comparison.differenceCents,'-177');
    const rows=comparison.lines as {code:string;status:string;differenceCents:string;carrier:{amountCents:string}|null;contractor:{amountCents:string}|null}[];
    assert.deepEqual(rows.map(r=>r.code),rows.map(r=>r.code).sort());
    assert.equal(rows.find(r=>r.code==='RIDGE')?.differenceCents,'-51');
    assert.equal(rows.find(r=>r.code==='ICE')?.differenceCents,'75');
    const vent=rows.find(r=>r.code==='VENT')!,wall=rows.find(r=>r.code==='WALL')!;
    assert.deepEqual([vent.status,vent.carrier,vent.contractor?.amountCents,vent.differenceCents],['contractor_only',null,'0','0']);
    assert.deepEqual([wall.status,wall.contractor,wall.carrier?.amountCents,wall.differenceCents],['carrier_only',null,'201','-201']);
    assert.equal(rows.reduce((total,r)=>total+BigInt(r.differenceCents),0n).toString(),comparison.differenceCents);

    const correction={...roofer,expectedRevision:first.revision,expectedSha256:first.sha256,sourceReference:'Revised roofer takeoff',lines:[...common,line('RIDGE','401')]};
    const updated=await f.post(contractor,correction);
    assert.equal(updated.statusCode,201,updated.body);
    const last=await view();
    assert.deepEqual([last.carrier.sha256,last.contractor.sha256,last.differenceCents],
      [carrierEvent.sha256,updated.json().event.sha256,'49']);
    assert.equal((await f.post(contractor,correction)).statusCode,409);
    assert.deepEqual((await f.get(contractor+'/history?beforeRevision=2')).json().items,[first]);
  } finally {await f.close();}
});
