import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {linkedPackageFixture} from './linked-package.js';

export async function customerAmendmentFixture(){
  const f=await linkedPackageFixture();
  try{
    const A='/customer-amendments',edition=await f.prepare(),baseInput={action:'record',expectedRevision:0,expectedSha256:null,
      customerId:f.job.customerId,contractReference:'Signed agreement A-51',convertedJobReference:'TX conversion 811',signer:'Synthetic customer',
      signedDate:f.day,originalAmountCents:'200000',evidence:{kind:'external_reference',reference:'Synthetic document cabinet TX/A-51',sha256:'a'.repeat(64)}};
    const observation=await f.post(A+'/base',baseInput);assert.equal(observation.statusCode,201,observation.body);const observed=observation.json().event;
    const review={action:'verify',expectedRevision:observed.revision,expectedSha256:observed.sha256,reviewNote:'Independently checked the signed original and customer.'};
    assert.equal((await f.post(A+'/base',review)).statusCode,403);
    const checked=await f.post(A+'/base',review,randomUUID(),'reviewer');assert.equal(checked.statusCode,201,checked.body);const base=checked.json().event;
    const draftInput={baseRevision:base.revision,baseSha256:base.sha256,supplementId:f.supplement.id,editionRevision:edition.revision,editionSha256:edition.sha256,
      title:'Addition roof amendment',description:'Proposed work on the side addition.'};
    const draftKey=randomUUID(),draft=await f.post(A,draftInput,draftKey);assert.equal(draft.statusCode,201,draft.body);
    return {...f,A,edition,baseInput,observed,base,draftInput,draftKey,amendment:draft.json().event};
  }catch(e){await f.close();throw e;}
}
