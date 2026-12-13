import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {financeManifest} from '../src/finance/manifest.js';
import {fileHead} from './helpers/depreciation-file.js';
import {classificationFixture} from './helpers/wip-cost-classification.js';
import {wipSaved,type V} from './helpers/wip-workpaper.js';
const portion=(amountCents:string,disposition:string,ruleCode:string|null,reason='Checked project material and the named treatment.')=>({amountCents,disposition,ruleCode,reason});
async function splitFixture(){
  const f=await classificationFixture();try{
    const state=(await f.get(f.K)).json(),whole=f.command(f.decisions,state),prior=wipSaved(await f.post(f.K,whole)),byKey=new Map<string,V>(state.rows.map((r:V)=>[r.key,r]));
    const mixed=f.decisions.map((d:V)=>{
      const line=byKey.get(d.key)!.source;
      let portions=[portion(line.amountCents,d.disposition,d.ruleCode,d.reason)];
      if(line.reference==='MAT-25')portions=[portion('75025','eligible','STORE'),portion('44975','excluded','STORE')];
      if(line.reference==='MAT-C')portions=[portion('-6000','eligible','STORE'),portion('-4000','excluded','STORE')];
      return {key:d.key,portions};
    });
    const cmd={...whole,...fileHead(prior),action:'split_costs',decisions:mixed,reason:'Review the documented mixed materials and related credit.'};
    return {...f,prior,cmd,whole,byKey};
  }catch(e){await f.close();throw e;}
}
test('each mixed invoice and its credit conserve their original signed cents and the prior whole source treatment remains reproducible',async()=>{
  const f=await splitFixture();try{
    const key=randomUUID(),saved=wipSaved(await f.post(f.K,f.cmd,key));assert.equal(saved.action,'split_costs');assert.equal(saved.previousSha256,f.prior.sha256);
    assert.deepEqual(saved.totals,{sourceCents:'3317300',eligibleCents:'3269025',excludedCents:'40975',awaitingEvidenceCents:'7300'});
    const positive=saved.items.find((v:V)=>v.source.reference==='MAT-25'),credit=saved.items.find((v:V)=>v.source.reference==='MAT-C');
    assert.equal(positive.disposition,'split');assert.equal(positive.portions[0].rule.wording,f.policy.data.rules[1]!.wording);
    assert.deepEqual(credit.portions.map((v:V)=>v.amountCents),['-6000','-4000']);assert.equal(credit.amountCents,'-10000');assert.equal(saved.items.find((v:V)=>v.source.category==='labor').portions,undefined);
    assert.deepEqual((await f.post(f.K,{...f.cmd,decisions:[...f.cmd.decisions].reverse()},key)).json().event,saved);
    assert.deepEqual((await f.get(f.K+'/revisions/1')).json().event,f.prior);
    const restored=wipSaved(await f.post(f.K,{...f.whole,...fileHead(saved),reason:'Controller has updated the evidence for whole-line treatment.'}));assert.equal(restored.action,'classify_costs');
    assert.deepEqual(restored.totals,f.prior.totals);assert.deepEqual((await f.get(f.K+'/revisions/2')).json().event,saved);
    const archive=await financeManifest(f.db.pool,f.writer);assert.deepEqual(archive.wipCostClassificationEvents?.map((v:V)=>v.event.sha256),[f.prior.sha256,saved.sha256,restored.sha256]);
  }finally{await f.close();}
});
test('opposite signs, a one-cent imbalance, zero portions, wrong rule and duplicate cost cannot manufacture eligible costs out of an invoice or credit',async()=>{
  const f=await splitFixture();try{
    const replace=(reference:string,portions:V[])=>({...f.cmd,decisions:f.cmd.decisions.map((v:V)=>f.byKey.get(v.key)!.source.reference===reference?{...v,portions}:v)});
    for(const parts of [[portion('120001','eligible','STORE'),portion('-1','excluded','STORE')],[portion('120000','eligible','STORE'),portion('0','excluded','STORE')],
      [portion('100000','eligible','STORE'),portion('19999','excluded','STORE')],[portion('100000','eligible','LABOR'),portion('20000','excluded','STORE')]]){
      assert.equal((await f.post(f.K,replace('MAT-25',parts))).statusCode,409);
    }
    assert.equal((await f.post(f.K,replace('MAT-C',[portion('-10001','excluded','STORE'),portion('1','eligible','STORE')]))).statusCode,409);
    assert.equal((await f.post(f.K,replace('MAT-25',[portion('1.25','eligible','STORE')]))).statusCode,400);
    assert.equal((await f.post(f.K,{...f.cmd,decisions:[...f.cmd.decisions,f.cmd.decisions[0]]})).statusCode,400);
    const wholeOnly=f.decisions.map((d:V)=>({key:d.key,portions:[portion(f.byKey.get(d.key)!.source.amountCents,d.disposition,d.ruleCode)]}));assert.equal((await f.post(f.K,{...f.cmd,decisions:wholeOnly})).statusCode,400);
    const race=await Promise.all([f.post(f.K,f.cmd),f.post(f.K,replace('MAT-C',[portion('-4500','eligible','STORE'),portion('-5500','excluded','STORE')]))]);
    assert.deepEqual(race.map(v=>v.statusCode).sort(),[201,409]);const winner=wipSaved(race.find(v=>v.statusCode===201)!);
    assert.equal((await f.get(f.K)).json().latest.sha256,winner.sha256);
  }finally{await f.close();}
});
