import assert from 'node:assert/strict';
import {customerAmendmentFixture} from './customer-amendment.js';
export async function pricedAmendmentFixture(){
  const f=await customerAmendmentFixture();
  try{
    const amendPath=f.A+'/'+f.amendment.amendmentId,items=[
      {code:'ADD',label:'Replace side addition shingles',kind:'addition',amountCents:'10000',sourceAllocation:{linkId:f.link.id,code:'FIELD',amountCents:'5000'}},
      {code:'REUSE',label:'Retain existing trim',kind:'deduction',amountCents:'2000'},{code:'OPT',label:'Optional upgrade',kind:'alternate',amountCents:'3500'}];
    const price={expectedRevision:f.amendment.revision,expectedSha256:f.amendment.sha256,items,note:'Internal field pricing review.'};
    const saved=await f.post(amendPath+'/pricing',price);assert.equal(saved.statusCode,201,saved.body);
    return {...f,amendPath,price,priced:saved.json().event};
  }catch(e){await f.close();throw e;}
}
