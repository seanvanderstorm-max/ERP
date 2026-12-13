import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {claimsManifest} from '../src/claims/manifest.js';
import {presentedAmendmentFixture} from './helpers/presented-amendment.js';

test('external presentation observations pin the exact file, recipient, signer and local day while leaving the customer decision pending',async()=>{
  const f=await presentedAmendmentFixture();
  try{
    const {P,presentation:first,presentationCmd:cmd,customerEdition:edition}=f;
    assert.equal(first.editionId,edition.id);assert.equal(first.contentSha256,edition.contentSha256);assert.equal(first.decisionStatus,'pending');
    assert.deepEqual([first.recipientName,first.intendedSigner,first.presentedDate,first.timeZone,first.financialEffect],
      ['Customer representative','Synthetic customer',cmd.presentedDate,'America/Chicago','none']);
    assert.equal(first.actor,f.writer.subject);assert.deepEqual((await f.get(f.amendPath)).json().latest,f.approved);
    const next={...cmd,expectedRevision:1,expectedSha256:first.sha256,recipientName:'Synthetic customer',channel:'in_person',sourceReference:'Office hand receipt'};
    for(const fields of [{recipientName:' '},{intendedSigner:''},{timeZone:'Mars/Test'},{presentedDate:'2000-01-01'},{presentedDate:'9999-01-01'},{channel:'carrier_only'}])
      assert.equal((await f.post(P,{...next,...fields})).statusCode,400);
    for(const fields of [{editionSha256:'e'.repeat(64)},{contentSha256:'e'.repeat(64)},{intendedSigner:'Different customer'}])
      assert.equal((await f.post(P,{...next,...fields})).statusCode,409);
    assert.equal((await f.post(P,next,randomUUID(),'reader')).statusCode,403);assert.equal((await f.get(P,'offsite')).statusCode,404);
    const race=await Promise.all([f.post(P,next),f.post(P,next,randomUUID(),'reviewer')]);assert.deepEqual(race.map(r=>r.statusCode).sort(),[201,409]);
    const second=race.find(r=>r.statusCode===201)!.json().event;
    assert.deepEqual((await f.get(P)).json().items,[second,first]);assert.equal((await f.get(P)).json().eligibleEdition.contentSha256,edition.contentSha256);
    const history=(await f.get(P+'?beforeRevision=2')).json();assert.deepEqual(history.items,[first]);assert.equal(history.revision,2);
    const proposed=await f.post(f.amendPath+'/pricing',{...f.price,expectedRevision:f.approved.revision,expectedSha256:f.approved.sha256});
    assert.equal(proposed.statusCode,201,proposed.body);assert.equal((await f.get(P)).json().eligibleEdition,null);
    assert.equal((await f.post(P,{...next,expectedRevision:2,expectedSha256:second.sha256})).statusCode,409);
    assert.deepEqual((await f.post(P,cmd,f.presentationKey)).json().event,first);
    assert.equal((await f.post(P,{...cmd,recipientName:'New addressee'},f.presentationKey)).statusCode,409);
    assert.deepEqual((await claimsManifest(f.db.pool,f.writer)).amendmentPresentations?.map(x=>x.event),[first,second]);
    assert.equal((await f.get(f.E+'/1/file')).rawPayload.byteLength,edition.byteLength);
  }finally{await f.close();}
});
