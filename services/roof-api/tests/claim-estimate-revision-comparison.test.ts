import assert from 'node:assert/strict';
import {test} from 'node:test';
import {claimsManifest} from '../src/claims/manifest.js';
import {manualClaimFixture} from './helpers/manual-claim-fixture.js';

test('either source compares exact historical editions across nonadjacent revisions and independently located lines',async()=>{
  const f=await manualClaimFixture();
  try{
    const claimSha256=(await f.get('/carrier-estimate')).json().claimSha256;
    for(const [path,kind] of [['/carrier-estimate','carrier_estimate'],['/contractor-scope','contractor_scope']] as const){
      const field={code:'FIELD',description:'Replacement shingles',roofLocation:'Main roof',amountCents:'15000',quantity:'10',unit:'SQ',taxCents:'0'};
      const keep={code:'VENT',description:'Reinstall vents',amountCents:'6000'};
      const garage={code:'FIELD',description:'Garage shingles',roofLocation:'Garage',amountCents:'16000'};
      const changed={code:'FIELD',description:'Replacement shingles',roofLocation:'Main roof',amountCents:'15000',quantity:'10.5',unit:'SQ',sourceLocator:'Revised schedule B'};
      const shed={...garage,roofLocation:'Shed',amountCents:'9000'};
      const history=[],compare=path+'/compare-revisions?fromRevision=1&toRevision=3';
      for(const [i,lines] of [[field,garage,keep],[{...field,quantity:'11'},garage,keep],[changed,shed,keep],[keep]].entries()){
        const response=await f.post(path,{expectedRevision:i,expectedSha256:history[i-1]?.sha256??null,claimSha256,
          estimateDate:f.day,sourceReference:kind+' source '+(i+1),lines});
        assert.equal(response.statusCode,201,response.body);history.push(response.json().event);
      }
      const before=(await claimsManifest(f.db.pool,f.writer)).sha256;
      const read=await f.get(compare,'reader');assert.equal(read.statusCode,200,read.body);assert.match(String(read.headers['cache-control']),/\bno-store\b/);
      const result=read.json();assert.equal(result.claimId,f.claim.id);assert.equal(result.jobId,f.job.id);assert.equal(result.kind,kind);
      for(const [pin,event] of [[result.from,history[0]],[result.to,history[2]]]){
        assert.deepEqual(pin,{id:event.id,revision:event.revision,sha256:event.sha256,sourceReference:event.sourceReference,estimateDate:f.day});
      }
      assert.deepEqual([result.fromSubtotalCents,result.toSubtotalCents,result.differenceCents,result.financialEffect],['37000','30000','-7000','none']);
      const byStatus=Object.fromEntries(result.lines.map((line:{status:string})=>[line.status,line]));
      assert.equal(result.lines.length,4);assert.deepEqual(byStatus.added.after,shed);assert.equal(byStatus.added.before,null);
      assert.deepEqual(byStatus.removed.before,garage);assert.equal(byStatus.removed.after,null);assert.deepEqual(byStatus.changed.before,field);assert.deepEqual(byStatus.changed.after,changed);
      assert.deepEqual(byStatus.changed.changedFields,['quantity','sourceLocator','taxCents']);assert.deepEqual(byStatus.unchanged.before,keep);
      assert.deepEqual(byStatus.unchanged.after,keep);assert.equal(byStatus.unchanged.key,'VENT');
      assert.equal(new Set(result.lines.map((row:{key:string})=>row.key)).size,4);
      assert.deepEqual([byStatus.added.changedFields,byStatus.removed.changedFields,byStatus.unchanged.changedFields],[[],[],[]]);
      assert.equal((await f.get(compare,'offsite')).statusCode,404);
      for(const query of ['fromRevision=1','fromRevision=02&toRevision=3','fromRevision=1&toRevision=1','fromRevision=3&toRevision=2',
        'fromRevision=1&toRevision=9999999999','fromRevision=1&toRevision=3&extra=1'])assert.equal((await f.get(path+'/compare-revisions?'+query)).statusCode,400);
      assert.equal((await f.get(path+'/compare-revisions?fromRevision=2&toRevision=5')).statusCode,404);
      assert.equal((await claimsManifest(f.db.pool,f.writer)).sha256,before);
    }
  }finally{await f.close();}
});
