import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {createRecord} from '../src/commands/receipt.js';
import {withScope} from '../src/db/scope.js';
import {claimsManifest} from '../src/claims/manifest.js';
import {proposalHash} from '../src/proposals/presentation.js';
import {createClaimMeasurement,reviseClaimMeasurement} from './helpers/claim-measurement.js';
import {manualClaimFixture} from './helpers/manual-claim-fixture.js';

test('scope lines pin real reviewed revisions of the claim job through later roof remeasurement',async()=>{
  const f=await manualClaimFixture();
  try {
    const path='/roof-measurements',first=await createClaimMeasurement(f.db.pool,f.writer,f.reviewer,f.job.id);
    const asEvidence=(v:typeof first)=>({versionId:v.versionId,takeoffId:v.record.id,revision:v.record.revision,sha256:proposalHash(v.record)});
    const pin=asEvidence(first);
    const sibling=(await createRecord(f.db.pool,f.writer,{kind:'jobs',key:randomUUID(),payload:{branchId:f.job.branchId,
      propertyId:f.job.propertyId,customerId:f.job.customerId,number:'SECOND',name:'Separate job at same address'}})).result.record;
    const foreign=await createClaimMeasurement(f.db.pool,f.writer,f.reviewer,sibling.id);
    const picker=await f.get(path);
    assert.equal(picker.statusCode,200,picker.body);
    assert.deepEqual(picker.json(),{records:[{...pin,title:first.record.title}],nextCursor:null});
    assert.equal((await f.get(path+'/'+foreign.versionId)).statusCode,404);
    assert.equal((await f.get(path,'reader')).statusCode,403);
    assert.equal((await f.get(path+'/'+first.versionId,'reader')).statusCode,403);
    assert.ok([403,404].includes((await f.get(path,'offsite')).statusCode));
    assert.equal((await f.get(path+'?limit=101')).statusCode,400);
    const base={expectedRevision:0,expectedSha256:null,claimSha256:(await f.get('/carrier-estimate')).json().claimSha256,
      estimateDate:f.day,sourceReference:'Measured plan source'};
    const unreviewed=await withScope(f.db.pool,f.writer,async c=>(await c.query(
      'SELECT id,number,snapshot_sha256 FROM roof_ops.takeoff_version WHERE takeoff_id=$1 AND number=2',[first.record.id])).rows[0]);
    const line={code:'FIELD',description:'Measured roof',amountCents:'550'};
    const saved=new Map<string,{sha256:string;id:string}>();
    for(const side of ['/carrier-estimate','/contractor-scope']){
      for(const rejectedPin of [asEvidence(foreign),{...pin,versionId:unreviewed.id,revision:unreviewed.number,sha256:unreviewed.snapshot_sha256},
        {...pin,revision:1},{...pin,sha256:'f'.repeat(64)}]){
        const bad=await f.post(side,{...base,lines:[{...line,measurementEvidence:rejectedPin}]});
        assert.equal(bad.statusCode,409,bad.body);
      }
      const key=randomUUID(),body={...base,lines:[{...line,measurementEvidence:pin}]};
      const result=await f.post(side,body,key);
      assert.equal(result.statusCode,201,result.body);
      const e=result.json().event;assert.deepEqual(e.lines,body.lines);saved.set(side,e);
      const duplicate=await f.post(side,body,key);assert.equal(duplicate.statusCode,200,duplicate.body);
    }
    const revised=await reviseClaimMeasurement(f.db.pool,f.writer,f.reviewer,first);
    const page=(await f.get(path+'?limit=1')).json();
    assert.equal(page.records.length,1);assert.equal(page.nextCursor,page.records[0].versionId);
    const second=(await f.get(path+'?limit=1&afterId='+page.nextCursor)).json();
    assert.equal(second.nextCursor,null);
    assert.deepEqual([page.records[0].versionId,second.records[0].versionId].sort(),[first.versionId,revised.versionId].sort());
    for(const [version,baseQuantity,quantityWithWaste] of [[first,'1000','1100'],[revised,'1120','1232']] as const){
      const detail=await f.get(path+'/'+version.versionId);
      assert.equal(detail.statusCode,200,detail.body);
      assert.deepEqual(detail.json(),{...asEvidence(version),title:version.record.title,quantities:[
        {key:'roof-1',label:'Main roof plane',baseQuantity,quantityWithWaste,unit:'sqft'}
      ]});
    }
    await withScope(f.db.owner,f.writer,c=>c.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'takeoffs:read') WHERE id=$1",[f.writer.subject]));
    assert.equal((await f.get(path)).statusCode,403);
    assert.equal((await f.get(path+'/'+first.versionId)).statusCode,403);
    for(const [side,prior] of saved){
      const history=(await f.get(side+'/history','reader')).json();
      assert.deepEqual(history.items[0].lines[0].measurementEvidence,pin);
      assert.equal(history.items[0].sha256,prior.sha256);
      const forbidden=await f.post(side,{...base,expectedRevision:1,expectedSha256:prior.sha256,lines:[{...line,measurementEvidence:asEvidence(revised)}]});
      assert.equal(forbidden.statusCode,403,forbidden.body);
      const update=await f.post(side,{...base,expectedRevision:1,expectedSha256:prior.sha256,sourceReference:'Prior measurement still applies',
        lines:[{...line,measurementEvidence:pin}]});
      assert.equal(update.statusCode,201,update.body);assert.equal(update.json().event.subtotalCents,'550');
    }
    const report=(await f.get('/scope-comparison','reader')).json();assert.deepEqual(report.lines[0].contractor.measurementEvidence,pin);
    assert.deepEqual(report.lines[0].carrier.measurementEvidence,pin);assert.equal(report.differenceCents,'0');
    assert.match((await claimsManifest(f.db.pool,f.writer)).sha256,/^[a-f0-9]{64}$/);
    await withScope(f.db.owner,f.writer,c=>c.query("UPDATE roof_ops.takeoff_version SET snapshot=jsonb_set(snapshot,'{title}',to_jsonb('Altered historical source'::text)) WHERE id=$1",[first.versionId]));
    const broken=await f.get('/carrier-estimate');assert.equal(broken.statusCode,503,broken.body);
  } finally {await f.close();}
});
