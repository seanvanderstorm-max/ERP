import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {claimsManifest} from '../src/claims/manifest.js';
import {presentedAmendmentFixture} from './helpers/presented-amendment.js';

type RecordData=Record<string,any>;
const head=(v:RecordData|null)=>({expectedRevision:v?.revision??0,expectedSha256:v?.sha256??null});
const signature=(p:RecordData,d:RecordData|null)=>({action:'record_signature',...head(d),presentationRevision:p.revision,presentationSha256:p.sha256,
  contentSha256:p.contentSha256,signerName:p.intendedSigner,signedDate:p.presentedDate,evidence:{kind:'external_reference',reference:'Customer signed copy 456',sha256:'b'.repeat(64)}});

test('accepted counteroffer terms and exact new price reach the new presented file and signed decision, transferring only its source reservations',async()=>{
  const f=await presentedAmendmentFixture();
  try{
    const p=f.presentation,D=f.amendPath+'/customer-decisions',pricing=f.amendPath+'/pricing',oldBytes=(await f.get(f.E+'/1/file')).rawPayload;
    const other=await f.post(f.A,{...f.draftInput,title:'Remaining source capacity'});
    const available=async()=>((await f.get(f.A+'/'+other.json().event.amendmentId+'/pricing')).json().candidates[0].availableCents as string);
    const counter={action:'counteroffer',...head(null),presentationRevision:p.revision,presentationSha256:p.sha256,contentSha256:p.contentSha256,
      respondentName:p.intendedSigner,responseDate:p.presentedDate,sourceReference:'Customer email 123',counterTerms:'Keep A & B <gutters>.',proposedNetCents:'6500'};
    const first=await f.post(D,counter);assert.equal(first.statusCode,201,first.body);const observed=first.json().event;
    const acceptedResponse=await f.post(D,{action:'accept_counter_terms',...head(observed),note:'Prepare the revised agreement.'},randomUUID(),'reviewer');
    assert.equal(acceptedResponse.statusCode,201,acceptedResponse.body);const accepted=acceptedResponse.json().event,offer={decisionRevision:accepted.revision,decisionSha256:accepted.sha256};
    assert.equal((await f.get(f.P)).json().replacementEdition,null);
    const item={code:'REVISED',label:'Revised roof price',kind:'addition',amountCents:'6500',sourceAllocation:{linkId:f.link.id,code:'FIELD',amountCents:'1200'}};
    const command={...f.price,...head(f.approved),items:[item],acceptedCounter:offer};
    assert.equal((await f.post(pricing,{...command,items:[{...item,amountCents:'6400'}]})).statusCode,409);
    assert.equal((await f.post(pricing,{...command,acceptedCounter:{...offer,decisionSha256:'a'.repeat(64)}})).statusCode,409);
    const priced=await f.post(pricing,command);assert.equal(priced.statusCode,201,priced.body);const price=priced.json().event;
    assert.deepEqual(price.acceptedCounter.counteroffer,accepted.counteroffer);
    const reviewCmd={action:'approve',...head(price),note:'Independently reviewed proposed revised scope.'};
    assert.equal((await f.post(f.amendPath+'/review',reviewCmd)).statusCode,403);
    const approved=await f.post(f.amendPath+'/review',reviewCmd,randomUUID(),'reviewer');assert.equal(approved.statusCode,201,approved.body);const a=approved.json().event;
    const saved=await f.post(f.E,{...head(f.customerEdition),approvalRevision:a.revision,approvalSha256:a.sha256});assert.equal(saved.statusCode,201,saved.body);
    const edition=saved.json().event,contents=await f.get(f.E+'/2/file');assert.equal(contents.statusCode,200,contents.body);
    assert.ok(contents.body.includes('Keep A &amp; B &lt;gutters&gt;.'));assert.ok(contents.body.includes('$65.00'));
    assert.deepEqual((await f.get(f.E+'/1/file')).rawPayload,oldBytes);assert.equal(await available(),'4000');
    const options=(await f.get(f.P)).json();assert.equal(options.eligibleEdition,null);assert.equal(options.replacementEdition.id,edition.id);
    const replace={...f.presentationCmd,...head(p),editionRevision:edition.revision,editionSha256:edition.sha256,contentSha256:edition.contentSha256,
      action:'replace',replacementReason:'Customer accepted a revision of the offered price.',expectedDecisionRevision:accepted.revision,expectedDecisionSha256:accepted.sha256};
    assert.equal((await f.post(f.P,{...replace,expectedDecisionRevision:1,expectedDecisionSha256:observed.sha256})).statusCode,409);
    const key=randomUUID(),race=await Promise.all([f.post(f.P,replace,key),f.post(f.P,replace,key)]);
    assert.deepEqual(race.map(r=>r.statusCode).sort(),[200,201]);const receipt=race[0]!.json().event;
    assert.equal(receipt.replacesPresentation.sha256,p.sha256);assert.equal(receipt.replacesDecision.sha256,accepted.sha256);assert.deepEqual(receipt.counteroffer,accepted.counteroffer);
    const report=await f.get(D);assert.equal(report.statusCode,200,report.body);const reset=report.json().latest;
    assert.equal(reset.id,receipt.decisionEventId);assert.equal(reset.action,'replace_presentation');assert.equal(reset.decisionStatus,'pending');
    assert.equal(report.json().activeFromPresentationRevision,2);assert.equal(await available(),'7800');
    assert.equal((await f.post(D,signature(p,reset))).statusCode,409);
    const recorded=await f.post(D,signature(receipt,reset));assert.equal(recorded.statusCode,201,recorded.body);const signedCopy=recorded.json().event;
    const verified=await f.post(D,{action:'verify_signature',...head(signedCopy),reviewNote:'Confirmed the revised terms in the signed document.'},randomUUID(),'reviewer');
    assert.equal(verified.statusCode,201,verified.body);const signed=verified.json().event;
    assert.deepEqual(signed.counteroffer,accepted.counteroffer);assert.equal(signed.edition.contentSha256,edition.contentSha256);assert.equal(signed.evidence.sha256,'b'.repeat(64));
    assert.equal((await f.get(f.P)).json().replacementEdition,null);assert.deepEqual((await f.get(f.E+'/1/file')).rawPayload,oldBytes);assert.equal(await available(),'7800');
    assert.deepEqual((await f.post(f.P,replace,key)).json().event,receipt);
    const manifest=await claimsManifest(f.db.pool,f.writer);assert.deepEqual(manifest.amendmentDecisions?.map(x=>x.event),[observed,accepted,reset,signedCopy,signed]);
  }finally{await f.close();}
});

