import assert from 'node:assert/strict';
import {manualClaimFixture} from './manual-claim-fixture.js';

export const fileHead=(v:Record<string,any>)=>({expectedRevision:v.revision,expectedSha256:v.sha256});
export async function depreciationFixture(){
  const f=await manualClaimFixture({collections:true,collectionExport:true,collectionReviewer:true});
  try{
    const F='/depreciation-file',source='/carrier-statement',initial=(await f.get(source)).json();
    async function statement(prior:Record<string,any>|null,maximum:string|null,reference:string){
      const r=await f.post(source,{expectedRevision:prior?.revision??0,expectedSha256:prior?.sha256??null,claimSha256:initial.claimSha256,statementDate:f.day,
        sourceReference:reference,rcvCents:'100000',statedAcvCents:null,recoverableDepreciationCents:maximum,nonrecoverableDepreciationCents:'1250',deductibleCents:null,statedPriorPaymentsCents:null});
      assert.equal(r.statusCode,201,r.body);return r.json().event;
    }
    const open=(s:Record<string,any>)=>({action:'open',expectedRevision:0,expectedSha256:null,statementRevision:s.revision,statementSha256:s.sha256});
    return {...f,F,statement,open};
  }catch(e){await f.close();throw e;}
}
