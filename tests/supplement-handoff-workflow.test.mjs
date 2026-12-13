import test from 'node:test';
import assert from 'node:assert/strict';
import {validSupplementWorkflow} from '../src/lib/supplement-handoff-workflow.mjs';

const id=i=>'11111111-1111-4111-8111-'+String(i).padStart(12,'0'),sha='f'.repeat(64),other='b'.repeat(64),day='2026-11-17';
const event=(i,revision=1)=>({id:id(i),revision,sha256:sha});
const edition={...event(1),sourceSha256:sha,sourceChanged:false,createdAt:day,review:{...event(2),decision:'approve',createdAt:day}};
const original={...event(3),editionId:edition.id,editionRevision:1,editionSha256:sha,reviewId:edition.review.id,reviewSha256:sha,submittedDate:day,
  timeZone:'America/Chicago',channel:'carrier_portal',recipient:'Carrier',submissionReference:'portal 2',sourceReference:'receipt',
  requestedCents:'100',status:'active',lifecycle:[],correspondence:[],openRequests:[],determinations:[],latestDetermination:null,approvedCents:null,
  nextAction:'await_carrier_response'};
const build=(s,action=s.nextAction)=>({currentSourceSha256:sha,nextAction:action,editions:[edition],submissions:[s]});
test('handoff separates a missing decision from an explicit zero and never sums replacement decisions',()=>{
  assert.ok(validSupplementWorkflow(build(original)));
  assert.equal(validSupplementWorkflow(build({...original,approvedCents:'0'})),false);
  const partial={...event(4),decision:'partial_approval',approvedCents:'25',determinationDate:day,sourceReference:'Letter one'};
  const denial={...event(5,2),decision:'denial',approvedCents:'0',determinationDate:day,sourceReference:'Letter two'};
  const revoked={...original,determinations:[partial,denial],latestDetermination:denial,approvedCents:'0',nextAction:'review_determination'};
  assert.ok(validSupplementWorkflow(build(revoked)));
  assert.equal(validSupplementWorkflow(build({...revoked,approvedCents:'25'})),false);
  assert.equal(validSupplementWorkflow(build({...revoked,reviewId:id(99)})),false);
});
test('handoff derives open requests, status transitions and separate package versus submission next steps',()=>{
  const inquiry={...event(6),kind:'information_request',observedDate:day,dueDate:day,sourceReference:'Inspection photo',note:'Please send the west elevation.',requestId:null};
  const request={id:inquiry.id,revision:1,sha256:sha,observedDate:day,dueDate:day,sourceReference:inquiry.sourceReference,note:inquiry.note};
  const item={...original,correspondence:[inquiry],openRequests:[request],nextAction:'reply_to_carrier'};
  assert.ok(validSupplementWorkflow(build(item)));
  assert.equal(validSupplementWorkflow(build({...item,openRequests:[{...request,note:'Changed wording'}]})),false);
  assert.equal(validSupplementWorkflow(build({...item,openRequests:[]})),false);
  const lifecycle=[{...event(7),action:'withdraw',status:'withdrawn',observedDate:day,sourceReference:'portal',reason:'Withdrawn'}];
  const withdrawn={...item,status:'withdrawn',lifecycle,nextAction:'on_hold_withdrawn'};
  assert.ok(validSupplementWorkflow(build(withdrawn)));assert.equal(validSupplementWorkflow(build({...withdrawn,status:'active'})),false);
  const different={...build(withdrawn),currentSourceSha256:other,nextAction:'prepare_new_edition',editions:[{...edition,sourceChanged:true}]};
  assert.ok(validSupplementWorkflow(different));assert.equal(validSupplementWorkflow({...different,nextAction:'on_hold_withdrawn'}),false);
});
test('itemized determinations survive serialization and reject a mismatched or unbalanced allocation',()=>{
  const d={...event(4),decision:'partial_approval',approvedCents:'25',determinationDate:day,sourceReference:'Carrier letter'};
  const line={linkId:null,code:null,description:'Unlinked request',sourceCents:'100',requestedCents:'100',approvedCents:'25',deniedCents:'50',unresolvedCents:'25'};
  const allocation={...event(8),previousSha256:null,submissionId:original.id,editionId:edition.id,editionSha256:edition.sha256,
    determinationId:d.id,determinationRevision:d.revision,determinationSha256:d.sha256,actor:'reviewer',createdAt:day,note:'Itemized decision',
    lines:[line],totals:{requestedCents:'100',approvedCents:'25',deniedCents:'50',unresolvedCents:'25'}};
  const retained={...d,lineAllocationHistory:[allocation]};
  function fixture(){
    return JSON.parse(JSON.stringify(build({...original,determinations:[retained],latestDetermination:retained,approvedCents:'25',nextAction:'review_determination'})));
  }
  assert.ok(validSupplementWorkflow(fixture()));
  const mismatch=fixture();
  mismatch.submissions[0].latestDetermination.lineAllocationHistory[0].note='A different breakdown';
  assert.equal(validSupplementWorkflow(mismatch),false);
  for(const edit of [a=>a.lines[0].approvedCents='26',a=>a.previousSha256=sha,a=>a.submissionId=id(99)]){
    const invalid=fixture(),s=invalid.submissions[0];
    edit(s.determinations[0].lineAllocationHistory[0]);
    edit(s.latestDetermination.lineAllocationHistory[0]);
    assert.equal(validSupplementWorkflow(invalid),false);
  }
});
