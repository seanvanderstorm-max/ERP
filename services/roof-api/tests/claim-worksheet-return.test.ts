import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {claimsManifest} from '../src/claims/manifest.js';
import {manualClaimFixture} from './helpers/manual-claim-fixture.js';

test('independent reviewer can return the exact superseded worksheet, then review a corrected current edition',async()=>{
  const f=await manualClaimFixture();
  try {
    const path='/variance-worksheet',input={expectedRevision:0,expectedSha256:null,claimSha256:(await f.get('/carrier-estimate')).json().claimSha256,estimateDate:f.day,sourceReference:'Initial sources'};
    const line=(qty:string)=>({code:'FIELD',description:'Field roof',quantity:qty,unit:'SQ',amountCents:'15000'});
    const carrier=await f.post('/carrier-estimate',{...input,lines:[line('10')]});
    const contractor=await f.post('/contractor-scope',{...input,lines:[line('12')]});assert.equal(contractor.statusCode,201,contractor.body);
    const prepare={action:'prepare',expectedRevision:0,expectedSha256:null,reviewScope:'source_facts',
      carrierSha256:carrier.json().event.sha256,contractorSha256:contractor.json().event.sha256,decisions:[{code:'FIELD',disposition:'needs_clarification',note:'Check low-slope addition'}]};
    const draft=await f.post(path,prepare);assert.equal(draft.statusCode,201,draft.body);
    const previous=draft.json().event;
    const request={action:'return',expectedRevision:previous.revision,expectedSha256:previous.sha256,reason:'Identify the low-slope area on the corrected worksheet.'};
    for(const reason of ['','   ','x'.repeat(501),'enter\nreason'])assert.equal((await f.post(path,{...request,reason},randomUUID(),'reviewer')).statusCode,400);
    assert.equal((await f.post(path,request)).statusCode,403);
    assert.equal((await f.post(path,request,randomUUID(),'reader')).statusCode,403);
    const correctedSource=await f.post('/contractor-scope',{...input,expectedRevision:1,expectedSha256:contractor.json().event.sha256,lines:[line('11')]});
    assert.equal(correctedSource.statusCode,201,correctedSource.body);
    assert.equal((await f.post(path,{action:'approve',expectedRevision:previous.revision,expectedSha256:previous.sha256},randomUUID(),'reviewer')).statusCode,409);
    const key=randomUUID(),bounce=await f.post(path,request,key,'reviewer');assert.equal(bounce.statusCode,201,bounce.body);
    const returned=bounce.json().event;assert.equal(returned.status,'returned');assert.equal(returned.returnReason,request.reason);
    assert.equal(returned.contractor.sha256,previous.contractor.sha256);assert.deepEqual(returned.lines,previous.lines);
    assert.deepEqual([returned.actor,returned.preparedBy],[f.reviewer.subject,f.writer.subject]);
    assert.equal((await f.post(path,request,key,'reviewer')).statusCode,200);assert.equal((await f.post(path,{...request,reason:'Different basis'},key,'reviewer')).statusCode,409);
    assert.equal((await f.post(path,{...request,expectedRevision:returned.revision,expectedSha256:returned.sha256},randomUUID(),'reviewer')).statusCode,409);
    const correction=await f.post(path,{...prepare,expectedRevision:returned.revision,expectedSha256:returned.sha256,
      contractorSha256:correctedSource.json().event.sha256,decisions:[{code:'FIELD',disposition:'accept_difference',note:'The corrected roof plan identifies the additional square.'}]});
    assert.equal(correction.statusCode,201,correction.body);const revised=correction.json().event;
    assert.equal(revised.previousSha256,returned.sha256);assert.equal(revised.lines[0].contractor.quantity,'11');
    const yes=await f.post(path,{action:'approve',expectedRevision:revised.revision,expectedSha256:revised.sha256},randomUUID(),'reviewer');
    assert.equal(yes.statusCode,201,yes.body);
    const records=(await f.get(path+'/history','reader')).json().items;
    assert.deepEqual(records.map((v:{status:string})=>v.status),['approved','prepared','returned','prepared']);
    assert.deepEqual(records[2],returned);assert.deepEqual(records[3],previous);
    assert.deepEqual((await claimsManifest(f.db.pool,f.writer)).varianceWorksheets?.map(v=>v.event.sha256),records.map((v:{sha256:string})=>v.sha256).reverse());
  } finally {await f.close();}
});
