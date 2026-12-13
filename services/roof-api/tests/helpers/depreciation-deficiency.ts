import assert from 'node:assert/strict';
import {fileHead} from './depreciation-file.js';
import {depreciationFilingFixture} from './depreciation-filing.js';

export async function deficiencyFixture(){
  const f=await depreciationFilingFixture();
  try{
    const observed=await f.post(f.F,f.filing);assert.equal(observed.statusCode,201,observed.body);const filed=observed.json().event;
    const request={action:'record_deficiency',...fileHead(filed),filingId:filed.id,filingSha256:filed.sha256,itemName:'North roof slope',
      requestText:'Send the roof photo.\nShow the completed north slope.',carrierReference:'Carrier letter 224',noticeDate:f.filing.filedDate,dueDate:null,amountCents:null,
      evidence:{kind:'external_reference',reference:'Carrier letter 224, paragraph 1',sha256:null}};
    return {...f,filed,request};
  }catch(e){await f.close();throw e;}
}
