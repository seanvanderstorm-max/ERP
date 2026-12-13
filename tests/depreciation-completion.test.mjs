import assert from 'node:assert/strict';
import test from 'node:test';
import {completionCommand,validCompletionList,verifyCompletionSources} from '../src/lib/depreciation-completion.mjs';
const pin=n=>({id:'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),revision:n,sha256:n.toString(16).padStart(64,'0')});
const actor='Collector',createdAt='2026-11-21T15:00:00.000Z',stamp=n=>({event:pin(n),actor,createdAt});
const req=(n,itemName)=>({...pin(n),actor,createdAt,action:'require_evidence_item',data:{itemId:pin(n).id,itemName,requirementReference:'Carrier letter',ownerName:null}});
const roof=req(2,'Roof invoice'),photo=req(3,'Completion photograph');
const complete={...pin(4),actor,createdAt,action:'record_completion_evidence',data:{itemId:roof.id,requirementSha256:roof.sha256,completedDate:null,note:'Collected',
  evidence:{kind:'job_document',documentId:pin(30).id,versionId:pin(31).id,sha256:pin(31).sha256}}};
const item=e=>({...e.data,requirement:pin(e.revision),status:'outstanding',completion:null,completionHistory:[],withdrawal:null});
const proof={...stamp(4),completedDate:null,note:'Collected',evidence:complete.data.evidence,status:'recorded',retraction:null};
const list={outstandingCount:1,completedCount:1,withdrawnCount:0,items:[{...item(roof),status:'completed',completion:proof,completionHistory:[proof]},item(photo)]};
test('retained proof completes one requirement and preserves both the missing date and its uncompleted sibling',()=>{
  assert.ok(validCompletionList(list));assert.ok(verifyCompletionSources(list,[roof,photo,complete]));
  assert.equal(verifyCompletionSources(list,[roof,photo,{...complete,data:{...complete.data,itemId:photo.id}}]),false);
  assert.equal(validCompletionList({...list,outstandingCount:0}),false);
  assert.equal(verifyCompletionSources(null,[roof]),false);
});
test('withdrawn obligations keep the original proof but drop from the selectable completed count',()=>{
  const correction={reason:'Carrier removed this requirement',sourceReference:'Amended terms'};
  const withdrawal={...pin(5),actor,createdAt,action:'withdraw_evidence_item',data:{itemId:roof.id,requirementSha256:roof.sha256,...correction}};
  const withdrawn={...list,completedCount:0,withdrawnCount:1,items:[{...list.items[0],status:'withdrawn',withdrawal:{...correction,...stamp(5)}},item(photo)]};
  assert.ok(verifyCompletionSources(withdrawn,[roof,photo,complete,withdrawal]));
  assert.equal(validCompletionList({...withdrawn,items:[{...withdrawn.items[0],completion:null},item(photo)]}),false);
});
test('a retraction restores one open item, with a preserved earlier proof',()=>{
  const correction={reason:'Wrong page',sourceReference:'Evidence review'},retract={...pin(5),actor,createdAt,action:'retract_completion_evidence',
    data:{itemId:roof.id,completionSha256:complete.sha256,...correction}};
  const reopened={...list,outstandingCount:2,completedCount:0,items:[{...item(roof),completionHistory:[{...proof,status:'retracted',retraction:{...correction,...stamp(5)}}]},item(photo)]};
  assert.ok(verifyCompletionSources(reopened,[roof,photo,complete,retract]));
  assert.equal(verifyCompletionSources(reopened,[roof,photo,complete,{...retract,data:{...retract.data,completionSha256:photo.sha256}}]),false);
});
test('evidence commands use exact selected versions, optional dates and notes',()=>{
  const report={file:{},canManageEvidence:true,completionChecklist:list,revision:4,sha256:complete.sha256};
  const form={action:'record_completion_evidence',itemId:photo.id,requirementSha256:photo.sha256,completedDate:'',note:'',evidence:{kind:'external_reference',reference:'Photograph file',sha256:''}};
  const body=completionCommand(report,form,'2026-11-21');
  assert.equal(body.completedDate,null);assert.equal(body.note,null);assert.equal(body.evidence.sha256,null);
  assert.throws(()=>completionCommand(report,{...form,completedDate:'2026-11-22'},'2026-11-21'));
  assert.throws(()=>completionCommand(report,{...form,itemId:roof.id},'2026-11-21'));
});