test('changing the signer twice cannot revive an earlier receipt for the same person and file',async()=>{
  const f=await presentedAmendmentFixture();
  try{
    const p=f.presentation,D=f.amendPath+'/customer-decisions',replace=(prior:RecordData,d:RecordData|null,signer:string)=>({...f.presentationCmd,...head(prior),action:'replace',
      replacementReason:'Customer requested a change of intended signer.',expectedDecisionRevision:d?.revision??0,expectedDecisionSha256:d?.sha256??null,intendedSigner:signer});
    assert.equal((await f.post(f.P,replace(p,null,p.intendedSigner.toUpperCase()))).statusCode,409);
    assert.equal((await f.post(f.P,{...replace(p,null,'Replacement signer'),replacementReason:' '.repeat(5)})).statusCode,400);
    const race=await Promise.all([f.post(f.P,replace(p,null,'Replacement signer')),f.post(f.P,replace(p,null,'Different signer'))]);assert.deepEqual(race.map(r=>r.statusCode).sort(),[201,409]);
    const middle=race.find(r=>r.statusCode===201)!.json().event,first=(await f.get(D)).json().latest;
    const back=await f.post(f.P,replace(middle,first,p.intendedSigner));assert.equal(back.statusCode,201,back.body);const newest=back.json().event,d=(await f.get(D)).json().latest;
    const another=await f.post(f.P,{...f.presentationCmd,...head(newest),sourceReference:'Current-generation copy redelivered.'});
    assert.equal(another.statusCode,201,another.body);assert.equal(another.json().event.activeFromPresentationRevision,3);
    assert.equal((await f.get(D)).json().activeFromPresentationRevision,3);assert.equal((await f.post(D,signature(p,d))).statusCode,409);
    const good=await f.post(D,signature(newest,d));assert.equal(good.statusCode,201,good.body);
    assert.equal((await f.post(f.P,replace(another.json().event,good.json().event,'A new signer'))).statusCode,409);
    assert.equal((await f.get(f.P)).json().replacementEdition,null);assert.equal((await f.get(D)).json().decisionStatus,'awaiting_verification');
  }finally{await f.close();}
});
