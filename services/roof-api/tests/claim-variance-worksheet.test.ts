import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {claimsManifest} from '../src/claims/manifest.js';
import {manualClaimFixture} from './helpers/manual-claim-fixture.js';

test('an independent variance decision retains both source revisions and cannot approve changed evidence',async()=>{
  const f=await manualClaimFixture();
  try {
    const sheet='/variance-worksheet',scope='/contractor-scope',carrier='/carrier-estimate';
    const fresh=await f.get(sheet,'reader');assert.equal(fresh.statusCode,200,fresh.body);
    assert.equal(fresh.json().latest,null);
    const inputs={sourceReference:'Manual source worksheet',estimateDate:f.day,expectedRevision:0,expectedSha256:null,
      claimSha256:(await f.get(carrier)).json().claimSha256};
    const line=(code:string,amountCents:string)=>({code,description:code+' scope',amountCents});
    const carrierData={...inputs,lines:[line('MATCH','100'),line('ROOF','200'),line('EDGE','30')]};
    const contractorData={...inputs,lines:[line('MATCH','100'),line('ROOF','325'),line('VENT','0')]};
    const firstCarrier=await f.post(carrier,carrierData),firstScope=await f.post(scope,contractorData);
    assert.equal(firstCarrier.statusCode,201,firstCarrier.body);assert.equal(firstScope.statusCode,201,firstScope.body);
    const carrierEvent=firstCarrier.json().event,scopeEvent=firstScope.json().event;
    const decisions=[
      {code:'EDGE',disposition:'accept_difference',note:'Termination is included with field labor'},
      {code:'VENT',disposition:'needs_clarification',note:'Zero-dollar code appears only on the roofer worksheet'},
      {code:'ROOF',disposition:'pursue_supplement',note:'Request separate review of field labor difference'}
    ];
    const prepare={action:'prepare',expectedRevision:0,expectedSha256:null,
      carrierSha256:carrierEvent.sha256,contractorSha256:scopeEvent.sha256,decisions};
    assert.equal((await f.post(sheet,{...prepare,decisions:decisions.slice(1)})).statusCode,400);
    assert.equal((await f.post(sheet,{...prepare,decisions:[...decisions,decisions[0]]})).statusCode,400);
    assert.equal((await f.post(sheet,{...prepare,decisions:[{...decisions[0],note:'  '},...decisions.slice(1)]})).statusCode,400);
    assert.equal((await f.post(sheet,prepare,randomUUID(),'reader')).statusCode,403);
    const key=randomUUID(),saved=await f.post(sheet,prepare,key);
    assert.equal(saved.statusCode,201,saved.body);
    const prepared=saved.json().event;
    assert.equal((await f.post(sheet,prepare,key)).json().replayed,true);
    assert.equal((await f.post(sheet,prepare)).statusCode,409);
    assert.deepEqual([prepared.status,prepared.differenceCents,prepared.carrier.sha256,prepared.contractor.sha256],
      ['prepared','95',carrierEvent.sha256,scopeEvent.sha256]);
    assert.deepEqual(prepared.lines.map((l:{code:string})=>l.code).sort(),['EDGE','ROOF','VENT']);
    for(const expected of decisions){
      const actual=prepared.lines.find((item:{code:string})=>item.code===expected.code);
      assert.deepEqual([actual.disposition,actual.note],[expected.disposition,expected.note]);
    }
    const conflictingRetry=await f.post(sheet,{...prepare,decisions:decisions.map(item=>({...item,note:'Different wording'}))},key);
    assert.equal(conflictingRetry.statusCode,409,conflictingRetry.body);
    const approve={action:'approve',expectedRevision:prepared.revision,expectedSha256:prepared.sha256};
    assert.equal((await f.post(sheet,approve)).statusCode,403);
    const before=await claimsManifest(f.db.pool,f.writer),approvalKey=randomUUID();
    const approved=await f.post(sheet,approve,approvalKey,'reviewer');
    assert.equal(approved.statusCode,201,approved.body);
    const decision=approved.json().event;
    assert.deepEqual([decision.preparedBy,decision.actor,decision.status,decision.previousSha256],
      [f.writer.subject,f.reviewer.subject,'approved',prepared.sha256]);
    assert.deepEqual(decision.lines,prepared.lines);
    assert.equal((await f.post(sheet,approve,approvalKey,'reviewer')).json().replayed,true);
    assert.notEqual((await claimsManifest(f.db.pool,f.writer)).sha256,before.sha256);
    const revised=await f.post(scope,{...contractorData,expectedRevision:1,expectedSha256:scopeEvent.sha256,
      sourceReference:'Revised roofer scope',lines:[line('MATCH','100'),line('ROOF','400'),line('VENT','0')]});
    assert.equal(revised.statusCode,201,revised.body);
    const current=(await f.get(sheet)).json();assert.equal(current.superseded,true);assert.equal(current.latest.sha256,decision.sha256);
    const newDraft={...prepare,expectedRevision:decision.revision,expectedSha256:decision.sha256};
    assert.equal((await f.post(sheet,newDraft)).statusCode,409);
    const refreshed=await f.post(sheet,{...newDraft,contractorSha256:revised.json().event.sha256});
    assert.equal(refreshed.statusCode,201,refreshed.body);
    const third=refreshed.json().event;
    const changedCarrier=await f.post(carrier,{...carrierData,expectedRevision:1,expectedSha256:carrierEvent.sha256,sourceReference:'Carrier corrected reference'});
    assert.equal(changedCarrier.statusCode,201,changedCarrier.body);
    assert.equal((await f.post(sheet,{action:'approve',expectedRevision:third.revision,expectedSha256:third.sha256},randomUUID(),'reviewer')).statusCode,409);
    const history=await f.get(sheet+'/history?beforeRevision='+third.revision,'reader');
    assert.equal(history.statusCode,200,history.body);assert.deepEqual(history.json().items,[decision,prepared]);
    const hidden=await f.get(sheet+'/history','offsite');assert.ok([403,404].includes(hidden.statusCode),hidden.body);
  } finally {await f.close();}
});

