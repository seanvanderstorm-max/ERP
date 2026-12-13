import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {presentedAmendmentFixture} from './presented-amendment.js';

export async function signedAmendmentFixture(){
  const f=await presentedAmendmentFixture();
  try{
    const D=f.amendPath+'/customer-decisions',T=f.amendPath+'/signed-instruments',p=f.presentation;
    assert.equal((await f.get(T)).json().originalAuthority,null);
    const observed=await f.post(D,{action:'record_signature',expectedRevision:0,expectedSha256:null,presentationRevision:p.revision,presentationSha256:p.sha256,
      contentSha256:p.contentSha256,signerName:p.intendedSigner,signedDate:p.presentedDate,evidence:{kind:'external_reference',reference:'Original signed amendment A',sha256:'b'.repeat(64)}});
    assert.equal(observed.statusCode,201,observed.body);const first=observed.json().event;
    const accepted=await f.post(D,{action:'verify_signature',expectedRevision:first.revision,expectedSha256:first.sha256,reviewNote:'Original signed agreement independently verified.'},randomUUID(),'reviewer');
    assert.equal(accepted.statusCode,201,accepted.body);const d=accepted.json().event;
    const got=await f.get(T);assert.equal(got.statusCode,200,got.body);const authority=got.json().originalAuthority;
    return {...f,D,T,signed:d,originalAuthority:authority};
  }catch(e){await f.close();throw e;}
}
