import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {claimsManifest} from '../src/claims/manifest.js';
import {worksheetQuestionFixture} from './helpers/worksheet-questions.js';

test('carrying a reviewed decision verifies both complete source lines and the reviewed wording before a new independent approval',async()=>{
  const f=await worksheetQuestionFixture();
  try{
    const path='/variance-worksheet',options=path+'/carry-forward?reviewScope=source_facts';
    assert.equal((await f.get(options)).json().approved,null);assert.equal((await f.get(options,'offsite')).statusCode,404);
    assert.equal((await f.get(path+'/carry-forward?reviewScope=unknown')).statusCode,400);
    const reviewed=await f.post(path,{action:'approve',expectedRevision:1,expectedSha256:f.w.sha256},randomUUID(),'reviewer');
    assert.equal(reviewed.statusCode,201,reviewed.body);const original=reviewed.json().event;
    const old=(await f.get('/contractor-scope')).json(),carrier=(await f.get('/carrier-estimate')).json().latest;
    const source={claimSha256:old.claimSha256,estimateDate:f.day,sourceReference:'Updated scope details'};
    // The dollar amounts remain equal to the original contractor edition, but the formerly missing tax field now states zero.
    const lines=[{...old.latest.lines[0],taxCents:'0'},old.latest.lines[1]];
    const changed=await f.post('/contractor-scope',{...source,expectedRevision:1,expectedSha256:old.latest.sha256,lines});
    assert.equal(changed.statusCode,201,changed.body);const current=changed.json().event,proposed=(await f.get(options,'reader')).json();
    const pin={worksheetRevision:original.revision,worksheetSha256:original.sha256,codes:['FLASH']};
    assert.deepEqual(proposed.approved,{id:original.id,revision:2,sha256:original.sha256});assert.equal(proposed.contractorSha256,current.sha256);
    assert.deepEqual(proposed.eligible,[{code:'FLASH',disposition:'needs_clarification',note:'Confirm the original scope'}]);
    assert.deepEqual(proposed.unavailable,[{code:'FIELD',reason:'source_changed'}]);
    const field={code:'FIELD',disposition:'accept_difference',note:'Reviewed revised tax statement.'};
    const prepare={action:'prepare',expectedRevision:2,expectedSha256:original.sha256,carrierSha256:carrier.sha256,contractorSha256:current.sha256,
      reviewScope:'source_facts',decisions:[field,...proposed.eligible],carryForward:pin};
    for(const carryForward of [{...pin,codes:['FIELD','FLASH']},{...pin,worksheetRevision:1},{...pin,worksheetSha256:'a'.repeat(64)}])
      assert.equal((await f.post(path,{...prepare,carryForward})).statusCode,409);
    assert.equal((await f.post(path,{...prepare,carryForward:{...pin,codes:['FLASH','FLASH']}})).statusCode,400);
    assert.equal((await f.post(path,{...prepare,decisions:[field,{...proposed.eligible[0],note:'My revised wording'}]})).statusCode,409);
    assert.equal((await f.post(path,prepare,randomUUID(),'reader')).statusCode,403);
    const key=randomUUID(),made=await f.post(path,prepare,key);assert.equal(made.statusCode,201,made.body);
    const draft=made.json().event;assert.equal(draft.status,'prepared');assert.deepEqual(draft.carryForward,pin);
    assert.equal(draft.lines[0].contractor.taxCents,'0');assert.equal(draft.lines[0].note,field.note);
    assert.equal((await f.post(path,{action:'approve',expectedRevision:3,expectedSha256:draft.sha256})).statusCode,403);
    const approved=await f.post(path,{action:'approve',expectedRevision:3,expectedSha256:draft.sha256},randomUUID(),'reviewer');
    assert.equal(approved.statusCode,201,approved.body);assert.deepEqual(approved.json().event.carryForward,pin);
    assert.deepEqual((await f.post(path,prepare,key)).json().event,draft);
    const revision4=approved.json().event;
    const reduced=await f.post('/contractor-scope',{...source,expectedRevision:2,expectedSha256:current.sha256,lines:[lines[0]]});
    const latest=(await f.get(options)).json();assert.equal(latest.approved.revision,4);
    assert.deepEqual(latest.eligible,[field]);assert.deepEqual(latest.unavailable,[{code:'FLASH',reason:'not_in_review'}]);
    const pin4={worksheetRevision:4,worksheetSha256:revision4.sha256,codes:['FIELD']};
    const resubmit=await f.post(path,{...prepare,expectedRevision:4,expectedSha256:revision4.sha256,contractorSha256:reduced.json().event.sha256,
      decisions:[field],carryForward:pin4});
    assert.equal(resubmit.statusCode,201,resubmit.body);
    const returned=await f.post(path,{action:'return',expectedRevision:5,expectedSha256:resubmit.json().event.sha256,reason:'Review the new source edition.'},randomUUID(),'reviewer');
    assert.equal(returned.statusCode,201,returned.body);assert.deepEqual(returned.json().event.carryForward,pin4);
    const events=(await claimsManifest(f.db.pool,f.writer)).varianceWorksheets!.map(entry=>entry.event);
    assert.deepEqual(events.map(e=>e.carryForward??null),[null,null,pin,pin,pin4,pin4]);
    assert.equal(events[1]!.sha256,original.sha256);assert.deepEqual(events[1]!.lines,original.lines);
  }finally{await f.close();}
});
