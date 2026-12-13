import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {claimsManifest} from '../src/claims/manifest.js';
import {priceCandidates} from '../src/claims/amendment-pricing.js';
import {customerAmendmentFixture} from './helpers/customer-amendment.js';

test('an unlocated retained source shares capacity with matching located codes while separately named roof sections keep independent balances',()=>{
  const linkId=randomUUID(),edition={report:{coverage:{activeLines:['FL','FL@61','FL@62','VENT'].map(code=>({linkId,code,amountCents:'100',description:code}))}}};
  const remaining=priceCandidates(edition,[{linkId,code:'FL',amountCents:'10'},{linkId,code:'FL@61',amountCents:'30'}]);
  assert.deepEqual(remaining.map(r=>r.availableCents),['60','60','90','100']);
});

test('independent amendment price proposals share source capacity; repricing releases only the superseded allocation and preserves prior quotes',async()=>{
  const f=await customerAmendmentFixture();
  try{
    const first=f.amendment,second=(await f.post(f.A,{...f.draftInput,title:'Additional roof details'})).json().event;
    const path=(x:{amendmentId:string})=>f.A+'/'+x.amendmentId+'/pricing';
    const read=await f.get(path(first));assert.equal(read.statusCode,200,read.body);
    assert.deepEqual(read.json().candidates.map((x:{code:string;availableCents:string})=>[x.code,x.availableCents]),[['FIELD','9000'],['FLASH','3000']]);
    assert.equal(read.json().pricing,null);assert.equal(read.json().sha256,first.sha256);
    const line=(allocation:string)=>({code:'FIELD-WORK',label:'Main installation',kind:'addition',amountCents:'10000',sourceAllocation:{linkId:f.link.id,code:'FIELD',amountCents:allocation}});
    const items=[line('6000'),{code:'REUSE',label:'Credit for reused trim',kind:'deduction',amountCents:'2500'},
      {code:'UPGRADE',label:'Optional architectural shingle',kind:'alternate',amountCents:'4500'}];
    const request=(a:{revision:number;sha256:string},lines:object[])=>({expectedRevision:a.revision,expectedSha256:a.sha256,note:'Field pricing and options.',items:lines});
    for(const bad of [[{...line('1'),kind:'alternate'}],[{...line('1'),kind:'deduction'}],[line('10001')],[{...line('1'),amountCents:'0'}],
      [{...line('1'),sourceAllocation:{linkId:randomUUID(),code:'FIELD',amountCents:'1'}}],[line('1'),line('1')]])
      assert.equal((await f.post(path(first),request(first,bad))).statusCode,400);
    assert.equal((await f.post(path(first),request(first,[line('6000'),{...line('4000'),code:'ADDITIONAL'}]))).statusCode,409);
    const docs=[first,second],keys=[randomUUID(),randomUUID()];
    const races=await Promise.all(docs.map((a,i)=>f.post(path(a),request(a,items),keys[i])));
    assert.deepEqual(races.map(r=>r.statusCode).sort(),[201,409]);const won=races.findIndex(r=>r.statusCode===201),loser=1-won;
    const priced=races[won]!.json().event,other=docs[loser]!,winner=docs[won]!;
    assert.deepEqual(priced.pricing.totals,{additionsCents:'10000',deductionsCents:'2500',alternatesCents:'4500',netChangeCents:'7500'});
    assert.deepEqual(priced.base,winner.base);assert.deepEqual(priced.supplementEdition,winner.supplementEdition);
    assert.equal((await f.get(path(other))).json().candidates[0].availableCents,'3000');assert.equal((await f.get(path(winner))).json().candidates[0].availableCents,'9000');
    const reserve=await f.post(path(other),request(other,[line('3000')]));assert.equal(reserve.statusCode,201,reserve.body);
    assert.equal((await f.get(path(winner))).json().candidates[0].committedElsewhereCents,'3000');
    const deduction={code:'CREDIT',label:'Deduction',kind:'deduction',amountCents:'12000'};
    const corrected=await f.post(path(winner),request(priced,[line('1000'),deduction]));
    assert.equal(corrected.statusCode,201,corrected.body);const current=corrected.json().event;
    assert.equal(current.pricing.totals.netChangeCents,'-2000');
    assert.equal((await f.get(path(other))).json().candidates[0].availableCents,'8000');
    assert.deepEqual((await f.post(path(winner),request(winner,items),keys[won])).json().event,priced);
    assert.equal((await f.post(path(winner),request(priced,items))).statusCode,409);
    assert.equal((await f.post(path(winner),request(current,items),randomUUID(),'reader')).statusCode,403);
    assert.equal((await f.get(path(winner),'offsite')).statusCode,404);
    const history=(await f.get(f.A+'/'+winner.amendmentId+'/history')).json().items;assert.deepEqual(history,[current,priced,winner]);
    assert.equal((await claimsManifest(f.db.pool,f.writer)).customerAmendments?.length,5);
  }finally{await f.close();}
});
