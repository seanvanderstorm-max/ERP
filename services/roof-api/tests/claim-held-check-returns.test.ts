import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {collectionObservationsManifest} from '../src/claim-collections/manifest.js';
import type {V} from '../src/claims/amendment-base.js';
import {mortgageCheckFixture} from './helpers/mortgage-case.js';
import {caseHead} from './helpers/mortgage-draw.js';

const proof={kind:'external_reference',reference:'Bank return advice 49',sha256:null};
const returned=(check:V)=>({action:'record_return',expectedRevision:0,expectedSha256:null,checkRevision:check.revision,checkSha256:check.sha256,
  returnDate:'2022-06-20',returnedBy:'Depository bank',reason:'Check dishonored',sourceReference:'Bank notice 49',evidence:proof});
const correction=(notice:V)=>({action:'void_return',...caseHead(notice),returnSha256:notice.sha256,
  reason:'Bank corrected the instrument number',sourceReference:'Bank correction 50',evidence:{...proof,reference:'Correction letter 50'}});
function saved(r:{statusCode:number;body:string;json:()=>V}):V{assert.equal(r.statusCode,201,r.body);return r.json().event;}

test('a fully released check can be reported returned with its original face, even without a mortgage case or a new cash entry',async()=>{
  const f=await mortgageCheckFixture({lossDate:'2022-06-01'});
  try{
    const check=saved(await f.release(f.check,'INCIDENT-1',f.check.faceCents)),C=f.H+'/'+check.checkId,R=C+'/returns';
    const command=returned(check),key=randomUUID();
    assert.equal((await f.get(R,'reader')).json().canManage,false);
    assert.equal((await f.post(R,command,key,'reader')).statusCode,403);
    assert.ok([403,404].includes((await f.get(R,'offsite')).statusCode));
    assert.equal((await f.post(R,returned(f.check))).statusCode,409);
    assert.equal((await f.post(R,{...command,returnDate:'2022-05-01'})).statusCode,400);
    const notice=saved(await f.post(R,command,key));
    const replay=await f.post(R,command,key);assert.equal(replay.statusCode,200);assert.deepEqual(replay.json().event,notice);
    const current=(await f.get(R)).json(),checkView=(await f.get(C)).json();
    assert.equal(current.active.event.sha256,notice.sha256);assert.equal(current.active.check.faceCents,f.check.faceCents);
    assert.equal(checkView.latest.sha256,check.sha256);assert.equal(checkView.instrumentStatus.status,'returned');
    assert.equal(checkView.instrumentStatus.returnedHeldCents,'0');assert.equal(checkView.instrumentStatus.availableCents,'0');
    const report=(await f.get('/handoff')).json().report;
    assert.equal(report.heldChecks.releasedCents,f.check.faceCents);assert.equal(report.heldChecks.remainingCents,'0');
    assert.equal(report.heldCheckReturns[0].id,notice.id);assert.equal(report.mortgageCases,undefined);
    const r=await Promise.all([f.post(R,correction(notice)),f.post(R,correction(notice))]);
    assert.deepEqual(r.map(v=>v.statusCode).sort(),[201,409]);
    const after=(await f.get(R)).json();assert.equal(after.active,null);assert.equal(after.events.length,2);
    assert.equal(after.events[1].data.original.sha256,notice.sha256);assert.equal(after.events[0].financialEffect,'none');
    assert.equal((await f.get(C)).json().latest.sha256,check.sha256);
    assert.equal((await collectionObservationsManifest(f.db.pool,f.writer)).heldCheckReturnEvents?.length,2);
  }finally{await f.close();}
});

test('returned and stopped balances remain separate through a late pre-return release and a sourced return correction',async()=>{
  const f=await mortgageCheckFixture({lossDate:'2022-06-01'});
  try{
    const open=saved(await f.post(f.C,f.command(f.check))),C=f.H+'/'+f.check.checkId,R=C+'/returns';
    const notice=saved(await f.post(R,returned(f.check)));
    const release={...caseHead(f.check),claimSha256:f.register.claimSha256,releaseReference:'LENDER-9',sourceReference:'Disbursement report',
      amountCents:'1000',releaseDate:'2022-06-20',learnedDate:'2022-06-25'};
    assert.equal((await f.post(C+'/releases',release)).statusCode,409);
    const {learnedDate,...earlier}=release;assert.equal((await f.post(C+'/releases',{...earlier,releaseDate:'2022-06-19'})).statusCode,400);
    const prior=saved(await f.post(C+'/releases',{...release,releaseDate:'2022-06-19'}));
    const view=(await f.get('/handoff')).json().report.heldChecks;
    assert.deepEqual([view.availableCents,view.returnedHeldCents,view.disputedCents,view.remainingCents],['0','11000','0','11000']);
    const stop=saved(await f.post(f.C,{action:'record_check_stop',...caseHead(open),checkRevision:prior.revision,
      checkSha256:prior.sha256,stopDate:'2022-06-18',reason:'Independent order to stop payment',evidence:proof}));
    const both=(await f.get(f.C)).json().instrumentStatus;
    assert.deepEqual([both.status,both.returnedCheck.event.sha256,both.stop.event.sha256,both.availableCents,both.returnedHeldCents,both.disputedCents],
      ['returned',notice.sha256,stop.sha256,'0','0','11000']);
    assert.equal((await f.post(C+'/releases',{...release,...caseHead(prior),releaseReference:'LENDER-10',releaseDate:'2022-06-19'})).statusCode,409);
    const corrected=saved(await f.post(R,correction(notice)));assert.equal(corrected.data.check.revision,f.check.revision);
    const restored=(await f.get(f.C)).json().instrumentStatus;
    assert.equal(restored.status,'stopped');assert.equal(restored.availableCents,'0');assert.equal(restored.disputedCents,'11000');
  }finally{await f.close();}
});
