import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {uploadDocument} from '../../src/documents/service.js';
import {mortgageCheckFixture} from './mortgage-case.js';

export const caseHead=(e:Record<string,any>)=>({expectedRevision:e.revision,expectedSha256:e.sha256});
export async function lenderPacketFixture(){
  const f=await mortgageCheckFixture();
  try{
    const opened=(await f.post(f.C,f.command(f.check))).json().event,today=(await f.get(f.C)).json().documentChecklist.asOfDate;
    const document=(prior:Record<string,any>,name:string)=>f.post(f.C,{action:'request_document',...caseHead(prior),documentName:name,ownerName:'Office',requestedDate:null,dueDate:null,sourceReference:'Lender checklist'});
    const required=await document(opened,'Waiver A');assert.equal(required.statusCode,201,required.body);const a=required.json().event;
    const required2=await document(a,'Inspection photo');assert.equal(required2.statusCode,201,required2.body);const b=required2.json().event;
    const required3=await document(b,'Final invoice');assert.equal(required3.statusCode,201,required3.body);const extra=required3.json().event;
    const up=(await uploadDocument(f.db.pool,f.writer,{jobId:f.job.id,key:randomUUID(),filename:'roof-waiver.pdf',mediaType:'application/pdf',
      bytes:Buffer.from('%PDF-1.4\nSynthetic lender waiver\n%%EOF\n')},{scanner:{name:'test-clean',scan:async()=>'clean' as const}})).result;
    const file={kind:'job_document',documentId:up.document.id,versionId:up.version.id,sha256:up.version.sha256};
    const finish=(item:Record<string,any>,prev:Record<string,any>,evidence:object)=>f.post(f.C,{action:'complete_document',...caseHead(prev),itemId:item.id,requestSha256:item.sha256,completedDate:today,evidence});
    const first=await finish(a,extra,file);assert.equal(first.statusCode,201,first.body);const completeA=first.json().event;
    const proof={kind:'external_reference',reference:'Photo set 26, page 4',sha256:null};
    const second=await finish(b,completeA,proof);assert.equal(second.statusCode,201,second.body);const completeB=second.json().event;
    const cmd={action:'deliver_packet',...caseHead(completeB),recipientName:'Lender loss draft desk',channel:'courier',deliveredDate:today,deliveryReference:'Tracking #FX 205',
      documents:[{itemId:b.id,completionSha256:completeB.sha256},{itemId:a.id,completionSha256:completeA.sha256}]};
    return {...f,a,b,extra,file,proof,completeA,completeB,cmd,today};
  }catch(e){await f.close();throw e;}
}
