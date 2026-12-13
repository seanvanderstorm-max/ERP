import assert from 'node:assert/strict';
import {manualClaimFixture} from './manual-claim-fixture.js';

export async function worksheetQuestionFixture(){
  const f=await manualClaimFixture();
  try{
    const source={expectedRevision:0,expectedSha256:null,claimSha256:(await f.get('/carrier-estimate')).json().claimSha256,estimateDate:f.day,sourceReference:'Reviewed estimate'};
    const lines=(field:string)=>[{code:'FIELD',description:'Field replacement',amountCents:field},{code:'FLASH',description:'Wall flashing',amountCents:'3000'}];
    const carrier=await f.post('/carrier-estimate',{...source,lines:[lines('12000')[0]]});
    const contractor=await f.post('/contractor-scope',{...source,lines:lines('15000')});
    assert.equal(carrier.statusCode,201,carrier.body);assert.equal(contractor.statusCode,201,contractor.body);
    const prepare={action:'prepare',expectedRevision:0,expectedSha256:null,carrierSha256:carrier.json().event.sha256,contractorSha256:contractor.json().event.sha256,
      decisions:['FIELD','FLASH'].map(code=>({code,disposition:'needs_clarification',note:'Confirm the original scope'}))};
    const worksheet=await f.post('/variance-worksheet',prepare);assert.equal(worksheet.statusCode,201,worksheet.body);
    const w=worksheet.json().event,path='/worksheet-clarifications';
    const ask={action:'ask',expectedRevision:0,expectedSha256:null,worksheetRevision:w.revision,worksheetSha256:w.sha256,lineKey:'FIELD',
      ownerName:'Austin desk',dueDate:'2028-02-29',question:'Which roof areas appear on the estimate?'};
    const reviseSource=async()=>{
      const revised=await f.post('/contractor-scope',{...source,expectedRevision:1,expectedSha256:contractor.json().event.sha256,lines:lines('18000')});
      assert.equal(revised.statusCode,201,revised.body);return revised.json().event;
    };
    const reviseWorksheet=async(sha256:string)=>{
      const revised=await f.post('/variance-worksheet',{...prepare,expectedRevision:w.revision,expectedSha256:w.sha256,contractorSha256:sha256});
      assert.equal(revised.statusCode,201,revised.body);return revised.json().event;
    };
    return {...f,path,ask,w,reviseSource,reviseWorksheet};
  }catch(e){await f.close();throw e;}
}
