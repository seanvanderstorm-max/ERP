import assert from 'node:assert/strict';
import {test} from 'node:test';
import {proposalHash} from '../src/proposals/presentation.js';
import {wipFixture} from './helpers/wip-review-fixture.js';
import {certificateFixture} from './helpers/certification-fixture.js';

type Step = {
  key:string;
  status:string;
  latest:{sha256:string;amountCents:string|null}|null;
  approved:{sha256:string;amountCents:string|null}|null;
};

test('a fresh job can review month-end without opening entries and retains the exact forecast decision',async()=>{
  const f=await wipFixture();
  try {
    const endpoint='/v1/contracts/'+f.id+'/month-end-readiness';
    async function read(cutoff=f.day){
      const response=await f.app.inject({url:endpoint+'?cutoff='+cutoff});
      assert.equal(response.statusCode,200,response.body);
      const {sha256,...report}=response.json();
      assert.equal(proposalHash(report),sha256);
      assert.equal(report.contractId,f.id);
      assert.equal(report.cutoff,cutoff);
      return report.steps as Step[];
    }
    const fresh=await read();
    assert.deepEqual(fresh.map(step=>step.key),['schedule','progress','certificate','forecast','measurement','billing']);
    assert.ok(fresh.every(step=>step.status==='missing'&&step.approved===null&&step.latest===null));
    const yesterday=new Date(Date.parse(f.day)-86400000).toISOString().slice(0,10);
    const draft=await f.decide('forecast','prepare',f.fields(f.forecastInput(),yesterday));
    let step=(await read()).find(step=>step.key==='forecast')!;
    assert.equal(step.status,'pending');
    assert.equal(step.approved,null);
    assert.equal(step.latest?.sha256,draft.result.event.sha256);
    await f.decide('forecast','submit');
    const accepted=(await f.decide('forecast','accept',{},'reviewer')).result.event;
    step=(await read()).find(step=>step.key==='forecast')!;
    assert.equal(step.status,'approved');
    assert.equal(step.approved?.sha256,accepted.sha256);
    assert.equal(step.approved?.amountCents,accepted.result.forecastCents);
    const earlier=await f.app.inject({url:endpoint+'?cutoff='+yesterday});
    assert.equal(earlier.statusCode,404,earlier.body);
    const revised=await f.decide('forecast','prepare',f.fields(f.forecastInput(String(f.net))));
    step=(await read()).find(step=>step.key==='forecast')!;
    assert.equal(step.status,'pending');
    assert.equal(step.approved?.sha256,accepted.sha256);
    assert.equal(step.latest?.sha256,revised.result.event.sha256);
    assert.equal((await f.app.inject({url:endpoint+'?cutoff=2025-02-30'})).statusCode,400);
    await f.db.owner.query('UPDATE roof_ops.identity_member SET disabled_at=clock_timestamp() WHERE id=$1',[f.writer.subject]);
    assert.equal((await f.app.inject({url:endpoint+'?cutoff='+f.day})).statusCode,403);
  } finally {await f.close();}
});

test('month-end uses the latest accepted application for certification and enforces access',async()=>{
  const f=await certificateFixture();
  try {
    const id=f.accepted.contractId,today=new Date().toISOString().slice(0,10);
    const url='/v1/contracts/'+id+'/month-end-readiness?cutoff='+today;
    const step=async(key:string)=>(await f.get(url)).steps.find((s:Step)=>s.key===key) as Step;
    assert.equal((await step('progress')).approved?.sha256,f.accepted.sha256);
    assert.equal((await step('certificate')).status,'missing');
    const certified=await f.acceptCertificate();
    assert.equal((await step('certificate')).approved?.sha256,certified.sha256);
    const later=await f.application(today);
    assert.equal((await step('progress')).approved?.sha256,later.sha256);
    assert.equal((await step('certificate')).approved,null);
    assert.equal((await f.app.inject({url,headers:{authorization:'noGrant'}})).statusCode,403);
    const offBranch=await f.app.inject({url,headers:{authorization:'wrongBranch'}});
    assert.ok([403,404].includes(offBranch.statusCode),offBranch.body);
  } finally {await f.close();}
});
