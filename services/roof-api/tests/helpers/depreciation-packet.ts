import assert from 'node:assert/strict';
import {fileHead} from './depreciation-file.js';
import {depreciationEvidenceFixture} from './depreciation-evidence.js';

export async function depreciationPacketFixture(){
  const f=await depreciationEvidenceFixture();
  try{
    const proof=await f.file(f.job.id),one=await f.post(f.F,f.complete(f.b,f.a,proof));assert.equal(one.statusCode,201,one.body);const aReceipt=one.json().event;
    const external={kind:'external_reference',reference:'Paid invoice retained in carrier portal',sha256:null};
    const second=await f.post(f.F,f.complete(aReceipt,f.b,external));assert.equal(second.statusCode,201,second.body);const bReceipt=second.json().event;
    const packet={action:'prepare_packet',...fileHead(bReceipt),priorPacketSha256:null,title:'Recoverable roof depreciation',reason:null,note:null,
      evidence:[{itemId:f.a.id,completionSha256:aReceipt.sha256},{itemId:f.b.id,completionSha256:bReceipt.sha256}],
      requests:[{code:'RF',description:'Recoverable roof replacement',amountCents:'25000',evidenceItemIds:[f.a.id,f.b.id]}]};
    return {...f,proof,external,aReceipt,bReceipt,packet};
  }catch(e){await f.close();throw e;}
}
