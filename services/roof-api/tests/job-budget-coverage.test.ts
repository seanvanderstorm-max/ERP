import assert from 'node:assert/strict';
import test from 'node:test';
import {jobBudgetActuals} from '../src/job-costs/budget-actuals.js';
import {wipSaved,type V} from './helpers/wip-workpaper.js';
import {forecastFixture} from './helpers/wip-forecast-detail.js';
import {inventoryFixture,observedCost} from './helpers/wip-cost-inventory.js';

test('P9CI withholds an actual for an incomplete or superseded WIP cost population',async()=>{
  const f=await forecastFixture();try{
    const read=async()=>(await jobBudgetActuals(f.db.pool,f.writer,{cutoff:f.cutoff,limit:'100'})).items.find(r=>r.jobId===f.job.id)!;
    wipSaved(await f.post(f.F,f.prepare(await f.forecastState())));
    assert.equal((await read()).actualStatus,'documented');
    await f.record(observedCost({reference:'LATE-IN-CUTOFF',amountCents:'500'}));
    const incomplete=await read();assert.equal(incomplete.actualStatus,'incomplete');assert.equal(incomplete.actualCents,null);assert.equal(incomplete.varianceCents,null);
    const all=(await f.get(f.W+'/candidates')).json().items;
    wipSaved(await f.post(f.W,f.select(all,(await f.get(f.W)).json())));
    const stale=await read();assert.equal(stale.actualStatus,'needs_refresh');assert.equal(stale.actualSource,null);
  }finally{await f.close();}
});
test('P9CI distinguishes an explicitly reviewed empty workpaper from an empty selection that omitted recorded costs',async()=>{
  const f=await inventoryFixture();try{
    const q={cutoff:f.cutoff,limit:'100'};
    const read=async()=>(await jobBudgetActuals(f.db.pool,f.writer,q)).items.find(r=>r.jobId===f.job.id)!;
    assert.equal((await read()).actualCents,null);
    const inventory=wipSaved(await f.post(f.W,f.select([],(await f.get(f.W)).json()))),k='/wip-workpaper/cost-classifications/'+f.cutoff;
    wipSaved(await f.post(k,{action:'classify_costs',expectedRevision:0,expectedSha256:null,inventoryRevision:inventory.revision,inventorySha256:inventory.sha256,decisions:[],reason:null}));
    const path='/wip-workpaper/forecasts/'+f.cutoff,state=(await f.get(path)).json();
    const categories=state.basis.categories.map((r:V)=>({category:r.category,eligibleCommitmentCents:'0',remainingEstimateCents:'0',eligibleRemainingEstimateCents:'0',basis:'No remaining cost expected for the reviewed workpaper.'}));
    wipSaved(await f.post(path,{action:'prepare_forecast',expectedRevision:0,expectedSha256:null,basisSha256:state.basis.sha256,categories,reason:null}));
    assert.equal((await read()).actualCents,'0');
    await f.record(observedCost());assert.equal((await read()).actualCents,null);
  }finally{await f.close();}
});
