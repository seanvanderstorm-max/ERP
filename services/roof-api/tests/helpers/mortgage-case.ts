import assert from 'node:assert/strict';
import {manualClaimFixture} from './manual-claim-fixture.js';

export async function mortgageCheckFixture(options:{lossDate?:string}={}){
  const f=await manualClaimFixture({collections:true,collectionExport:true,...options});
  try{
    const H='/held-checks',empty=(await f.get(H)).json(),register={claimSha256:empty.claimSha256,kind:'mortgage_held',checkReference:'LOC-3100',
      holder:'Blue mortgage servicer',sourceReference:'Check image vault 99',checkDate:options.lossDate??f.day,faceCents:'12000'};
    const result=await f.post(H,register);assert.equal(result.statusCode,201,result.body);const check=result.json().event,C=H+'/'+check.checkId+'/mortgage-case';
    const command=(current:Record<string,any>)=>({action:'open',expectedRevision:0,expectedSha256:null,checkRevision:current.revision,checkSha256:current.sha256,
      payerName:'Texas Storm Carrier',payerSourceReference:'Issuer printed on check image 99'});
    const release=(current:Record<string,any>,ref:string,amountCents:string)=>f.post(H+'/'+current.checkId+'/releases',
      {expectedRevision:current.revision,expectedSha256:current.sha256,claimSha256:empty.claimSha256,releaseReference:ref,sourceReference:'Lender statement '+ref,releaseDate:f.day,amountCents});
    return {...f,H,C,register,check,command,release};
  }catch(e){await f.close();throw e;}
}