test('two matching zero-dollar sources support independent approval while missing sources block preparation',async()=>{
  const f=await manualClaimFixture();
  try {
    const worksheet='/variance-worksheet';
    const carrier='/carrier-estimate';
    const contractor='/contractor-scope';
    const placeholder='f'.repeat(64);
    const prepare={
      action:'prepare',expectedRevision:0,expectedSha256:null,
      carrierSha256:placeholder,contractorSha256:placeholder,decisions:[]
    };
    const absent=await f.post(worksheet,prepare);
    assert.equal(absent.statusCode,409,absent.body);
    const input={
      sourceReference:'Original zero-dollar scope',estimateDate:f.day,expectedRevision:0,expectedSha256:null,
      claimSha256:(await f.get(carrier)).json().claimSha256,
      lines:[{code:'VENT',description:'Vent already included',amountCents:'0'},
        {code:'EDGE',description:'Edge already included',amountCents:'0'}]
    };
    const recorded=await f.post(carrier,input);
    assert.equal(recorded.statusCode,201,recorded.body);
    const carrierSha256=recorded.json().event.sha256;
    const missingContractor=await f.post(worksheet,{...prepare,carrierSha256});
    assert.equal(missingContractor.statusCode,409,missingContractor.body);
    assert.equal((await f.get(worksheet)).json().revision,0);

    const matching=await f.post(contractor,{...input,sourceReference:'Roofer confirmed zero-dollar lines'});
    assert.equal(matching.statusCode,201,matching.body);
    const contractorSha256=matching.json().event.sha256;
    const prepared=await f.post(worksheet,{...prepare,carrierSha256,contractorSha256});
    assert.equal(prepared.statusCode,201,prepared.body);
    const event=prepared.json().event;
    assert.deepEqual([event.carrierSubtotalCents,event.contractorSubtotalCents,event.differenceCents,event.lines],
      ['0','0','0',[]]);
    const review={action:'approve',expectedRevision:event.revision,expectedSha256:event.sha256};
    const approved=await f.post(worksheet,review,randomUUID(),'reviewer');
    assert.equal(approved.statusCode,201,approved.body);
    const decision=approved.json().event;
    assert.deepEqual([decision.status,decision.actor,decision.lines,decision.carrier.sha256,decision.contractor.sha256],
      ['approved',f.reviewer.subject,[],carrierSha256,contractorSha256]);
  } finally {await f.close();}
});
