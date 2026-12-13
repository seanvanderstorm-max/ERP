import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {claimsManifest} from '../src/claims/manifest.js';
import {customerEditionFixture} from './helpers/customer-edition.js';

test('customer edition retains the approved/reviewed pins and exact scoped HTML bytes after later repricing and approval',async()=>{
  const f=await customerEditionFixture();
  try{
    const {E,customerEdition:old}=f,file=E+'/1/file';
    const response=await f.get(file);assert.equal(response.statusCode,200,response.body);
    assert.match(String(response.headers['content-disposition']),/^attachment;/);assert.ok(String(response.headers['content-disposition']).includes(old.filename));
    assert.match(String(response.headers['content-type']),/application\/octet-stream/);assert.match(String(response.headers['cache-control']),/no-store/);
    const bytes=response.rawPayload,digest=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
    assert.equal(bytes.length,old.byteLength);assert.equal(digest(bytes),old.contentSha256);assert.equal(old.approvalSha256,f.approved.sha256);assert.equal(old.pricedSha256,f.priced.sha256);
    const markup=bytes.toString('utf8');for(const phrase of ['Manual claim customer','Signed agreement A-51','Proposed contract amendment','Net proposed change $80.00','Quoted alternates','Optional upgrade'])
      assert.ok(markup.includes(phrase),phrase);
    for(const privateText of [f.price.note,f.priced.base.evidence.reference,f.link.id,'Carrier itemization',f.approved.review.note,f.priced.pricing.items[0].code])
      assert.ok(!markup.includes(privateText),privateText);
    assert.equal((await f.get(file,'offsite')).statusCode,404);assert.equal((await f.get(file,'reader')).statusCode,403);
    assert.equal((await f.post(E,{...f.editionCmd,expectedRevision:1,expectedSha256:old.sha256})).statusCode,409);
    const changed=await f.post(f.amendPath+'/pricing',{...f.price,expectedRevision:f.approved.revision,expectedSha256:f.approved.sha256,
      items:[{code:'SHEET',kind:'addition',label:'Custom A & B <roof> finish',amountCents:'14000'}]});
    assert.equal(changed.statusCode,201,changed.body);const draft=changed.json().event;
    assert.equal((await f.get(E)).json().approval,null);assert.deepEqual((await f.get(file)).rawPayload,bytes);
    assert.equal((await f.post(E,{...f.editionCmd,expectedRevision:1,expectedSha256:old.sha256})).statusCode,409);
    const review=await f.post(f.amendPath+'/review',{action:'approve',expectedRevision:draft.revision,expectedSha256:draft.sha256,note:'Reviewed customer-facing revision.'},randomUUID(),'reviewer');
    assert.equal(review.statusCode,201,review.body);const reapproved=review.json().event;
    const cmd={expectedRevision:1,expectedSha256:old.sha256,approvalRevision:reapproved.revision,approvalSha256:reapproved.sha256};
    const race=await Promise.all([f.post(E,cmd),f.post(E,cmd)]);assert.deepEqual(race.map(r=>r.statusCode).sort(),[201,409]);
    const next=race.find(r=>r.statusCode===201)!.json().event,second=await f.get(E+'/2/file');assert.equal(second.statusCode,200,second.body);
    assert.equal(digest(second.rawPayload),next.contentSha256);assert.notEqual(next.contentSha256,old.contentSha256);
    assert.ok(second.body.includes('A &amp; B &lt;roof&gt;'));assert.ok(!second.body.includes('<roof>'));
    assert.deepEqual((await f.get(file)).rawPayload,bytes);assert.deepEqual((await f.get(E)).json().items,[next,old]);
    assert.deepEqual((await f.post(E,f.editionCmd,f.editionKey)).json().event,old);
    assert.equal((await f.get(E+'/3/file')).statusCode,404);
    assert.deepEqual((await claimsManifest(f.db.pool,f.writer)).customerEditions?.map(x=>x.event),[old,next]);
  }finally{await f.close();}
});
