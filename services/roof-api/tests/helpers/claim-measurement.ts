import {randomUUID} from 'node:crypto';
import type {Pool} from 'pg';
import type {RequestContext} from '../../src/auth/context.js';
import {uploadDocument} from '../../src/documents/service.js';
import {takeoffCommand} from '../../src/takeoffs/service.js';
import {takeoffInput} from './takeoff-fixture.js';

type Result={record:Record<string,any>;versionId:string};
async function review(pool:Pool,writer:RequestContext,reviewer:RequestContext,result:Result):Promise<Result>{
  const ready=(await takeoffCommand(pool,writer,'process',{reason:'Calculate plan measurements'},randomUUID(),result.record.id,result.record.revision)).result;
  return (await takeoffCommand(pool,reviewer,'review',{resultSha256:ready.record.resultSha256,notes:'Compared to the original roof plan'},
    randomUUID(),ready.record.id,ready.record.revision)).result;
}
export async function createClaimMeasurement(pool:Pool,writer:RequestContext,reviewer:RequestContext,jobId:string):Promise<Result>{
  const doc=(await uploadDocument(pool,writer,{jobId,key:randomUUID(),filename:'measurement-sheet.pdf',mediaType:'application/pdf',
    bytes:Buffer.from('%PDF-1.7\nSynthetic roof measurements for integration tests.\n%%EOF\n')},
    {scanner:{name:'synthetic-test-only',scan:async()=>'clean' as const}})).result;
  const created=(await takeoffCommand(pool,writer,'create',{jobId,title:'Roof plan measurement',documentId:doc.document.id,
    sourceVersionId:doc.version.id,input:takeoffInput(),reason:'Measure the worksheet roof'},randomUUID())).result;
  return review(pool,writer,reviewer,created);
}
export async function reviseClaimMeasurement(pool:Pool,writer:RequestContext,reviewer:RequestContext,previous:Result):Promise<Result>{
  const {record}=previous;
  const input=takeoffInput();input.lines[0]!.width='28';
  const revised=(await takeoffCommand(pool,writer,'revise',{title:'Revised roof plan measurement',documentId:record.documentId,
    sourceVersionId:record.sourceVersionId,input,reason:'Updated width from revised drawing'},randomUUID(),record.id,record.revision)).result;
  return review(pool,writer,reviewer,revised);
}
