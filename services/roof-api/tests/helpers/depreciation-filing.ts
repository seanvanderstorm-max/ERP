import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {calendarDay} from '../../src/supplements/package-submissions.js';
import {fileHead} from './depreciation-file.js';
import {depreciationPacketFixture} from './depreciation-packet.js';

export async function depreciationFilingFixture(){
  const f=await depreciationPacketFixture();
  try{
    const p=await f.post(f.F,f.packet);assert.equal(p.statusCode,201,p.body);const edition=p.json().event;
    const review=(head:Record<string,any>,packet:Record<string,any>)=>f.post(f.F,{action:'review_packet',...fileHead(head),packetVersion:packet.data.version,
      packetSha256:packet.sha256,decision:'accept',reason:'Compared supporting documents with requested amounts'},randomUUID(),'reviewer');
    const r=await review(edition,edition);assert.equal(r.statusCode,201,r.body);const accepted=r.json().event;
    const filing={action:'record_filing',...fileHead(accepted),packetVersion:edition.data.version,packetSha256:edition.sha256,reviewSha256:accepted.sha256,
      carrierReference:'CAR-DEP-1160',filedDate:calendarDay(accepted.createdAt,'America/Chicago'),channel:'carrier_portal',recipientName:null,
      evidence:{kind:'external_reference',reference:'Portal acceptance 1160',sha256:null}};
    return {...f,edition,review,accepted,filing};
  }catch(e){await f.close();throw e;}
}
