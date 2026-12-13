import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {uploadDocument} from '../../src/documents/service.js';
import {depreciationFixture,fileHead} from './depreciation-file.js';

export async function depreciationEvidenceFixture(){
  const f=await depreciationFixture();
  try{
    const statement=await f.statement(null,'78000','Signed carrier settlement'),opened=await f.post(f.F,f.open(statement));assert.equal(opened.statusCode,201,opened.body);
    const opening=opened.json().event,requireItem=(h:Record<string,any>,itemName:string)=>f.post(f.F,{action:'require_evidence_item',...fileHead(h),itemName,
      requirementReference:'Carrier instructions, paragraph 5',ownerName:null});
    const one=await requireItem(opening,'Completion photograph');assert.equal(one.statusCode,201,one.body);const a=one.json().event;
    const two=await requireItem(a,'Paid final invoice');assert.equal(two.statusCode,201,two.body);const b=two.json().event;
    const file=async(jobId:string,filename='completed-roof.pdf')=>{
      const up=(await uploadDocument(f.db.pool,f.writer,{jobId,key:randomUUID(),filename,mediaType:'application/pdf',bytes:Buffer.from('%PDF-1.4\nSynthetic evidence '+filename+'\n%%EOF\n')},
        {scanner:{name:'clean-fixture',scan:async()=>'clean' as const}})).result;
      return {kind:'job_document',documentId:up.document.id,versionId:up.version.id,sha256:up.version.sha256};
    };
    const complete=(h:Record<string,any>,item:Record<string,any>,evidence:object)=>({action:'record_completion_evidence',...fileHead(h),
      itemId:item.id,requirementSha256:item.sha256,completedDate:null,note:null,evidence});
    return {...f,opening,a,b,requireItem,file,complete};
  }catch(e){await f.close();throw e;}
}
