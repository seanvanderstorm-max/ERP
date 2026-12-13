import test from 'node:test';
import assert from 'node:assert/strict';
import {applyRetainedIssue,citedPackets,documentIssueCommand,validItemIssues} from '../src/lib/mortgage-document-issues.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),sha=n=>String(n).repeat(64);
const today='2026-11-21',pin=n=>({id:id(n),revision:n,sha256:sha(n)}),audit={actor:'person',createdAt:'2026-11-20T12:00:00Z'};
const original={event:pin(2),completedDate:'2026-11-16',evidence:{kind:'external_reference',reference:'Log 42',sha256:null},...audit};
const item={itemId:id(1),request:pin(1),originalRequest:pin(1),requestedDate:'2026-11-15',status:'completed',completion:original};
const receipt={packetId:id(3),receipt:pin(3),status:'recorded',deliveredDate:'2026-11-17',documents:[{itemId:id(1),completion:pin(2)}]};
const packetEvent={...pin(3),data:receipt};
const report={case:{},canManageChecklist:true,revision:3,sha256:sha(3),documentChecklist:{asOfDate:today},packets:{items:[receipt]}};
const form={kind:'rejected',packetId:id(3),reportedDate:'2026-11-19',reason:'Wrong edition',sourceReference:'Lender notice 12'};
test('only an active delivery of the exact current version can support a rejection',()=>{
  assert.equal(documentIssueCommand(report,item,form).packetSha256,sha(3));
  assert.deepEqual(citedPackets({...item,completion:{...original,event:pin(4)}},report.packets,'rejected'),[]);
  assert.deepEqual(citedPackets({...item,originalRequest:pin(4)},report.packets,'missing'),[]);
  assert.throws(()=>documentIssueCommand(report,item,{...form,packetId:''}));
  assert.throws(()=>documentIssueCommand(report,item,{...form,reportedDate:'2026-11-16'}));
  assert.equal(documentIssueCommand(report,item,{...form,kind:'missing',packetId:''}).packetId,null);
});
test('a rejection preserves its original source, independently challenges replacement evidence, and leaves sibling items untouched',()=>{
  const row=structuredClone(item),sibling={...item,itemId:id(9)},packets=new Map([[id(3),{event:packetEvent,status:'recorded'}]]);
  const notice={...pin(4),...audit,action:'report_document_issue',data:{issueId:id(4),itemId:id(1),requestSha256:sha(1),kind:form.kind,
    packet:receipt.receipt,reportedDate:form.reportedDate,reason:form.reason,sourceReference:form.sourceReference,originalCompletion:original}};
  assert.ok(applyRetainedIssue(row,notice,packets));assert.equal(row.status,'needs_correction');assert.equal(row.completion,null);
  assert.deepEqual(row.issues[0].originalCompletion,original);assert.equal(sibling.status,'completed');assert.ok(validItemIssues(row));
  const fix={action:'correct_lender_document',issueId:notice.id,correctedDate:'2026-11-20',reason:'Verified revised file',evidence:{kind:'external_reference',reference:' Log 42 ',sha256:''}};
  assert.throws(()=>documentIssueCommand(report,row,fix),/different corrected document/);
  const cmd=documentIssueCommand(report,row,{...fix,evidence:{...fix.evidence,reference:'Log 43'}});
  const {action,expectedRevision,expectedSha256,...data}=cmd;
  const corrected={...pin(5),...audit,action,data};
  assert.ok(applyRetainedIssue(row,corrected,packets));assert.equal(row.status,'completed');
  assert.equal(row.completion.event.sha256,sha(5));assert.equal(row.issues[0].originalCompletion.evidence.reference,'Log 42');assert.ok(validItemIssues(row));
});
