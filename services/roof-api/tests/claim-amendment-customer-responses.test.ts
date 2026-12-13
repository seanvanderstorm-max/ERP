import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {claimsManifest} from '../src/claims/manifest.js';
import {presentedAmendmentFixture} from './helpers/presented-amendment.js';

test('a carrier determination stays distinct from a customer decline, counteroffer and staff acceptance of proposed terms',async()=>{
  const f=await presentedAmendmentFixture();
  try{
    const D=f.amendPath+'/customer-decisions',p=f.presentation;
    const other=await f.post(f.A,{...f.draftInput,title:'Remaining-scope capacity'});
    const available=async()=>((await f.get(f.A+'/'+other.json().event.amendmentId+'/pricing')).json().candidates[0].availableCents as string);
    assert.equal(await available(),'4000');
    const approved=await f.review(f.edition,'approve'),submitted=await f.postPackage('/package-submissions',f.submission(f.edition,approved));
    assert.equal(submitted.statusCode,201,submitted.body);const sub=submitted.json().event;
    const determination=await f.postPackage('/package-submissions/'+sub.id+'/determinations',{expectedRevision:0,expectedSha256:null,submissionSha256:sub.sha256,
      determinationDate:sub.submittedDate,sourceReference:'Carrier correspondence 883',reason:'Only approved the original request in part.',
      decision:'partial_approval',approvedCents:'4600',replacementReason:null});
    assert.equal(determination.statusCode,201,determination.body);const cd=determination.json().event;
    const carrier={id:cd.id,revision:cd.revision,sha256:cd.sha256,submissionId:sub.id,decision:'partial_approval',approvedCents:'4600',
      requestedCents:'21000',determinationDate:sub.submittedDate,sourceReference:cd.sourceReference};
    assert.deepEqual((await f.get(D)).json().carrierDeterminations,[carrier]);
    const common={expectedRevision:0,expectedSha256:null,presentationRevision:p.revision,presentationSha256:p.sha256,contentSha256:p.contentSha256,
      respondentName:p.intendedSigner,responseDate:p.presentedDate,sourceReference:'Customer email 55'};
    const counter={...common,action:'counteroffer',counterTerms:'Keep the existing gutter run.',proposedNetCents:'6500'};
    for(const bad of [{counterTerms:''},{respondentName:'Another respondent'},{proposedNetCents:'-0'},{proposedNetCents:'64.20'},{responseDate:'1990-01-01'}])
      assert.equal((await f.post(D,{...counter,...bad})).statusCode,400);
    const key=randomUUID(),recorded=await f.post(D,counter,key);assert.equal(recorded.statusCode,201,recorded.body);const first=recorded.json().event;
    assert.equal(first.decisionStatus,'counteroffer_pending');assert.equal(first.proposedNetCents,'6500');assert.equal(first.evidence,undefined);
    const accept={action:'accept_counter_terms',expectedRevision:1,expectedSha256:first.sha256,note:'Prepare a corrected offer with the requested scope.'};
    assert.equal((await f.post(D,accept,randomUUID(),'reader')).statusCode,403);
    const races=await Promise.all([f.post(D,accept),f.post(D,accept,randomUUID(),'reviewer')]);assert.deepEqual(races.map(r=>r.statusCode).sort(),[201,409]);
    const accepted=races.find(r=>r.statusCode===201)!.json().event;
    assert.deepEqual(accepted.counteroffer,{id:first.id,revision:1,sha256:first.sha256});assert.equal(accepted.decisionStatus,'counter_accepted_awaiting_edition');
    assert.equal(accepted.counterTerms,first.counterTerms);assert.equal(accepted.financialEffect,'none');assert.equal(await available(),'4000');
    const signature={action:'record_signature',expectedRevision:2,expectedSha256:accepted.sha256,presentationRevision:p.revision,presentationSha256:p.sha256,
      contentSha256:p.contentSha256,signerName:p.intendedSigner,signedDate:p.presentedDate,evidence:{kind:'external_reference',reference:'unrevised original',sha256:'c'.repeat(64)}};
    assert.equal((await f.post(D,signature)).statusCode,409);
    const newer=await f.post(D,{...counter,expectedRevision:2,expectedSha256:accepted.sha256,counterTerms:'Credit for the retained gutter.',proposedNetCents:'-500'});
    assert.equal(newer.statusCode,201,newer.body);const revised=newer.json().event;
    assert.deepEqual(revised.supersedesCounteroffer,accepted.counteroffer);
    const declined=await f.post(D,{...common,action:'decline',expectedRevision:3,expectedSha256:revised.sha256,sourceReference:'Signed customer response 2'});
    assert.equal(declined.statusCode,201,declined.body);const terminal=declined.json().event;assert.equal(terminal.decisionStatus,'declined');
    assert.deepEqual(terminal.supersedesCounteroffer,{id:revised.id,revision:3,sha256:revised.sha256});
    assert.equal(await available(),'9000');
    const pricing=(await f.get(f.amendPath+'/pricing')).json();assert.equal(pricing.editable,false);assert.equal(pricing.decisionStatus,'declined');
    assert.equal((await f.post(f.amendPath+'/pricing',{...f.price,expectedRevision:f.approved.revision,expectedSha256:f.approved.sha256})).statusCode,409);
    const res=(await f.get(D)).json();assert.deepEqual(res.items,[terminal,revised,accepted,first]);assert.deepEqual(res.carrierDeterminations,[carrier]);
    assert.equal((await f.get(f.P)).json().eligibleEdition,null);assert.deepEqual((await f.post(D,counter,key)).json().event,first);
    assert.deepEqual((await claimsManifest(f.db.pool,f.writer)).amendmentDecisions?.map(v=>v.event),[first,accepted,revised,terminal]);
  }finally{await f.close();}
});
