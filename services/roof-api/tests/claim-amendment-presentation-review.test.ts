import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {claimsManifest} from '../src/claims/manifest.js';
import {editRecord} from '../src/commands/receipt.js';
import {pricedAmendmentFixture} from './helpers/priced-amendment.js';

test('an independent reviewer returns or approves one exact price revision; later pricing requires independent review again',async()=>{
  const f=await pricedAmendmentFixture();
  try{
    const review=f.amendPath+'/review',command={action:'return',expectedRevision:2,expectedSha256:f.priced.sha256,note:'Clarify the optional roofing upgrade.'};
    assert.equal((await f.post(review,command)).statusCode,403);
    assert.equal((await f.post(review,command,randomUUID(),'reader')).statusCode,403);assert.equal((await f.post(review,command,randomUUID(),'offsite')).statusCode,404);
    assert.equal((await f.post(review,{...command,note:'   '},randomUUID(),'reviewer')).statusCode,400);
    const made=await f.post(review,command,randomUUID(),'reviewer');assert.equal(made.statusCode,201,made.body);const returned=made.json().event;
    assert.equal(returned.status,'returned');assert.deepEqual(returned.pricing,f.priced.pricing);
    assert.deepEqual(returned.review,{decision:'return',note:command.note,reviewedRevision:2,reviewedSha256:f.priced.sha256,reviewedBy:f.reviewer.subject,reviewedAt:returned.createdAt});
    const yes={action:'approve',expectedRevision:returned.revision,expectedSha256:returned.sha256,note:'Reviewed the change.'};
    assert.equal((await f.post(review,yes,randomUUID(),'reviewer')).statusCode,409);
    const revised=await f.post(f.amendPath+'/pricing',{...f.price,expectedRevision:returned.revision,expectedSha256:returned.sha256,items:f.price.items.slice(0,2)});
    assert.equal(revised.statusCode,201,revised.body);const newPrice=revised.json().event;
    assert.equal(newPrice.status,'draft');assert.equal(newPrice.review,undefined);assert.equal(newPrice.pricing.totals.alternatesCents,'0');
    const pin={...yes,expectedRevision:newPrice.revision,expectedSha256:newPrice.sha256};
    const keys=[randomUUID(),randomUUID()],races=await Promise.all(keys.map(key=>f.post(review,pin,key,'reviewer')));const win=races.findIndex(r=>r.statusCode===201);
    assert.deepEqual(races.map(r=>r.statusCode).sort(),[201,409]);const approved=races[win]!.json().event;
    assert.equal(approved.status,'approved_for_presentation');assert.deepEqual(approved.base,f.amendment.base);assert.deepEqual(approved.pricing,newPrice.pricing);
    const lastPrice=await f.post(f.amendPath+'/pricing',{...f.price,expectedRevision:approved.revision,expectedSha256:approved.sha256});
    assert.equal(lastPrice.statusCode,201,lastPrice.body);const last=lastPrice.json().event;assert.equal(last.status,'draft');assert.equal(last.review,undefined);
    const retry=await f.post(review,pin,keys[win],'reviewer');assert.equal(retry.statusCode,200,retry.body);assert.deepEqual(retry.json().event,approved);
    assert.equal((await f.post(review,{...pin,note:'Different wording'},keys[win],'reviewer')).statusCode,409);
    const history=(await f.get(f.amendPath+'/history')).json().items;assert.deepEqual(history.map((e:{status:string})=>e.status),['draft','approved_for_presentation','draft','returned','draft','draft']);
    assert.deepEqual((await claimsManifest(f.db.pool,f.writer)).customerAmendments?.map(x=>x.event),[...history].reverse());
    await editRecord(f.db.pool,f.writer,{kind:'jobs',id:f.job.id,expectedRevision:1,payload:{state:'archived'}});
    assert.equal((await f.post(review,{...yes,expectedRevision:last.revision,expectedSha256:last.sha256},randomUUID(),'reviewer')).statusCode,409);
  }finally{await f.close();}
});
