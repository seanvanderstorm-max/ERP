import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {pricedAmendmentFixture} from './priced-amendment.js';

export async function customerEditionFixture(){
  const f=await pricedAmendmentFixture();
  try{
    const review=await f.post(f.amendPath+'/review',{action:'approve',expectedRevision:f.priced.revision,expectedSha256:f.priced.sha256,note:'Independent presentation review.'},randomUUID(),'reviewer');
    assert.equal(review.statusCode,201,review.body);const approved=review.json().event,E=f.amendPath+'/customer-editions';
    const editionCmd={expectedRevision:0,expectedSha256:null,approvalRevision:approved.revision,approvalSha256:approved.sha256},editionKey=randomUUID();
    const result=await f.post(E,editionCmd,editionKey);assert.equal(result.statusCode,201,result.body);
    return {...f,E,approved,editionCmd,editionKey,customerEdition:result.json().event};
  }catch(e){await f.close();throw e;}
}
