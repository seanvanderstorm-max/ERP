import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {claimsManifest} from '../src/claims/manifest.js';
import {claimCommand} from '../src/claims/service.js';
import {withScope} from '../src/db/scope.js';
import {manualClaimFixture} from './helpers/manual-claim-fixture.js';

const monetaryFields=['rcvCents','statedAcvCents','recoverableDepreciationCents','nonrecoverableDepreciationCents','deductibleCents','statedPriorPaymentsCents'] as const;
type Amounts=Record<typeof monetaryFields[number],string|null>;
const blank:Amounts={rcvCents:null,statedAcvCents:null,recoverableDepreciationCents:null,nonrecoverableDepreciationCents:null,deductibleCents:null,statedPriorPaymentsCents:null};
const match:Amounts={rcvCents:'100000',statedAcvCents:'89000',recoverableDepreciationCents:'10000',nonrecoverableDepreciationCents:'1000',deductibleCents:'25000',statedPriorPaymentsCents:'999999999999999'};

test('a manually entered carrier statement preserves zero, missing and signed differences without posting cash or receivables',async()=>{
  const f=await manualClaimFixture();
  try {
    const path='/carrier-statement';
    const response=await f.get(path,'reader');
    assert.equal(response.statusCode,200,response.body);
    const empty=response.json();
    assert.deepEqual([empty.latest,empty.revision,empty.financialEffect],[null,0,'none']);
    assert.deepEqual((await f.get(path+'/history')).json().items,[]);
    const template={expectedRevision:0,expectedSha256:null,claimSha256:empty.claimSha256,
      statementDate:f.day,sourceReference:'Fresh carrier settlement statement'};
    const counts=()=>withScope(f.db.pool,f.writer,async c=>(await c.query(`SELECT
      (SELECT count(*) FROM roof_ops.billing_record) AS billings,(SELECT count(*) FROM roof_ops.cash_record) AS cash,
      (SELECT count(*) FROM roof_ops.ar_shadow_journal) AS ar_journal,(SELECT count(*) FROM roof_ops.cash_shadow_journal) AS cash_journal,
      (SELECT count(*) FROM roof_ops.claim_collection_observation) AS observations`)).rows[0]);
    const beforeCounts=await counts(),beforeManifest=await claimsManifest(f.db.pool,f.writer);
    assert.equal((await f.post(path,{...template,...blank})).statusCode,400);
    for(const value of ['-1','0.5','01','1000000000000000',0]){
      const invalid=await f.post(path,{...template,...blank,rcvCents:value});
      assert.equal(invalid.statusCode,400,invalid.body);
    }
    const partial={...template,...blank,deductibleCents:'0'};
    assert.equal((await f.post(path,{...partial,statementDate:'1999-01-01'})).statusCode,400);
    assert.equal((await f.post(path,partial,randomUUID(),'reader')).statusCode,403);
    const hidden=await f.get(path,'offsite');
    assert.ok([403,404].includes(hidden.statusCode),hidden.body);
    const key=randomUUID(),firstResponse=await f.post(path,partial,key);
    assert.equal(firstResponse.statusCode,201,firstResponse.body);
    const first=firstResponse.json().event;
    assert.equal(first.deductibleCents,'0');
    for(const name of monetaryFields.filter(name=>name!=='deductibleCents'))assert.equal(first[name],null,name);
    assert.deepEqual(first.arithmeticCheck,{status:'unknown',differenceCents:null});
    const replay=await f.post(path,partial,key);
    assert.equal(replay.statusCode,200,replay.body);
    assert.deepEqual(replay.json(),{event:first,replayed:true});
    assert.equal((await f.post(path,{...partial,deductibleCents:'1'},key)).statusCode,409);
    assert.equal((await f.post(path,partial)).statusCode,409);

    const events=[first];
    const save=async(values:Amounts,status:string,differenceCents:string|null)=>{
      const previous=events[events.length-1];
      const body={...template,...values,expectedRevision:previous.revision,expectedSha256:previous.sha256};
      const saved=await f.post(path,body);
      assert.equal(saved.statusCode,201,saved.body);
      const event=saved.json().event;
      assert.deepEqual(event.arithmeticCheck,{status,differenceCents});
      assert.equal(event.previousSha256,previous.sha256);
      for(const field of monetaryFields)assert.equal(event[field],values[field],field);
      events.push(event);
    };
    for(const necessary of ['rcvCents','statedAcvCents','recoverableDepreciationCents','nonrecoverableDepreciationCents'] as const){
      await save({...match,[necessary]:null},'unknown',null);
    }
    await save({...blank,rcvCents:'0',statedAcvCents:'0',recoverableDepreciationCents:'0',nonrecoverableDepreciationCents:'0'},'matches','0');
    await save({...match,statedAcvCents:'88999'},'difference','1');
    await save({...match,statedAcvCents:'89001'},'difference','-1');
    await save({...match,rcvCents:'0',statedAcvCents:'999999999999999',recoverableDepreciationCents:'999999999999999',
      nonrecoverableDepreciationCents:'999999999999999'},'difference','-2999999999999997');
    await save(match,'matches','0');
    await save({...match,deductibleCents:null,statedPriorPaymentsCents:null},'matches','0');
    const last=events[events.length-1];
    const history=await f.get(path+'/history','reader');
    assert.equal(history.statusCode,200,history.body);
    assert.deepEqual(history.json().items,[...events].reverse());
    assert.deepEqual((await f.get(path+'/history?beforeRevision=2')).json().items,[first]);
    assert.equal((await f.get(path)).json().latest.sha256,last.sha256);
    assert.notEqual((await claimsManifest(f.db.pool,f.writer)).sha256,beforeManifest.sha256);
    await claimCommand(f.db.pool,f.writer,'update',{data:{...f.claimData,notes:'New carrier contact'}},randomUUID(),f.claim.id,f.claim.revision);
    const stale=await f.post(path,{...template,...match,expectedRevision:last.revision,expectedSha256:last.sha256});
    assert.equal(stale.statusCode,409,stale.body);
    assert.deepEqual((await f.post(path,partial,key)).json(),{event:first,replayed:true});
    assert.deepEqual(await counts(),beforeCounts);
  } finally {await f.close();}
});
